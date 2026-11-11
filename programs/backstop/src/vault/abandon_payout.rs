use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::PayoutAbandoned;
use crate::state::{Config, PayoutLedger, RiskState};
use crate::vault::pm_amm_lp;

/// Admin-only write-off of payout YES that can never be collected (mirrors
/// `abandon_allocation`). `payouts_outstanding` counts bought YES at 1 USDC in the share price
/// until `collect_payout`; if the market can never resolve YES (pm-AMM upgraded, broke or
/// closed the market) that value would be fictional forever. This drops it from the books.
///
/// Refused while the market is resolved YES (collect it instead) and, while the market still
/// reads as a pm-AMM market, until 7 days after its `end_ts`, so a normal resolution always
/// gets the chance to run first. The YES stay with `PayoutAuthority`.
#[derive(Accounts)]
pub struct AbandonPayout<'info> {
    pub admin: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ BackstopError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,

    #[account(mut, seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,

    #[account(
        mut,
        seeds = [PAYOUT_SEED, pm_market.key().as_ref()],
        bump = payout_ledger.bump,
        constraint = !payout_ledger.collected @ BackstopError::AlreadyCollected,
    )]
    pub payout_ledger: Box<Account<'info, PayoutLedger>>,

    /// CHECK: address checked; owner and layout read in the handler when present.
    #[account(address = payout_ledger.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<AbandonPayout>) -> Result<()> {
    if let Ok(m) = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info()) {
        require!(
            !(m.resolved && m.winning_side == pm_amm_lp::WINNING_YES),
            BackstopError::MarketResolvedUseCollect
        );
        let earliest = m
            .end_ts
            .checked_add(PAYOUT_ABANDON_DELAY_SECS)
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        require!(
            m.resolved || Clock::get()?.unix_timestamp >= earliest,
            BackstopError::AbandonTooEarly
        );
    }

    let yes_amount = ctx.accounts.payout_ledger.yes_bought;
    ctx.accounts.payout_ledger.collected = true;
    let risk = &mut ctx.accounts.risk;
    risk.payouts_outstanding = risk.payouts_outstanding.saturating_sub(yes_amount);

    emit!(PayoutAbandoned {
        pm_market: ctx.accounts.pm_market.key(),
        yes_amount,
        payouts_outstanding: risk.payouts_outstanding,
    });
    Ok(())
}
