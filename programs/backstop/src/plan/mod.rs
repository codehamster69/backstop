//! Plan module (SPEC 4.2b, HW04): "Keep me covered". A trader opens a `CoverPlan` once and
//! delegates a USDC budget to `PlanAuthority`; anyone (the keeper) then renews the cover on
//! each day's market inside the plan's limits, and pays it out at the touch.

pub mod manage;
pub mod payout_plan;
pub mod release_cover;
pub mod renew_cover;

#[allow(ambiguous_glob_reexports)]
pub use manage::*;
#[allow(ambiguous_glob_reexports)]
pub use payout_plan::*;
#[allow(ambiguous_glob_reexports)]
pub use release_cover::*;
#[allow(ambiguous_glob_reexports)]
pub use renew_cover::*;

use anchor_lang::prelude::*;

use crate::constants::PLAN_SEED;
use crate::state::CoverPlan;

/// Signer seeds of a plan PDA, from its stored fields.
pub fn plan_seeds(p: &CoverPlan) -> ([u8; 1], [u8; 1]) {
    ([p.direction], [p.bump])
}

/// Runs `f` with the plan PDA's signer seeds.
pub fn with_plan_signer<R>(p: &CoverPlan, f: impl FnOnce(&[&[u8]]) -> Result<R>) -> Result<R> {
    let (dir, bump) = plan_seeds(p);
    let seeds: &[&[u8]] = &[PLAN_SEED, p.owner.as_ref(), &p.feed_id, &dir, &bump];
    f(seeds)
}
