use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::{ConfigUpdated, VaultInitialized};
use crate::state::{Config, Vault};

#[derive(Accounts)]
pub struct InitVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ BackstopError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,

    #[account(init, payer = admin, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED], bump)]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: system-owned PDA with no data; only its address is used here.
    #[account(seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = admin,
        seeds = [SHARE_MINT_SEED],
        bump,
        mint::decimals = SHARE_DECIMALS,
        mint::authority = vault_authority,
    )]
    pub share_mint: Box<Account<'info, Mint>>,

    /// The vault's USDC: ATA of (`VaultAuthority`, collateral mint). `init_if_needed` because
    /// anyone can create this ATA ahead of time, which would block a plain `init` forever.
    #[account(
        init_if_needed,
        payer = admin,
        associated_token::mint = collateral_mint,
        associated_token::authority = vault_authority,
    )]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    /// Holds the shares locked by the first deposit. No instruction moves them.
    #[account(
        init,
        payer = admin,
        associated_token::mint = share_mint,
        associated_token::authority = vault_authority,
    )]
    pub locked_shares: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(ctx: Context<InitVault>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    vault.state = VAULT_OPEN;
    vault.epoch = 0;
    vault.active_allocations = 0;
    vault.share_mint = ctx.accounts.share_mint.key();
    vault.usdc_account = ctx.accounts.vault_usdc.key();
    vault.bump = ctx.bumps.vault;

    // SPEC 4.2: swept creator fees go to the vault and raise the share price.
    let config = &mut ctx.accounts.config;
    config.fee_destination = vault.usdc_account;

    emit!(VaultInitialized {
        vault: vault.key(),
        share_mint: vault.share_mint,
        usdc_account: vault.usdc_account,
    });
    emit!(ConfigUpdated {
        keeper: config.keeper,
        fee_destination: config.fee_destination,
        grace_secs: config.grace_secs,
    });
    Ok(())
}
