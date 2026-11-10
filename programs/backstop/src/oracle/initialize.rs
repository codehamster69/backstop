use anchor_lang::prelude::*;
use anchor_lang::solana_program::bpf_loader_upgradeable;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::ConfigInitialized;
use crate::state::Config;

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Box<Account<'info, Config>>,

    /// CHECK: system-owned PDA with no data; only its address is used here.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub market_authority: UncheckedAccount<'info>,

    #[account(constraint = collateral_mint.decimals == USDC_DECIMALS @ BackstopError::InvalidCollateralMint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// The `MarketAuthority` USDC ATA. pm-AMM pays the creator half of the swap fee here.
    /// `init_if_needed`: anyone can create an ATA for any owner, so a plain `init` could be
    /// blocked forever by creating this account first. The ATA program fixes owner and mint.
    #[account(
        init_if_needed,
        payer = admin,
        associated_token::mint = collateral_mint,
        associated_token::authority = market_authority,
    )]
    pub authority_usdc: Box<Account<'info, TokenAccount>>,

    #[account(constraint = fee_destination.mint == collateral_mint.key() @ BackstopError::InvalidFeeDestination)]
    pub fee_destination: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,

    /// This program's `ProgramData`. Only the upgrade authority may initialize, so a
    /// front-runner cannot claim `admin` between deploy and `initialize`. Last in the list so
    /// clients that predate it can append it.
    #[account(
        seeds = [crate::ID.as_ref()],
        bump,
        seeds::program = bpf_loader_upgradeable::ID,
        constraint = program_data.upgrade_authority_address == Some(admin.key()) @ BackstopError::NotUpgradeAuthority,
    )]
    pub program_data: Box<Account<'info, ProgramData>>,
}

pub fn handler(
    ctx: Context<Initialize>,
    keeper: Pubkey,
    fee_destination: Pubkey,
    grace_secs: i64,
) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.fee_destination.key(),
        fee_destination,
        BackstopError::InvalidFeeDestination
    );
    require!(
        (0..=MAX_GRACE_SECS).contains(&grace_secs),
        BackstopError::InvalidGrace
    );

    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.keeper = keeper;
    config.collateral_mint = ctx.accounts.collateral_mint.key();
    config.fee_destination = fee_destination;
    config.grace_secs = grace_secs;
    config.next_market_nonce = 0;
    config.bump = ctx.bumps.config;

    emit!(ConfigInitialized {
        admin: config.admin,
        keeper,
        collateral_mint: config.collateral_mint,
        fee_destination,
        grace_secs,
    });
    Ok(())
}
