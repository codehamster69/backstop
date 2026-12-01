use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const AUTHORITY_SEED: &[u8] = b"authority";
pub const TOUCH_SEED: &[u8] = b"touch";

/// pm-AMM program (devnet and mainnet).
pub const PM_AMM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Pyth Solana receiver program (devnet and mainnet).
pub const PYTH_RECEIVER_ID: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/// Metaplex Token Metadata program.
pub const TOKEN_METADATA_ID: Pubkey = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/// Collateral is 6-decimal USDC.
pub const USDC_DECIMALS: u8 = 6;

/// Direction byte stored in `TouchMarket.direction`.
pub const DIRECTION_DOWN: u8 = 0;
pub const DIRECTION_UP: u8 = 1;

/// Upper bound on `grace_secs` (7 days) so a typo cannot lock markets for years.
pub const MAX_GRACE_SECS: i64 = 7 * 24 * 60 * 60;

// ---- lamport budget for pm-AMM `initialize_market` ------------------------
// pm-AMM uses `MarketAuthority` as payer for: Market (443 bytes), YES and NO mints
// (82 each), the vault token account (165) and two Metaplex metadata accounts.
// The budget is deliberately generous; whatever is left after the CPI is refunded
// to the keeper in the same instruction.
pub const PM_MARKET_LEN: usize = 443;
pub const SPL_MINT_LEN: usize = 82;
pub const SPL_TOKEN_ACCOUNT_LEN: usize = 165;
/// mpl-token-metadata `MAX_METADATA_LEN`.
pub const METADATA_MAX_LEN: usize = 679;
/// Upper bound on the Metaplex protocol fee per `CreateMetadataAccountV3` (0.01 SOL today).
pub const METAPLEX_FEE_ALLOWANCE: u64 = 15_000_000;

// ---- vault module (SPEC 4.2) ----------------------------------------------
pub const VAULT_SEED: &[u8] = b"vault";
pub const VAULT_AUTHORITY_SEED: &[u8] = b"vault_authority";
pub const SHARE_MINT_SEED: &[u8] = b"share_mint";
pub const ALLOC_SEED: &[u8] = b"alloc";

/// `Vault.state` values.
pub const VAULT_OPEN: u8 = 0;
pub const VAULT_LIVE: u8 = 1;

/// Vault shares have the same 6 decimals as USDC (1 share = 1 USDC at a share price of 1).
pub const SHARE_DECIMALS: u8 = 6;
/// The first deposit must be at least 10 USDC.
pub const MIN_FIRST_DEPOSIT: u64 = 10_000_000;
/// Shares minted to the lock account on the first deposit and never movable (1 USDC worth).
pub const LOCKED_SHARES: u64 = 1_000_000;

/// pm-AMM `LpPosition::LEN`; `VaultAuthority` pays this rent inside `deposit_liquidity`.
pub const PM_LP_POSITION_LEN: usize = 145;
/// Anchor discriminators of pm-AMM accounts (vendored IDL).
pub const PM_MARKET_DISC: [u8; 8] = [219, 190, 213, 55, 0, 227, 198, 154];
pub const PM_LP_POSITION_DISC: [u8; 8] = [105, 241, 37, 200, 224, 2, 252, 90];

// ---- payout at the touch and vault risk limits (UP01) ----------------------
pub const RISK_SEED: &[u8] = b"risk";
pub const PAYOUT_SEED: &[u8] = b"payout";
pub const PAYOUT_AUTHORITY_SEED: &[u8] = b"payout_authority";

/// Basis points in 100%.
pub const BPS: u64 = 10_000;
/// Defaults for `set_risk_params` (SPEC 4.2): share of vault value `allocate` leaves liquid,
/// and the cap on one allocation as a share of vault value.
pub const DEFAULT_RESERVE_BPS: u16 = 3_000;
pub const DEFAULT_MAX_ALLOCATION_BPS: u16 = 2_000;
/// `payout_fee_bps` may not exceed 1%.
pub const MAX_PAYOUT_FEE_BPS: u16 = 100;

/// `create_touch_market` needs a Pyth price no older than this.
pub const CREATE_PRICE_MAX_AGE_SECS: i64 = 120;
/// `create_touch_market` rejects `end_ts` more than 30 days ahead.
pub const MAX_MARKET_DURATION_SECS: i64 = 30 * 24 * 60 * 60;
/// `abandon_payout` waits this long after the pm-AMM market's `end_ts` (7 days).
pub const PAYOUT_ABANDON_DELAY_SECS: i64 = 7 * 24 * 60 * 60;

// ---- keep me covered: cover plans (HW04) -----------------------------------
pub const PLAN_SEED: &[u8] = b"plan";
pub const PLAN_AUTHORITY_SEED: &[u8] = b"plan_authority";

/// Daily markets expire on a grid at 08:00 UTC: `end_ts % DAY_SECS == DAILY_GRID_OFFSET_SECS`.
pub const DAY_SECS: i64 = 86_400;
pub const DAILY_GRID_OFFSET_SECS: i64 = 8 * 60 * 60;
/// `renew_cover` needs a Pyth price no older than this.
pub const RENEW_PRICE_MAX_AGE_SECS: i64 = 120;
/// Plan limits checked by `open_plan` / `update_plan`.
pub const MAX_PLAN_DISTANCE_BPS: u16 = 5_000;
pub const MIN_PLAN_COVER: u64 = 1_000_000;
pub const MIN_PLAN_PRICE_BPS: u16 = 100;
pub const MAX_PLAN_PRICE_BPS: u16 = 9_900;
pub const MAX_PLAN_DURATION_SECS: i64 = 30 * 24 * 60 * 60;
/// A renewal's YES must be within this share of `cover_usdc` (2%), unless the whole
/// `max_premium_usdc` was spent and still bought less.
pub const PLAN_COVER_SLACK_BPS: u64 = 200;
/// pm-AMM protocol DAO; its USDC ATA receives half the swap fee (`@pm-amm/sdk` PROTOCOL_DAO).
pub const PM_PROTOCOL_DAO: Pubkey = pubkey!("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");
