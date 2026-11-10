//! Oracle module (SPEC 4.1): market creation, touch recording, resolution, fee sweep.

pub mod create_touch_market;
pub mod initialize;
pub mod pm_amm_cpi;
pub mod pyth;
pub mod record_touch;
pub mod resolve;
pub mod set_config;
pub mod sweep_fees;

#[allow(ambiguous_glob_reexports)]
pub use create_touch_market::*;
#[allow(ambiguous_glob_reexports)]
pub use initialize::*;
#[allow(ambiguous_glob_reexports)]
pub use record_touch::*;
#[allow(ambiguous_glob_reexports)]
pub use resolve::*;
#[allow(ambiguous_glob_reexports)]
pub use set_config::*;
#[allow(ambiguous_glob_reexports)]
pub use sweep_fees::*;
