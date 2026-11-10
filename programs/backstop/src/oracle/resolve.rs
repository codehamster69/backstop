use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::Resolved;
use crate::oracle::pm_amm_cpi;
use crate::state::{Config, TouchMarket};

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    #[account(mut, seeds = [TOUCH_SEED, touch_market.pm_market.as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: system-owned PDA with no data; signs the pm-AMM CPI.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub market_authority: UncheckedAccount<'info>,

    /// CHECK: must be the market this TouchMarket was created for; pm-AMM checks the rest.
    #[account(mut, address = touch_market.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<Resolve>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let tm = &mut ctx.accounts.touch_market;
    require!(!tm.resolved, BackstopError::AlreadyResolved);
    require!(now >= tm.end_ts, BackstopError::NotExpired);
    if !tm.touched {
        let grace_end = tm
            .end_ts
            .checked_add(ctx.accounts.config.grace_secs)
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        require!(now >= grace_end, BackstopError::InGracePeriod);
    }

    let side = if tm.touched {
        pm_amm_cpi::SIDE_YES
    } else {
        pm_amm_cpi::SIDE_NO
    };
    let bump = ctx.bumps.market_authority;
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[bump]];
    pm_amm_cpi::resolve_market(
        &ctx.accounts.market_authority.to_account_info(),
        &ctx.accounts.pm_market.to_account_info(),
        &ctx.accounts.pm_amm_program.to_account_info(),
        side,
        &[seeds],
    )?;

    tm.resolved = true;
    emit!(Resolved {
        touch_market: tm.key(),
        pm_market: tm.pm_market,
        yes: tm.touched,
        resolved_at: now
    });
    Ok(())
}
