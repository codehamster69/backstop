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

/// Seeds `["vault"]`. Underwriter vault (SPEC 4.2).
#[account]
#[derive(InitSpace)]
pub struct Vault {
    /// 0 Open (deposits and withdrawals allowed), 1 Live (capital deployed to markets).
    pub state: u8,
    pub epoch: u64,
    pub active_allocations: u16,
    /// Seeds `["share_mint"]`, 6 decimals, mint authority `VaultAuthority`.
    pub share_mint: Pubkey,
    /// ATA of (`VaultAuthority`, `config.collateral_mint`).
    pub usdc_account: Pubkey,
    pub bump: u8,
}

/// Seeds `["alloc", pm_market]`. One vault LP position in one pm-AMM market.
#[account]
#[derive(InitSpace)]
pub struct Allocation {
    pub pm_market: Pubkey,
    /// Raw USDC deposited into the pm-AMM pool.
    pub amount: u64,
    pub settled: bool,
    pub bump: u8,
}

/// Seeds `["risk"]`. Vault risk limits and payout totals (UP01). A separate PDA so the live
/// `Config` and `Vault` layouts stay unchanged across the in-place upgrade. Created by the
/// admin with `set_risk_params`; `deposit`, `withdraw`, `allocate` and `payout` need it.
#[account]
#[derive(InitSpace)]
pub struct RiskState {
    /// Share of vault value that `allocate` must leave liquid, in bps.
    pub reserve_bps: u16,
    /// Cap on a single allocation as a share of vault value, in bps.
    pub max_allocation_bps: u16,
    /// Fee kept by the vault on each `payout`, in bps (max 100).
    pub payout_fee_bps: u16,
    /// Max vault value (`usdc + payouts_outstanding`) after a deposit, raw USDC; 0 = no cap.
    pub deposit_cap: u64,
    /// Raw YES bought by `payout` and not yet collected, valued at 1 USDC each. Counted in
    /// the share price.
    pub payouts_outstanding: u64,
    /// Lifetime raw YES bought by `payout`.
    pub total_payouts: u64,
    /// Lifetime raw USDC received by `collect_payout`.
    pub total_collected: u64,
    /// Lifetime raw USDC kept as payout fees.
    pub total_payout_fees: u64,
    /// `Vault.epoch` of the value snapshot below.
    pub value_epoch: u64,
    /// Vault value (`usdc + payouts_outstanding`) at the first `allocate` of `value_epoch`;
    /// the base for `reserve_bps` and `max_allocation_bps`.
    pub epoch_value: u64,
    pub snapshot_set: bool,
    pub bump: u8,
    /// Room for later fields without a realloc.
    pub reserved: [u8; 64],
}

/// Seeds `["payout", pm_market]`. YES the vault bought in one market through `payout`.
#[account]
#[derive(InitSpace)]
pub struct PayoutLedger {
    pub pm_market: Pubkey,
    /// Raw YES bought (= raw USDC value at 1 USDC per YES).
    pub yes_bought: u64,
    /// Raw USDC paid to holders (`yes_bought - fees`).
    pub usdc_paid: u64,
    /// Raw USDC kept as payout fees.
    pub fees: u64,
    /// Set by `collect_payout` (or `abandon_payout`).
    pub collected: bool,
    pub bump: u8,
}

/// Seeds `["plan", owner, feed_id, [direction]]`. A trader's auto-renewing cover (HW04,
/// SPEC 4.2b). Owns a USDC ATA (transit) and one YES ATA per market it bought.
#[account]
#[derive(InitSpace)]
pub struct CoverPlan {
    pub owner: Pubkey,
    pub feed_id: [u8; 32],
    /// Cover side: 0 Down (protects a long), 1 Up (protects a short).
    pub direction: u8,
    /// Target barrier distance from spot, bps.
    pub distance_bps: u16,
    /// Accepted band around `distance_bps`, bps.
    pub distance_tol_bps: u16,
    /// Raw YES to buy per renewal (the payout size).
    pub cover_usdc: u64,
    /// Raw USDC a renewal may spend at most.
    pub max_premium_usdc: u64,
    /// Cap on the all-in USDC paid per YES, bps of 1 USDC.
    pub max_price_bps: u16,
    /// No renewal buys a market that expires after this.
    pub end_ts: i64,
    pub active: bool,
    pub last_market: Pubkey,
    /// `end_ts` of the market bought by the last renewal (one renewal per expiry).
    pub last_end_ts: i64,
    pub renewals: u32,
    /// Lifetime raw USDC spent on renewals.
    pub total_premium: u64,
    /// Lifetime raw YES bought by renewals.
    pub total_cover: u64,
    pub created_ts: i64,
    pub bump: u8,
    pub reserved: [u8; 64],
}
