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
}
