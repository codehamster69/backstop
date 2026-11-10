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

#[event]
pub struct VaultInitialized {
    pub vault: Pubkey,
    pub share_mint: Pubkey,
    pub usdc_account: Pubkey,
}

#[event]
pub struct VaultDeposited {
    pub user: Pubkey,
    pub amount: u64,
    pub shares: u64,
    /// Shares minted to the lock account (non-zero on the first deposit only).
    pub locked_shares: u64,
    pub epoch: u64,
}

#[event]
pub struct VaultWithdrawn {
    pub user: Pubkey,
    pub shares: u64,
    pub amount: u64,
    pub epoch: u64,
}

#[event]
pub struct EpochStarted {
    pub epoch: u64,
    pub usdc_balance: u64,
    pub share_supply: u64,
}

#[event]
pub struct Allocated {
    pub pm_market: Pubkey,
    pub amount: u64,
    pub epoch: u64,
    pub active_allocations: u16,
}

#[event]
pub struct AllocationSettled {
    pub pm_market: Pubkey,
    /// pm-AMM winning side: 1 YES, 2 NO.
    pub winning_side: u8,
    pub residual_yes: u64,
    pub residual_no: u64,
    /// USDC paid back into the vault by `claim_winnings`.
    pub usdc_received: u64,
    pub active_allocations: u16,
}

#[event]
pub struct EpochEnded {
    pub epoch: u64,
    pub usdc_balance: u64,
    pub share_supply: u64,
}

#[event]
pub struct AllocationAbandoned {
    pub pm_market: Pubkey,
    pub amount: u64,
    pub epoch: u64,
    pub active_allocations: u16,
}

#[event]
pub struct FeeSweepDeferred {
    pub amount: u64,
    pub epoch: u64,
}
