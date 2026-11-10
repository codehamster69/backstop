use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::FeesSwept;
use crate::state::Config;

#[derive(Accounts)]
pub struct SweepFees<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    /// CHECK: system-owned PDA with no data; owns `authority_usdc`.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub market_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        associated_token::mint = config.collateral_mint,
        associated_token::authority = market_authority,
    )]
    pub authority_usdc: Box<Account<'info, TokenAccount>>,

    #[account(mut, address = config.fee_destination @ BackstopError::InvalidFeeDestination)]
    pub fee_destination: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<SweepFees>) -> Result<()> {
    let amount = ctx.accounts.authority_usdc.amount;
    if amount == 0 {
        return Ok(());
    }
    let bump = ctx.bumps.market_authority;
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[bump]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.authority_usdc.to_account_info(),
                to: ctx.accounts.fee_destination.to_account_info(),
                authority: ctx.accounts.market_authority.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    emit!(FeesSwept {
        amount,
        fee_destination: ctx.accounts.fee_destination.key()
    });
    Ok(())
}
