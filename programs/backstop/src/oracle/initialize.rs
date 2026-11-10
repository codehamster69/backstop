use anchor_lang::prelude::*;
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
    #[account(
        init,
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
