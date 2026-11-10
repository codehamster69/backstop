use anchor_lang::prelude::*;

#[event]
pub struct ConfigInitialized {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub collateral_mint: Pubkey,
    pub fee_destination: Pubkey,
    pub grace_secs: i64,
}

#[event]
pub struct ConfigUpdated {
    pub keeper: Pubkey,
    pub fee_destination: Pubkey,
    pub grace_secs: i64,
}

#[event]
pub struct TouchMarketCreated {
    pub touch_market: Pubkey,
    pub pm_market: Pubkey,
    pub market_id: u64,
    pub feed_id: [u8; 32],
    pub direction: u8,
    pub barrier_e8: i64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub initial_price_bps: u16,
}

#[event]
pub struct Touched {
    pub touch_market: Pubkey,
    pub pm_market: Pubkey,
    pub price_e8: i64,
    pub publish_time: i64,
}

#[event]
pub struct Resolved {
    pub touch_market: Pubkey,
    pub pm_market: Pubkey,
    /// true = YES won (barrier touched), false = NO.
    pub yes: bool,
    pub resolved_at: i64,
}

#[event]
pub struct FeesSwept {
    pub amount: u64,
    pub fee_destination: Pubkey,
}
