use anchor_lang::prelude::*;

#[error_code]
pub enum BackstopError {
    #[msg("Signer is not the config admin")]
    NotAdmin,
    #[msg("Signer is not the config keeper")]
    NotKeeper,
    #[msg("grace_secs must be between 0 and 7 days")]
    InvalidGrace,
    #[msg("Collateral mint must have 6 decimals")]
    InvalidCollateralMint,
    #[msg(
        "fee_destination account does not match the argument or is not a collateral token account"
    )]
    InvalidFeeDestination,
    #[msg("direction must be 0 (Down) or 1 (Up)")]
    InvalidDirection,
    #[msg("barrier_e8 must be positive")]
    InvalidBarrier,
    #[msg("end_ts must be in the future")]
    InvalidEndTs,
    #[msg("market_id must be >= config.next_market_nonce")]
    MarketIdTooLow,
    #[msg("Price update account is not owned by the Pyth receiver program")]
    InvalidPriceOwner,
    #[msg("Price update account has the wrong discriminator or layout")]
    InvalidPriceAccount,
    #[msg("Price update is not fully verified")]
    PriceNotFullyVerified,
    #[msg("Price update feed id does not match the market")]
    FeedMismatch,
    #[msg("Price update publish time is before the market start")]
    PublishTimeBeforeStart,
    #[msg("Price update publish time is after the market end")]
    PublishTimeAfterEnd,
    #[msg("Price is not positive")]
    NonPositivePrice,
    #[msg("Price does not satisfy the barrier")]
    BarrierNotTouched,
    #[msg("Market is already touched")]
    AlreadyTouched,
    #[msg("Market is already resolved")]
    AlreadyResolved,
    #[msg("Market has not reached end_ts")]
    NotExpired,
    #[msg("Untouched market is still inside the grace period")]
    InGracePeriod,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Wrong pm-AMM market account")]
    WrongPmMarket,
    // ---- vault module ----
    #[msg("Vault is not Open")]
    VaultNotOpen,
    #[msg("Vault is not Live")]
    VaultNotLive,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("First deposit must be at least 10 USDC")]
    FirstDepositTooSmall,
    #[msg("Deposit would mint zero shares")]
    ZeroShares,
    #[msg("Withdrawal would pay zero USDC")]
    ZeroPayout,
    #[msg("Vault has shares outstanding but no USDC")]
    VaultEmpty,
    #[msg("Vault USDC balance is too low for this allocation")]
    InsufficientVaultBalance,
    #[msg("Epoch still has unsettled allocations")]
    AllocationsOutstanding,
    #[msg("Too many active allocations")]
    TooManyAllocations,
    #[msg("Allocation is already settled")]
    AlreadySettled,
    #[msg("Account is not a pm-AMM market or LP position")]
    InvalidPmAccount,
    #[msg("pm-AMM market is not resolved")]
    PmMarketNotResolved,
    // ---- WP11 security review ----
    #[msg("Signer is not the program's upgrade authority")]
    NotUpgradeAuthority,
    #[msg("Market has reached end_ts")]
    MarketExpired,
    #[msg("pm-AMM market is resolved; use settle")]
    MarketResolvedUseSettle,
    // ---- UP01 payout at the touch, vault caps, creation guards ----
    #[msg("Market is not touched")]
    NotTouched,
    #[msg("Vault USDC is too low for this payout; pass a smaller amount")]
    ReserveEmpty,
    #[msg("YES account is not delegated to PayoutAuthority for this amount, and the holder did not sign")]
    PayoutNotAuthorized,
    #[msg("Holder must be the owner of the YES account and not a Backstop PDA")]
    InvalidHolder,
    #[msg("Payout is already collected")]
    AlreadyCollected,
    #[msg("pm-AMM market resolved NO; payout YES is worthless (see abandon_payout)")]
    PayoutMarketResolvedNo,
    #[msg("pm-AMM market is resolved YES; use collect_payout")]
    MarketResolvedUseCollect,
    #[msg("Too early to abandon this payout")]
    AbandonTooEarly,
    #[msg("Vault liquid USDC is too low for this withdrawal")]
    InsufficientLiquidity,
    #[msg("Deposit would take the vault over its deposit cap")]
    DepositCapExceeded,
    #[msg("Allocation would leave less than reserve_bps of vault value liquid")]
    ReserveTooLow,
    #[msg("Allocation is larger than max_allocation_bps of vault value")]
    AllocationTooLarge,
    #[msg("Risk parameter out of range")]
    InvalidRiskParams,
    #[msg("Price update is older than 120 seconds")]
    StalePrice,
    #[msg("Barrier is already crossed at the current price")]
    BarrierAlreadyCrossed,
    #[msg("end_ts is more than 30 days ahead")]
    EndTsTooFar,
    #[msg("Barrier is inside the price's confidence band")]
    BarrierWithinConfidence,
    // ---- cover plans (HW04) ----
    #[msg("Plan is already active; use update_plan")]
    PlanAlreadyActive,
    #[msg("Plan is not active")]
    PlanInactive,
    #[msg("Plan distance must be 1..=5000 bps and the tolerance at most the distance")]
    InvalidPlanDistance,
    #[msg("Plan cover must be at least 1 USDC and the max premium above 0 and below the cover")]
    InvalidPlanAmounts,
    #[msg("Plan max price must be 100..=9900 bps")]
    InvalidPlanPrice,
    #[msg("Plan end must be in the future and at most 30 days ahead")]
    InvalidPlanEnd,
    #[msg("Only the plan owner may do this")]
    NotPlanOwner,
    #[msg("Market asset or side does not match the plan")]
    PlanMarketMismatch,
    #[msg("Market is already touched or resolved")]
    MarketNotOpen,
    #[msg("Market does not expire on the 08:00 UTC daily grid")]
    NotDailyMarket,
    #[msg("Market is not the next daily expiry")]
    NotNextExpiry,
    #[msg("Plan is already renewed for this expiry")]
    AlreadyRenewed,
    #[msg("Market expires after the plan's end")]
    PlanEnded,
    #[msg("Barrier distance from spot is outside the plan's band")]
    BarrierOutOfRange,
    #[msg("Renewal would spend more than the plan's max premium")]
    PremiumCapExceeded,
    #[msg("Owner's USDC is not delegated to PlanAuthority for this amount")]
    PlanNotFunded,
    #[msg("Owner's USDC balance is below the renewal amount")]
    PlanInsufficientFunds,
    #[msg("Average price per YES is above the plan's max price")]
    PriceCapExceeded,
    #[msg("Renewal buys more YES than the plan's cover")]
    CoverTooLarge,
    #[msg("Renewal buys less YES than the plan's cover without spending the full premium")]
    CoverTooSmall,
}
