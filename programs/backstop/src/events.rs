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

// ---- UP01 ----

#[event]
pub struct RiskParamsUpdated {
    pub reserve_bps: u16,
    pub max_allocation_bps: u16,
    pub deposit_cap: u64,
    pub payout_fee_bps: u16,
}

/// The vault bought `amount` touched YES from `holder` and paid `usdc_paid` (= amount - fee).
#[event]
pub struct PaidOut {
    pub pm_market: Pubkey,
    pub holder: Pubkey,
    pub caller: Pubkey,
    pub amount: u64,
    pub fee: u64,
    pub usdc_paid: u64,
    /// true when authorized by the delegation to `PayoutAuthority`, false by holder signature.
    pub delegated: bool,
    pub payouts_outstanding: u64,
}

#[event]
pub struct PayoutCollected {
    pub pm_market: Pubkey,
    pub yes_amount: u64,
    pub usdc_received: u64,
    pub payouts_outstanding: u64,
}

#[event]
pub struct PayoutAbandoned {
    pub pm_market: Pubkey,
    pub yes_amount: u64,
    pub payouts_outstanding: u64,
}

/// Base for the allocation caps of `epoch`: vault value at its first `allocate`.
#[event]
pub struct EpochValueSnapshot {
    pub epoch: u64,
    pub value: u64,
}

// ---- cover plans (HW04) ----

/// `open_plan`, for a new or a reopened plan.
#[event]
pub struct PlanOpened {
    pub plan: Pubkey,
    pub owner: Pubkey,
    pub feed_id: [u8; 32],
    pub direction: u8,
    pub distance_bps: u16,
    pub distance_tol_bps: u16,
    pub cover_usdc: u64,
    pub max_premium_usdc: u64,
    pub max_price_bps: u16,
    pub end_ts: i64,
}

#[event]
pub struct PlanUpdated {
    pub plan: Pubkey,
    pub distance_bps: u16,
    pub distance_tol_bps: u16,
    pub cover_usdc: u64,
    pub max_premium_usdc: u64,
    pub max_price_bps: u16,
    pub end_ts: i64,
}

#[event]
pub struct PlanClosed {
    pub plan: Pubkey,
    pub owner: Pubkey,
    pub renewals: u32,
}

#[event]
pub struct CoverRenewed {
    pub plan: Pubkey,
    pub owner: Pubkey,
    pub pm_market: Pubkey,
    pub caller: Pubkey,
    pub end_ts: i64,
    pub barrier_e8: i64,
    pub price_e8: i64,
    pub premium: u64,
    pub yes_bought: u64,
    pub renewals: u32,
}

#[event]
pub struct PlanPaidOut {
    pub plan: Pubkey,
    pub owner: Pubkey,
    pub pm_market: Pubkey,
    pub caller: Pubkey,
    pub amount: u64,
    pub fee: u64,
    pub usdc_paid: u64,
    pub payouts_outstanding: u64,
}

#[event]
pub struct CoverReleased {
    pub plan: Pubkey,
    pub owner: Pubkey,
    pub yes_mint: Pubkey,
    pub amount: u64,
}
