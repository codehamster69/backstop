use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::EpochStarted;
use crate::state::{Config, Vault};

#[derive(Accounts)]
pub struct StartEpoch<'info> {
    pub keeper: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = keeper @ BackstopError::NotKeeper)]
    pub config: Box<Account<'info, Config>>,

    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(address = vault.share_mint)]
    pub share_mint: Box<Account<'info, Mint>>,
}

pub fn handler(ctx: Context<StartEpoch>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    require!(vault.state == VAULT_OPEN, BackstopError::VaultNotOpen);
    vault.state = VAULT_LIVE;
    emit!(EpochStarted {
        epoch: vault.epoch,
        usdc_balance: ctx.accounts.vault_usdc.amount,
        share_supply: ctx.accounts.share_mint.supply,
    });
    Ok(())
}
