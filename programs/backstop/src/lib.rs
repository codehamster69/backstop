// Anchor 1.0 #[program] macro generates cfgs and code that trip these lints.
#![allow(unexpected_cfgs)]
#![allow(clippy::diverging_sub_expression, clippy::too_many_arguments)]

//! Backstop: liquidation insurance on pm-AMM prediction markets, resolved from Pyth.
//!
//! Module `oracle` (SPEC 4.1): creates pm-AMM markets owned by the `MarketAuthority`
//! PDA, latches barrier touches proven by Pyth `PriceUpdateV2` accounts, and resolves
//! the markets at expiry. Module `vault` (SPEC 4.2) is WP04.

pub mod constants;
pub mod errors;
pub mod events;
pub mod oracle;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use errors::*;
pub use events::*;
pub use oracle::*;
pub use state::*;

// Devnet program id. The matching keypair is NOT in git.
declare_id!("DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa");

#[program]
pub mod backstop {
    use super::*;

    /// Creates `Config` and the `MarketAuthority` USDC ATA. Once; the signer becomes admin.
    pub fn initialize(
        ctx: Context<Initialize>,
        keeper: Pubkey,
        fee_destination: Pubkey,
        grace_secs: i64,
    ) -> Result<()> {
        oracle::initialize::handler(ctx, keeper, fee_destination, grace_secs)
    }

    /// Admin only. Replaces keeper, fee destination and grace period.
    pub fn set_config(
        ctx: Context<SetConfig>,
        keeper: Pubkey,
        fee_destination: Pubkey,
        grace_secs: i64,
    ) -> Result<()> {
        oracle::set_config::handler(ctx, keeper, fee_destination, grace_secs)
    }

    /// Keeper only. Creates a pm-AMM market owned by `MarketAuthority` and its `TouchMarket`.
    pub fn create_touch_market(
        ctx: Context<CreateTouchMarket>,
        market_id: u64,
        feed_id: [u8; 32],
        direction: u8,
        barrier_e8: i64,
        end_ts: i64,
        initial_price_bps: u16,
        name: String,
    ) -> Result<()> {
        oracle::create_touch_market::handler(
            ctx,
            market_id,
            feed_id,
            direction,
            barrier_e8,
            end_ts,
            initial_price_bps,
            name,
        )
    }

    /// Permissionless. Latches a touch proven by a fully verified Pyth `PriceUpdateV2`.
    pub fn record_touch(ctx: Context<RecordTouch>) -> Result<()> {
        oracle::record_touch::handler(ctx)
    }

    /// Permissionless. Resolves the pm-AMM market YES (touched) or NO (untouched after grace).
    pub fn resolve(ctx: Context<Resolve>) -> Result<()> {
        oracle::resolve::handler(ctx)
    }

    /// Permissionless. Moves the creator fees held by `MarketAuthority` to `config.fee_destination`.
    pub fn sweep_fees(ctx: Context<SweepFees>) -> Result<()> {
        oracle::sweep_fees::handler(ctx)
    }
}
