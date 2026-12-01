use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::PlanPaidOut;
use crate::plan::with_plan_signer;
use crate::state::{Config, CoverPlan, PayoutLedger, RiskState, TouchMarket, Vault};
use crate::vault::payout::{execute_payout, PayoutCore};

/// Permissionless payout at the touch of YES a plan holds (SPEC 4.2b). Same rules and books
/// as `payout`; the plan PDA signs for its YES and the USDC goes to the plan owner.
#[derive(Accounts)]
pub struct PayoutPlan<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        seeds = [PLAN_SEED, plan.owner.as_ref(), plan.feed_id.as_ref(), &[plan.direction]],
        bump = plan.bump,
    )]
    pub plan: Box<Account<'info, CoverPlan>>,

    /// CHECK: address checked; receives the USDC.
    #[account(address = plan.owner @ BackstopError::NotPlanOwner)]
    pub owner: UncheckedAccount<'info>,

    #[account(
        mut,
        associated_token::mint = yes_mint,
        associated_token::authority = plan,
    )]
    pub plan_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = collateral_mint,
        associated_token::authority = owner,
    )]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(mut, seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,

    /// CHECK: system-owned PDA with no data; owns `vault_usdc`.
    #[account(seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(seeds = [TOUCH_SEED, pm_market.key().as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: address checked; owner, layout and mints read in `execute_payout`.
    #[account(address = touch_market.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    pub yes_mint: Box<Account<'info, Mint>>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// CHECK: system-owned PDA with no data; owns the YES the vault buys.
    #[account(seeds = [PAYOUT_AUTHORITY_SEED], bump)]
    pub payout_authority: UncheckedAccount<'info>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = yes_mint,
        associated_token::authority = payout_authority,
    )]
    pub payout_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = caller,
        space = 8 + PayoutLedger::INIT_SPACE,
        seeds = [PAYOUT_SEED, pm_market.key().as_ref()],
        bump,
    )]
    pub payout_ledger: Box<Account<'info, PayoutLedger>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(mut ctx: Context<PayoutPlan>, amount: u64) -> Result<()> {
    let a = &mut ctx.accounts;
    let plan: CoverPlan = (*a.plan).clone().into_inner();
    let plan_ai = a.plan.to_account_info();
    let r = with_plan_signer(&plan, |seeds| {
        execute_payout(
            PayoutCore {
                touch_market: &a.touch_market,
                pm_market: &a.pm_market.to_account_info(),
                yes_mint: &a.yes_mint,
                collateral_mint: &a.collateral_mint,
                holder_yes: &a.plan_yes.to_account_info(),
                yes_authority: plan_ai.clone(),
                yes_seeds: Some(seeds),
                holder_usdc: &a.owner_usdc.to_account_info(),
                vault_usdc: &a.vault_usdc,
                vault_authority: &a.vault_authority.to_account_info(),
                vault_authority_bump: ctx.bumps.vault_authority,
                payout_yes: &a.payout_yes.to_account_info(),
                token_program: &a.token_program.to_account_info(),
                ledger: &mut a.payout_ledger,
                ledger_bump: ctx.bumps.payout_ledger,
                risk: &mut a.risk,
            },
            amount,
        )
    })?;
    emit!(PlanPaidOut {
        plan: a.plan.key(),
        owner: plan.owner,
        pm_market: a.pm_market.key(),
        caller: a.caller.key(),
        amount,
        fee: r.fee,
        usdc_paid: r.usdc_paid,
        payouts_outstanding: a.risk.payouts_outstanding,
    });
    Ok(())
}
