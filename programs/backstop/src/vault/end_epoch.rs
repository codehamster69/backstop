use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::EpochEnded;
use crate::state::Vault;

#[derive(Accounts)]
pub struct EndEpoch<'info> {
    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(address = vault.share_mint)]
    pub share_mint: Box<Account<'info, Mint>>,
}

pub fn handler(ctx: Context<EndEpoch>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    require!(vault.state == VAULT_LIVE, BackstopError::VaultNotLive);
    require!(
        vault.active_allocations == 0,
        BackstopError::AllocationsOutstanding
    );
    let ended = vault.epoch;
    vault.state = VAULT_OPEN;
    vault.epoch = vault
        .epoch
        .checked_add(1)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    emit!(EpochEnded {
        epoch: ended,
        usdc_balance: ctx.accounts.vault_usdc.amount,
        share_supply: ctx.accounts.share_mint.supply,
    });
    Ok(())
}
