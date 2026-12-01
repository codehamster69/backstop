use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::{PlanClosed, PlanOpened, PlanUpdated};
use crate::state::{Config, CoverPlan};

/// Plan limits shared by `open_plan` and `update_plan` (SPEC 4.2b).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct PlanTerms {
    pub distance_bps: u16,
    pub distance_tol_bps: u16,
    pub cover_usdc: u64,
    pub max_premium_usdc: u64,
    pub max_price_bps: u16,
    pub end_ts: i64,
}

fn check_terms(t: &PlanTerms, now: i64) -> Result<()> {
    require!(
        t.distance_bps >= 1
            && t.distance_bps <= MAX_PLAN_DISTANCE_BPS
            && t.distance_tol_bps <= t.distance_bps,
        BackstopError::InvalidPlanDistance
    );
    require!(
        t.cover_usdc >= MIN_PLAN_COVER
            && t.max_premium_usdc > 0
            && t.max_premium_usdc < t.cover_usdc,
        BackstopError::InvalidPlanAmounts
    );
    require!(
        t.max_price_bps >= MIN_PLAN_PRICE_BPS && t.max_price_bps <= MAX_PLAN_PRICE_BPS,
        BackstopError::InvalidPlanPrice
    );
    let latest = now
        .checked_add(MAX_PLAN_DURATION_SECS)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    require!(
        t.end_ts > now && t.end_ts <= latest,
        BackstopError::InvalidPlanEnd
    );
    Ok(())
}

fn apply_terms(p: &mut CoverPlan, t: &PlanTerms) {
    p.distance_bps = t.distance_bps;
    p.distance_tol_bps = t.distance_tol_bps;
    p.cover_usdc = t.cover_usdc;
    p.max_premium_usdc = t.max_premium_usdc;
    p.max_price_bps = t.max_price_bps;
    p.end_ts = t.end_ts;
    p.active = true;
}

#[derive(Accounts)]
#[instruction(feed_id: [u8; 32], direction: u8)]
pub struct OpenPlan<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + CoverPlan::INIT_SPACE,
        seeds = [PLAN_SEED, owner.key().as_ref(), feed_id.as_ref(), &[direction]],
        bump,
    )]
    pub plan: Box<Account<'info, CoverPlan>>,

    /// Transit account for renewals: owner USDC -> here -> pm-AMM.
    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = collateral_mint,
        associated_token::authority = plan,
    )]
    pub plan_usdc: Box<Account<'info, TokenAccount>>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn open_handler(
    ctx: Context<OpenPlan>,
    feed_id: [u8; 32],
    direction: u8,
    terms: PlanTerms,
) -> Result<()> {
    require!(
        direction == DIRECTION_DOWN || direction == DIRECTION_UP,
        BackstopError::InvalidDirection
    );
    let now = Clock::get()?.unix_timestamp;
    check_terms(&terms, now)?;
    let owner = ctx.accounts.owner.key();
    let plan_key = ctx.accounts.plan.key();
    let p = &mut ctx.accounts.plan;
    if p.owner == Pubkey::default() {
        // New plan. A reopened one keeps `last_end_ts` (replay protection) and its totals.
        p.owner = owner;
        p.feed_id = feed_id;
        p.direction = direction;
        p.bump = ctx.bumps.plan;
        p.created_ts = now;
    } else {
        require!(!p.active, BackstopError::PlanAlreadyActive);
    }
    apply_terms(p, &terms);
    emit!(PlanOpened {
        plan: plan_key,
        owner,
        feed_id,
        direction,
        distance_bps: terms.distance_bps,
        distance_tol_bps: terms.distance_tol_bps,
        cover_usdc: terms.cover_usdc,
        max_premium_usdc: terms.max_premium_usdc,
        max_price_bps: terms.max_price_bps,
        end_ts: terms.end_ts,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct UpdatePlan<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ BackstopError::NotPlanOwner)]
    pub plan: Box<Account<'info, CoverPlan>>,
}

pub fn update_handler(ctx: Context<UpdatePlan>, terms: PlanTerms) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    check_terms(&terms, now)?;
    let plan_key = ctx.accounts.plan.key();
    apply_terms(&mut ctx.accounts.plan, &terms);
    emit!(PlanUpdated {
        plan: plan_key,
        distance_bps: terms.distance_bps,
        distance_tol_bps: terms.distance_tol_bps,
        cover_usdc: terms.cover_usdc,
        max_premium_usdc: terms.max_premium_usdc,
        max_price_bps: terms.max_price_bps,
        end_ts: terms.end_ts,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ClosePlan<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ BackstopError::NotPlanOwner)]
    pub plan: Box<Account<'info, CoverPlan>>,
}

/// Stops renewals. The account stays (history, replay protection, and the YES it holds
/// can still be paid out or released). The app revokes the USDC delegation in the same
/// transaction when no other plan of the owner is active.
pub fn close_handler(ctx: Context<ClosePlan>) -> Result<()> {
    let p = &mut ctx.accounts.plan;
    require!(p.active, BackstopError::PlanInactive);
    p.active = false;
    emit!(PlanClosed {
        plan: p.key(),
        owner: p.owner,
        renewals: p.renewals,
    });
    Ok(())
}
