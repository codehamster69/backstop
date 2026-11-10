use anchor_lang::prelude::*;

// Devnet program id. The matching keypair is NOT in git.
declare_id!("DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa");

#[program]
pub mod backstop {
    use super::*;

    /// Placeholder instruction so the program builds and exports an IDL.
    /// WP03 and WP04 replace this with the oracle and vault modules.
    pub fn ping(_ctx: Context<Ping>) -> Result<()> {
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Ping {}
