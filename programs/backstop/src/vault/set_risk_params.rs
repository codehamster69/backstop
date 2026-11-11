use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::RiskParamsUpdated;
use crate::state::{Config, RiskState};

/// Admin only. Creates `RiskState` on first use and sets the vault risk limits. Totals and
/// `payouts_outstanding` are never touched here.
#[derive(Accounts)]
pub struct SetRiskParams<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ BackstopError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,

    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + RiskState::INIT_SPACE,
        seeds = [RISK_SEED],
        bump,
    )]
    pub risk: Box<Account<'info, RiskState>>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<SetRiskParams>,
    reserve_bps: u16,
    max_allocation_bps: u16,
    deposit_cap: u64,
    payout_fee_bps: u16,
) -> Result<()> {
    require!(
        u64::from(reserve_bps) <= BPS,
        BackstopError::InvalidRiskParams
    );
    require!(
        max_allocation_bps > 0 && u64::from(max_allocation_bps) <= BPS,
        BackstopError::InvalidRiskParams
    );
    require!(
        payout_fee_bps <= MAX_PAYOUT_FEE_BPS,
        BackstopError::InvalidRiskParams
    );

    let risk = &mut ctx.accounts.risk;
    risk.reserve_bps = reserve_bps;
    risk.max_allocation_bps = max_allocation_bps;
    risk.deposit_cap = deposit_cap;
    risk.payout_fee_bps = payout_fee_bps;
    risk.bump = ctx.bumps.risk;

    emit!(RiskParamsUpdated {
        reserve_bps,
        max_allocation_bps,
        deposit_cap,
        payout_fee_bps,
    });
    Ok(())
}
