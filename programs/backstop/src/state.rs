use anchor_lang::prelude::*;

/// Seeds `["config"]`.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub collateral_mint: Pubkey,
    /// A collateral (USDC) token account that receives swept creator fees.
    pub fee_destination: Pubkey,
    pub grace_secs: i64,
    pub next_market_nonce: u64,
    pub bump: u8,
}

/// Seeds `["touch", pm_market]`.
#[account]
#[derive(InitSpace)]
pub struct TouchMarket {
    pub pm_market: Pubkey,
    pub feed_id: [u8; 32],
    /// 0 = Down (touch if price <= barrier), 1 = Up (price >= barrier).
    pub direction: u8,
    pub barrier_e8: i64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub touched: bool,
    pub touched_price_e8: i64,
    pub touched_publish_time: i64,
    pub resolved: bool,
    pub bump: u8,
}
