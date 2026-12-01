// Anchor 1.0 #[program] macro generates cfgs and code that trip these lints.
#![allow(unexpected_cfgs)]
#![allow(clippy::diverging_sub_expression, clippy::too_many_arguments)]

//! Backstop: liquidation insurance on pm-AMM prediction markets, resolved from Pyth.
//!
//! Module `oracle` (SPEC 4.1): creates pm-AMM markets owned by the `MarketAuthority`
//! PDA, latches barrier touches proven by Pyth `PriceUpdateV2` accounts, and resolves
//! the markets at expiry. Module `vault` (SPEC 4.2): underwriters deposit USDC for shares,
//! the keeper deploys it as pm-AMM liquidity in Live epochs, and settled markets pay back.

pub mod constants;
pub mod errors;
pub mod events;
pub mod oracle;
pub mod plan;
pub mod state;
pub mod vault;

use anchor_lang::prelude::*;

pub use constants::*;
pub use errors::*;
pub use events::*;
#[allow(ambiguous_glob_reexports)]
pub use oracle::*;
#[allow(ambiguous_glob_reexports)]
pub use plan::*;
pub use state::*;
#[allow(ambiguous_glob_reexports)]
pub use vault::*;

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

    // ---- vault module (SPEC 4.2) ----

    /// Admin only, once. Creates `Vault`, the share mint, the vault USDC ATA and the
    /// locked-shares account, and points `config.fee_destination` at the vault USDC.
    pub fn init_vault(ctx: Context<InitVault>) -> Result<()> {
        vault::init_vault::handler(ctx)
    }

    /// Open only. Deposits raw USDC for shares (first deposit >= 10 USDC, 1 USDC of shares locked).
    pub fn deposit(ctx: Context<VaultDeposit>, amount: u64) -> Result<()> {
        vault::deposit::handler(ctx, amount)
    }

    /// Open only. Burns shares for their pro-rata USDC.
    pub fn withdraw(ctx: Context<VaultWithdraw>, shares: u64) -> Result<()> {
        vault::withdraw::handler(ctx, shares)
    }

    /// Keeper only. Open to Live.
    pub fn start_epoch(ctx: Context<StartEpoch>) -> Result<()> {
        vault::start_epoch::handler(ctx)
    }

    /// Keeper only, Live only. Deposits vault USDC as pm-AMM liquidity in a Backstop market.
    pub fn allocate(ctx: Context<Allocate>, amount: u64) -> Result<()> {
        vault::allocate::handler(ctx, amount)
    }

    /// Permissionless. Claims residuals and winnings of a resolved market back into the vault.
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        vault::settle::handler(ctx)
    }

    /// Permissionless. Live to Open once every allocation is settled; `epoch += 1`.
    pub fn end_epoch(ctx: Context<EndEpoch>) -> Result<()> {
        vault::end_epoch::handler(ctx)
    }

    /// Admin only, Live only. Writes off an allocation whose market cannot be settled, so
    /// `end_epoch` is never blocked forever. See `vault/abandon_allocation.rs`.
    pub fn abandon_allocation(ctx: Context<AbandonAllocation>) -> Result<()> {
        vault::abandon_allocation::handler(ctx)
    }

    // ---- payout at the touch and vault risk limits (UP01) ----

    /// Admin only. Creates `RiskState` if missing and sets the vault risk limits.
    pub fn set_risk_params(
        ctx: Context<SetRiskParams>,
        reserve_bps: u16,
        max_allocation_bps: u16,
        deposit_cap: u64,
        payout_fee_bps: u16,
    ) -> Result<()> {
        vault::set_risk_params::handler(
            ctx,
            reserve_bps,
            max_allocation_bps,
            deposit_cap,
            payout_fee_bps,
        )
    }

    /// Permissionless. After a latched touch and before resolution, the vault buys `amount`
    /// YES at 1 USDC (minus `payout_fee_bps`), paid to the YES account's owner. Authorized by
    /// the holder's signature or a delegation to `PayoutAuthority`.
    pub fn payout(ctx: Context<Payout>, amount: u64) -> Result<()> {
        vault::payout::handler(ctx, amount)
    }

    /// Permissionless. After pm-AMM resolves YES, claims the payout YES into the vault.
    pub fn collect_payout(ctx: Context<CollectPayout>) -> Result<()> {
        vault::collect_payout::handler(ctx)
    }

    /// Admin only. Writes off payout YES of a market that cannot resolve YES.
    pub fn abandon_payout(ctx: Context<AbandonPayout>) -> Result<()> {
        vault::abandon_payout::handler(ctx)
    }

    // ---- keep me covered: cover plans (HW04, SPEC 4.2b) ----

    /// Owner signs. Opens a cover plan (or reopens an inactive one) for one asset and side.
    pub fn open_plan(
        ctx: Context<OpenPlan>,
        feed_id: [u8; 32],
        direction: u8,
        terms: PlanTerms,
    ) -> Result<()> {
        plan::manage::open_handler(ctx, feed_id, direction, terms)
    }

    /// Owner signs. Replaces the plan's limits and reactivates it.
    pub fn update_plan(ctx: Context<UpdatePlan>, terms: PlanTerms) -> Result<()> {
        plan::manage::update_handler(ctx, terms)
    }

    /// Owner signs. Stops renewals; the app revokes the USDC delegation.
    pub fn close_plan(ctx: Context<ClosePlan>) -> Result<()> {
        plan::manage::close_handler(ctx)
    }

    /// Permissionless. Buys the plan's cover on the next daily market within its limits,
    /// spending USDC the owner delegated to `PlanAuthority`.
    pub fn renew_cover(ctx: Context<RenewCover>, amount_in: u64) -> Result<()> {
        plan::renew_cover::handler(ctx, amount_in)
    }

    /// Permissionless. Pays a plan's touched YES at the touch, to the plan owner.
    pub fn payout_plan(ctx: Context<PayoutPlan>, amount: u64) -> Result<()> {
        plan::payout_plan::handler(ctx, amount)
    }

    /// Owner signs. Moves the plan's YES of one market to the owner's wallet.
    pub fn release_cover(ctx: Context<ReleaseCover>) -> Result<()> {
        plan::release_cover::handler(ctx)
    }
}
