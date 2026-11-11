use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::{Allocated, EpochValueSnapshot};
use crate::state::{Allocation, Config, RiskState, TouchMarket, Vault};
use crate::vault::{math, pm_amm_lp};

#[derive(Accounts)]
pub struct Allocate<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = keeper @ BackstopError::NotKeeper)]
    pub config: Box<Account<'info, Config>>,

    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    /// System-owned PDA with no data. Signs `deposit_liquidity` and pays the `lp_position` rent.
    #[account(mut, seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: SystemAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    /// Proves the pm-AMM market is a Backstop market: the PDA must exist and be owned
    /// by this program (both checked by `Account`).
    #[account(seeds = [TOUCH_SEED, pm_market.key().as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    #[account(
        init,
        payer = keeper,
        space = 8 + Allocation::INIT_SPACE,
        seeds = [ALLOC_SEED, pm_market.key().as_ref()],
        bump,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    /// CHECK: owner and layout checked in the handler; pm-AMM checks the rest.
    #[account(mut, address = touch_market.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// CHECK: pm-AMM collateral vault; pm-AMM checks `has_one = vault`.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,

    /// CHECK: pm-AMM `LpPosition` `["lp", pm_market, vault_authority]`; pm-AMM checks the seeds.
    #[account(mut)]
    pub lp_position: UncheckedAccount<'info>,

    pub yes_mint: Box<Account<'info, Mint>>,
    pub no_mint: Box<Account<'info, Mint>>,

    #[account(
        init_if_needed,
        payer = keeper,
        associated_token::mint = yes_mint,
        associated_token::authority = vault_authority,
    )]
    pub vault_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = keeper,
        associated_token::mint = no_mint,
        associated_token::authority = vault_authority,
    )]
    pub vault_no: Box<Account<'info, TokenAccount>>,

    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,

    /// Risk limits and outstanding payouts (UP01). Last so older clients can append it.
    #[account(mut, seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,
}

/// UP01 caps. The base is the vault value (liquid USDC + outstanding payouts) at the first
/// `allocate` of the epoch: deposits and withdrawals are closed while Live and payouts do not
/// change value, so it is the value the epoch started with. After this allocation the vault
/// must keep `reserve_bps` of that value liquid, and one allocation may not exceed
/// `max_allocation_bps` of it.
fn check_risk_limits(risk: &mut RiskState, epoch: u64, liquid: u64, amount: u64) -> Result<()> {
    if !risk.snapshot_set || risk.value_epoch != epoch {
        risk.epoch_value = math::vault_value(liquid, risk.payouts_outstanding)?;
        risk.value_epoch = epoch;
        risk.snapshot_set = true;
        emit!(EpochValueSnapshot {
            epoch,
            value: risk.epoch_value
        });
    }
    let max_one = math::bps_of(risk.epoch_value, risk.max_allocation_bps)?;
    require!(amount <= max_one, BackstopError::AllocationTooLarge);
    let min_liquid = math::bps_of(risk.epoch_value, risk.reserve_bps)?;
    // liquid >= amount was checked by the caller.
    require!(liquid - amount >= min_liquid, BackstopError::ReserveTooLow);
    Ok(())
}

pub fn handler(ctx: Context<Allocate>, amount: u64) -> Result<()> {
    require!(
        ctx.accounts.vault.state == VAULT_LIVE,
        BackstopError::VaultNotLive
    );
    require!(
        !ctx.accounts.touch_market.resolved,
        BackstopError::AlreadyResolved
    );
    // A touched market resolves YES for certain, and an expired one can only resolve; new
    // liquidity in either just hands traders the vault's USDC at a stale price.
    require!(
        !ctx.accounts.touch_market.touched,
        BackstopError::AlreadyTouched
    );
    require!(
        Clock::get()?.unix_timestamp < ctx.accounts.touch_market.end_ts,
        BackstopError::MarketExpired
    );
    require!(amount > 0, BackstopError::ZeroAmount);
    require!(
        ctx.accounts.vault_usdc.amount >= amount,
        BackstopError::InsufficientVaultBalance
    );
    check_risk_limits(
        &mut ctx.accounts.risk,
        ctx.accounts.vault.epoch,
        ctx.accounts.vault_usdc.amount,
        amount,
    )?;

    let m = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info())?;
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
        pm_amm_lp::lp_position_address(
            &ctx.accounts.pm_market.key(),
            &ctx.accounts.vault_authority.key()
        ),
        ctx.accounts.lp_position.key(),
        BackstopError::InvalidPmAccount
    );

    let authority_ai = ctx.accounts.vault_authority.to_account_info();
    let bump = ctx.bumps.vault_authority;
    let seeds: &[&[u8]] = &[VAULT_AUTHORITY_SEED, &[bump]];
    let signer: &[&[&[u8]]] = &[seeds];

    // VaultAuthority pays the LpPosition rent in pm-AMM and must itself stay rent exempt.
    if ctx.accounts.lp_position.data_is_empty() {
        let rent = Rent::get()?;
        let need = rent
            .minimum_balance(PM_LP_POSITION_LEN)
            .checked_add(rent.minimum_balance(0))
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        let top_up = need.saturating_sub(authority_ai.lamports());
        if top_up > 0 {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.keeper.to_account_info(),
                        to: authority_ai.clone(),
                    },
                ),
                top_up,
            )?;
        }
    }

    pm_amm_lp::deposit_liquidity(
        pm_amm_lp::DepositLiquidityAccounts {
            signer: &authority_ai,
            market: &ctx.accounts.pm_market.to_account_info(),
            collateral_mint: &ctx.accounts.collateral_mint.to_account_info(),
            vault: &ctx.accounts.pm_vault.to_account_info(),
            user_collateral: &ctx.accounts.vault_usdc.to_account_info(),
            lp_position: &ctx.accounts.lp_position.to_account_info(),
            system_program: &ctx.accounts.system_program.to_account_info(),
            token_program: &ctx.accounts.token_program.to_account_info(),
            pm_amm_program: &ctx.accounts.pm_amm_program.to_account_info(),
        },
        amount,
        signer,
    )?;

    let alloc = &mut ctx.accounts.allocation;
    alloc.pm_market = ctx.accounts.pm_market.key();
    alloc.amount = amount;
    alloc.settled = false;
    alloc.bump = ctx.bumps.allocation;

    let vault = &mut ctx.accounts.vault;
    vault.active_allocations = vault
        .active_allocations
        .checked_add(1)
        .ok_or_else(|| error!(BackstopError::TooManyAllocations))?;

    emit!(Allocated {
        pm_market: alloc.pm_market,
        amount,
        epoch: vault.epoch,
        active_allocations: vault.active_allocations,
    });
    Ok(())
}
