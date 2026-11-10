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
