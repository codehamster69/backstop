use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::{FeeSweepDeferred, FeesSwept};
use crate::state::{Config, Vault};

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

    /// CHECK: the `Vault` PDA, which may not exist (markets funded from the keeper wallet).
    /// Read in the handler. Last in the list so clients that predate it can append it.
    #[account(seeds = [VAULT_SEED], bump)]
    pub vault: UncheckedAccount<'info>,
}

/// The vault's state when `config.fee_destination` is the vault USDC, else `None`.
fn vault_receiving_fees(
    vault: &UncheckedAccount,
    fee_destination: &Pubkey,
) -> Result<Option<Vault>> {
    if *vault.owner != crate::ID || vault.data_is_empty() {
        return Ok(None);
    }
    let data = vault.try_borrow_data()?;
    let v = Vault::try_deserialize(&mut &data[..])?;
    Ok((v.usdc_account == *fee_destination).then_some(v))
}

pub fn handler(ctx: Context<SweepFees>) -> Result<()> {
    let amount = ctx.accounts.authority_usdc.amount;
    if amount == 0 {
        return Ok(());
    }
    // A sweep raises the vault share price in one step. While the vault is Open anyone could
    // deposit, sweep and withdraw in one transaction and take a pro-rata cut of fees earned
    // before they joined. So fees bound for the vault only move while it is Live, when
    // deposits and withdrawals are closed.
    if let Some(v) = vault_receiving_fees(&ctx.accounts.vault, &ctx.accounts.fee_destination.key())?
    {
        if v.state != VAULT_LIVE {
            emit!(FeeSweepDeferred {
                amount,
                epoch: v.epoch
            });
            return Ok(());
        }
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
