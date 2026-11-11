use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer as SolTransfer};
use anchor_spl::associated_token::{self, get_associated_token_address, AssociatedToken, Create};
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::PayoutCollected;
use crate::state::{PayoutLedger, RiskState, Vault};
use crate::vault::pm_amm_lp;

/// Permissionless. After pm-AMM resolves a market YES, claims the YES the vault bought
/// through `payout` (held by `PayoutAuthority`) for 1 USDC each into the vault USDC, and
/// drops them from `payouts_outstanding`. Independent of `settle`: the vault's LP tokens
/// sit in `VaultAuthority` ATAs, the payout YES in `PayoutAuthority` ATAs, so neither
/// claim can burn the other's tokens and a market with payouts but no allocation works.
#[derive(Accounts)]
pub struct CollectPayout<'info> {
    /// Pays for `payout_no` if it is missing; gets back the rent pm-AMM refunds.
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(mut, seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,

    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        seeds = [PAYOUT_SEED, pm_market.key().as_ref()],
        bump = payout_ledger.bump,
        constraint = !payout_ledger.collected @ BackstopError::AlreadyCollected,
    )]
    pub payout_ledger: Box<Account<'info, PayoutLedger>>,

    /// CHECK: address checked; owner, layout and mints read in the handler.
    #[account(address = payout_ledger.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    #[account(address = vault_usdc.mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,

    /// CHECK: pm-AMM collateral vault; checked against the market in the handler.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,

    /// System-owned PDA with no data. Signs `claim_winnings`.
    #[account(mut, seeds = [PAYOUT_AUTHORITY_SEED], bump)]
    pub payout_authority: SystemAccount<'info>,

    /// CHECK: ATA of (`PayoutAuthority`, YES mint), address checked. pm-AMM closes it.
    #[account(mut, address = get_associated_token_address(&payout_authority.key(), &yes_mint.key()))]
    pub payout_yes: UncheckedAccount<'info>,

    /// CHECK: ATA of (`PayoutAuthority`, NO mint), address checked; created here if missing
    /// because `claim_winnings` needs it. pm-AMM closes it.
    #[account(mut, address = get_associated_token_address(&payout_authority.key(), &no_mint.key()))]
    pub payout_no: UncheckedAccount<'info>,

    /// CHECK: ATA of (`PayoutAuthority`, collateral mint), address checked. pm-AMM pays
    /// winnings only to a collateral account the signer owns, so the USDC lands here, moves on
    /// to the vault and the account is closed again (rent to the caller).
    #[account(mut, address = get_associated_token_address(&payout_authority.key(), &collateral_mint.key()))]
    pub payout_usdc: UncheckedAccount<'info>,

    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(ctx: Context<CollectPayout>) -> Result<()> {
    let m = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info())?;
    require!(m.resolved, BackstopError::PmMarketNotResolved);
    require!(
        m.winning_side != pm_amm_lp::WINNING_NO,
        BackstopError::PayoutMarketResolvedNo
    );
    require!(
        m.winning_side == pm_amm_lp::WINNING_YES,
        BackstopError::PmMarketNotResolved
    );
    let a = &ctx.accounts;
    require_keys_eq!(
        m.yes_mint,
        a.yes_mint.key(),
        BackstopError::InvalidPmAccount
    );
    require_keys_eq!(m.no_mint, a.no_mint.key(), BackstopError::InvalidPmAccount);
    require_keys_eq!(m.vault, a.pm_vault.key(), BackstopError::InvalidPmAccount);
    require_keys_eq!(
        m.collateral_mint,
        a.collateral_mint.key(),
        BackstopError::InvalidPmAccount
    );

    let payout_ai = a.payout_authority.to_account_info();
    for (acct, mint) in [
        (a.payout_no.to_account_info(), a.no_mint.to_account_info()),
        (
            a.payout_usdc.to_account_info(),
            a.collateral_mint.to_account_info(),
        ),
    ] {
        if acct.data_is_empty() {
            associated_token::create(CpiContext::new(
                a.associated_token_program.key(),
                Create {
                    payer: a.caller.to_account_info(),
                    associated_token: acct,
                    authority: payout_ai.clone(),
                    mint,
                    system_program: a.system_program.to_account_info(),
                    token_program: a.token_program.to_account_info(),
                },
            ))?;
        }
    }

    let yes_ai = a.payout_yes.to_account_info();
    let no_ai = a.payout_no.to_account_info();
    let usdc_ai = a.payout_usdc.to_account_info();
    let yes_bal = pm_amm_lp::token_amount(&yes_ai)?;
    let no_bal = pm_amm_lp::token_amount(&no_ai)?;

    let bump = ctx.bumps.payout_authority;
    let seeds: &[&[u8]] = &[PAYOUT_AUTHORITY_SEED, &[bump]];
    let signer: &[&[&[u8]]] = &[seeds];
    // claim_winnings needs a non-zero balance. The PDA's YES can only leave through this
    // instruction, so a zero balance means nothing was bought (cannot happen once a ledger
    // exists) and the books are closed below without a CPI.
    if yes_bal > 0 || no_bal > 0 {
        let market_ai = a.pm_market.to_account_info();
        let collateral_ai = a.collateral_mint.to_account_info();
        let yes_mint_ai = a.yes_mint.to_account_info();
        let no_mint_ai = a.no_mint.to_account_info();
        let pm_vault_ai = a.pm_vault.to_account_info();
        let token_ai = a.token_program.to_account_info();
        let pm_ai = a.pm_amm_program.to_account_info();
        pm_amm_lp::claim_winnings(
            &pm_amm_lp::ClaimAccounts {
                signer: &payout_ai,
                market: &market_ai,
                collateral_mint: &collateral_ai,
                yes_mint: &yes_mint_ai,
                no_mint: &no_mint_ai,
                vault: &pm_vault_ai,
                // Not read by claim_winnings.
                lp_position: &pm_ai,
                user_yes: &yes_ai,
                user_no: &no_ai,
                user_collateral: &usdc_ai,
                token_program: &token_ai,
                pm_amm_program: &pm_ai,
            },
            yes_bal,
            signer,
        )?;
    }
    // Whatever sits in the PDA's USDC account (normally just these winnings) goes to the vault.
    let usdc_received = pm_amm_lp::token_amount(&usdc_ai)?;
    let tp = a.token_program.key();
    if usdc_received > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                tp,
                Transfer {
                    from: usdc_ai.clone(),
                    to: a.vault_usdc.to_account_info(),
                    authority: payout_ai.clone(),
                },
                signer,
            ),
            usdc_received,
        )?;
    }
    token::close_account(CpiContext::new_with_signer(
        tp,
        CloseAccount {
            account: usdc_ai,
            destination: a.caller.to_account_info(),
            authority: payout_ai.clone(),
        },
        signer,
    ))?;

    // pm-AMM refunds the rent of the token accounts it closed to the signer; pass it on.
    let lamports = payout_ai.lamports();
    if lamports > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                a.system_program.key(),
                SolTransfer {
                    from: payout_ai.clone(),
                    to: a.caller.to_account_info(),
                },
                signer,
            ),
            lamports,
        )?;
    }

    let yes_amount = ctx.accounts.payout_ledger.yes_bought;
    ctx.accounts.payout_ledger.collected = true;
    let risk = &mut ctx.accounts.risk;
    // Saturating so collection can never be blocked; outstanding only ever grows by ledger
    // amounts, so this is exact unless an invariant is already broken.
    risk.payouts_outstanding = risk.payouts_outstanding.saturating_sub(yes_amount);
    risk.total_collected = risk
        .total_collected
        .checked_add(usdc_received)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    emit!(PayoutCollected {
        pm_market: ctx.accounts.pm_market.key(),
        yes_amount,
        usdc_received,
        payouts_outstanding: risk.payouts_outstanding,
    });
    Ok(())
}
