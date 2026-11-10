use anchor_lang::prelude::*;
use anchor_spl::token::TokenAccount;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::ConfigUpdated;
use crate::state::Config;

#[derive(Accounts)]
pub struct SetConfig<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ BackstopError::NotAdmin,
    )]
    pub config: Box<Account<'info, Config>>,

    #[account(constraint = fee_destination.mint == config.collateral_mint @ BackstopError::InvalidFeeDestination)]
    pub fee_destination: Box<Account<'info, TokenAccount>>,
}

pub fn handler(
    ctx: Context<SetConfig>,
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
    config.keeper = keeper;
    config.fee_destination = fee_destination;
    config.grace_secs = grace_secs;

    emit!(ConfigUpdated {
        keeper,
        fee_destination,
        grace_secs
    });
    Ok(())
}
