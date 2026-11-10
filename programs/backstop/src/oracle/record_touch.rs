use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::Touched;
use crate::oracle::pyth::{check_barrier, load_price_update, VerificationLevel};
use crate::state::TouchMarket;

#[derive(Accounts)]
pub struct RecordTouch<'info> {
    #[account(mut, seeds = [TOUCH_SEED, touch_market.pm_market.as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: owner, discriminator, verification level and contents are checked in the handler.
    pub price_update: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<RecordTouch>) -> Result<()> {
    let tm = &mut ctx.accounts.touch_market;
    require!(!tm.touched, BackstopError::AlreadyTouched);
    require!(!tm.resolved, BackstopError::AlreadyResolved);

    let update = load_price_update(&ctx.accounts.price_update.to_account_info())?;
    require!(
        update.verification_level == VerificationLevel::Full,
        BackstopError::PriceNotFullyVerified
    );
    let msg = update.price_message;
    require!(msg.feed_id == tm.feed_id, BackstopError::FeedMismatch);
    require!(
        msg.publish_time >= tm.start_ts,
        BackstopError::PublishTimeBeforeStart
    );
    require!(
        msg.publish_time <= tm.end_ts,
        BackstopError::PublishTimeAfterEnd
    );

    let check = check_barrier(msg.price, msg.exponent, tm.barrier_e8, tm.direction)?;
    require!(check.touched, BackstopError::BarrierNotTouched);

    tm.touched = true;
    tm.touched_price_e8 = check.price_e8;
    tm.touched_publish_time = msg.publish_time;

    emit!(Touched {
        touch_market: tm.key(),
        pm_market: tm.pm_market,
        price_e8: check.price_e8,
        publish_time: msg.publish_time,
    });
    Ok(())
}
