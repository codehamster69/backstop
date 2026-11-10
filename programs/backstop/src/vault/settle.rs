use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::AllocationSettled;
use crate::state::{Allocation, Vault};
use crate::vault::{math, pm_amm_lp};

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    /// System-owned PDA with no data. Signs the pm-AMM claims and receives the rent of
    /// the YES/NO token accounts pm-AMM closes.
    #[account(mut, seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: SystemAccount<'info>,

    #[account(
        mut,
        seeds = [ALLOC_SEED, pm_market.key().as_ref()],
        bump = allocation.bump,
        constraint = !allocation.settled @ BackstopError::AlreadySettled,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    /// CHECK: owner, layout and mints checked in the handler; pm-AMM checks the rest.
    #[account(mut, address = allocation.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    #[account(address = vault_usdc.mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,

    /// CHECK: pm-AMM collateral vault; pm-AMM checks `has_one = vault`.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,

    /// CHECK: pm-AMM `LpPosition`; address derived and layout checked in the handler.
    #[account(mut)]
    pub lp_position: UncheckedAccount<'info>,

    /// CHECK: the vault's YES ATA (address checked). Unchecked because pm-AMM closes it
    /// on settle, and a repeated settle should fail with `AlreadySettled`.
    #[account(mut, address = get_associated_token_address(&vault_authority.key(), &yes_mint.key()))]
    pub vault_yes: UncheckedAccount<'info>,

    /// CHECK: the vault's NO ATA (address checked), as `vault_yes`.
    #[account(mut, address = get_associated_token_address(&vault_authority.key(), &no_mint.key()))]
    pub vault_no: UncheckedAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<Settle>) -> Result<()> {
    let pm_market_key = ctx.accounts.pm_market.key();
    let m = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info())?;
    require!(m.resolved, BackstopError::PmMarketNotResolved);
    require!(
        m.winning_side == pm_amm_lp::WINNING_YES || m.winning_side == pm_amm_lp::WINNING_NO,
        BackstopError::PmMarketNotResolved
    );
    require_keys_eq!(
        m.yes_mint,
        ctx.accounts.yes_mint.key(),
        BackstopError::InvalidPmAccount
    );
    require_keys_eq!(
        m.no_mint,
        ctx.accounts.no_mint.key(),
        BackstopError::InvalidPmAccount
    );
    require_keys_eq!(
        m.vault,
        ctx.accounts.pm_vault.key(),
        BackstopError::InvalidPmAccount
    );
    require_keys_eq!(
        m.collateral_mint,
        ctx.accounts.collateral_mint.key(),
        BackstopError::InvalidPmAccount
    );
    require_keys_eq!(
        pm_amm_lp::lp_position_address(&pm_market_key, &ctx.accounts.vault_authority.key()),
        ctx.accounts.lp_position.key(),
        BackstopError::InvalidPmAccount
    );

    // Predict `claim_lp_residuals`: it fails with NoResidualsToClaim when both sides are 0,
    // and a CPI failure cannot be caught. Resolution already ran the final accrual, so the
    // market's cumulative counters are final.
    let lp = pm_amm_lp::read_lp_position(&ctx.accounts.lp_position.to_account_info())?;
    require_keys_eq!(lp.market, pm_market_key, BackstopError::InvalidPmAccount);
    let pend_yes = math::pending_tokens(m.cum_yes_per_share, lp.yes_checkpoint, lp.shares)
        .saturating_add(lp.excess_yes);
    let pend_no = math::pending_tokens(m.cum_no_per_share, lp.no_checkpoint, lp.shares)
        .saturating_add(lp.excess_no);

    let a = &ctx.accounts;
    let authority_ai = a.vault_authority.to_account_info();
    let market_ai = a.pm_market.to_account_info();
    let collateral_ai = a.collateral_mint.to_account_info();
    let yes_mint_ai = a.yes_mint.to_account_info();
    let no_mint_ai = a.no_mint.to_account_info();
    let pm_vault_ai = a.pm_vault.to_account_info();
    let lp_ai = a.lp_position.to_account_info();
    let yes_ai = a.vault_yes.to_account_info();
    let no_ai = a.vault_no.to_account_info();
    let usdc_ai = a.vault_usdc.to_account_info();
    let token_ai = a.token_program.to_account_info();
    let pm_ai = a.pm_amm_program.to_account_info();
    let accts = pm_amm_lp::ClaimAccounts {
        signer: &authority_ai,
        market: &market_ai,
        collateral_mint: &collateral_ai,
        yes_mint: &yes_mint_ai,
        no_mint: &no_mint_ai,
        vault: &pm_vault_ai,
        lp_position: &lp_ai,
        user_yes: &yes_ai,
        user_no: &no_ai,
        user_collateral: &usdc_ai,
        token_program: &token_ai,
        pm_amm_program: &pm_ai,
    };
    let bump = ctx.bumps.vault_authority;
    let seeds: &[&[u8]] = &[VAULT_AUTHORITY_SEED, &[bump]];
    let signer: &[&[&[u8]]] = &[seeds];

    let yes_before = pm_amm_lp::token_amount(&yes_ai)?;
    let no_before = pm_amm_lp::token_amount(&no_ai)?;
    if pend_yes > 0 || pend_no > 0 {
        pm_amm_lp::claim_lp_residuals(&accts, signer)?;
    }
    let yes_bal = pm_amm_lp::token_amount(&yes_ai)?;
    let no_bal = pm_amm_lp::token_amount(&no_ai)?;
    let usdc_before = a.vault_usdc.amount;

    let winning = if m.winning_side == pm_amm_lp::WINNING_YES {
        yes_bal
    } else {
        no_bal
    };
    // claim_winnings burns both balances and needs at least one to be non-zero. With a
    // zero winning balance it only burns the losing tokens and returns the account rent.
    if yes_bal > 0 || no_bal > 0 {
        pm_amm_lp::claim_winnings(&accts, winning, signer)?;
    }
    let usdc_received = pm_amm_lp::token_amount(&usdc_ai)?.saturating_sub(usdc_before);

    ctx.accounts.allocation.settled = true;
    let vault = &mut ctx.accounts.vault;
    vault.active_allocations = vault
        .active_allocations
        .checked_sub(1)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    emit!(AllocationSettled {
        pm_market: pm_market_key,
        winning_side: m.winning_side,
        residual_yes: yes_bal.saturating_sub(yes_before),
        residual_no: no_bal.saturating_sub(no_before),
        usdc_received,
        active_allocations: vault.active_allocations,
    });
    Ok(())
}
