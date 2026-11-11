//! Vault module (SPEC 4.2): underwriters pool USDC, the keeper deploys it as pm-AMM
//! liquidity during a Live epoch, and settled markets pay back into the vault.

pub mod abandon_allocation;
pub mod abandon_payout;
pub mod allocate;
pub mod collect_payout;
pub mod deposit;
pub mod end_epoch;
pub mod init_vault;
pub mod math;
pub mod payout;
pub mod pm_amm_lp;
pub mod set_risk_params;
pub mod settle;
pub mod start_epoch;
pub mod withdraw;

#[allow(ambiguous_glob_reexports)]
pub use abandon_allocation::*;
#[allow(ambiguous_glob_reexports)]
pub use abandon_payout::*;
#[allow(ambiguous_glob_reexports)]
pub use allocate::*;
#[allow(ambiguous_glob_reexports)]
pub use collect_payout::*;
#[allow(ambiguous_glob_reexports)]
pub use deposit::*;
#[allow(ambiguous_glob_reexports)]
pub use end_epoch::*;
#[allow(ambiguous_glob_reexports)]
pub use init_vault::*;
#[allow(ambiguous_glob_reexports)]
pub use payout::*;
#[allow(ambiguous_glob_reexports)]
pub use set_risk_params::*;
#[allow(ambiguous_glob_reexports)]
pub use settle::*;
#[allow(ambiguous_glob_reexports)]
pub use start_epoch::*;
#[allow(ambiguous_glob_reexports)]
pub use withdraw::*;
