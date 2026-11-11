use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::VaultWithdrawn;
use crate::state::{RiskState, Vault};
use crate::vault::math;

#[derive(Accounts)]
pub struct VaultWithdraw<'info> {
    pub user: Signer<'info>,

    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: system-owned PDA with no data; owns `vault_usdc`.
    #[account(seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(mut, address = vault.share_mint)]
    pub share_mint: Box<Account<'info, Mint>>,

    #[account(mut, token::mint = share_mint, token::authority = user)]
    pub user_shares: Box<Account<'info, TokenAccount>>,

    /// Receives the USDC. Any token account of the collateral mint.
    #[account(mut, token::mint = vault_usdc.mint)]
    pub user_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,

    /// Risk limits and outstanding payouts (UP01). Last so older clients can append it.
    #[account(seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,
}

pub fn handler(ctx: Context<VaultWithdraw>, shares: u64) -> Result<()> {
    require!(
        ctx.accounts.vault.state == VAULT_OPEN,
        BackstopError::VaultNotOpen
    );
    // Priced on vault value (liquid USDC plus outstanding payouts), paid from liquid USDC.
    let liquid = ctx.accounts.vault_usdc.amount;
    let value = math::vault_value(liquid, ctx.accounts.risk.payouts_outstanding)?;
    let amount = math::usdc_for_shares(shares, ctx.accounts.share_mint.supply, value)?;
    require!(amount <= liquid, BackstopError::InsufficientLiquidity);

    let tp = ctx.accounts.token_program.key();
    token::burn(
        CpiContext::new(
            tp,
            Burn {
                mint: ctx.accounts.share_mint.to_account_info(),
                from: ctx.accounts.user_shares.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;

    let bump = ctx.bumps.vault_authority;
    let seeds: &[&[u8]] = &[VAULT_AUTHORITY_SEED, &[bump]];
    token::transfer(
        CpiContext::new_with_signer(
            tp,
            Transfer {
                from: ctx.accounts.vault_usdc.to_account_info(),
                to: ctx.accounts.user_usdc.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;

    emit!(VaultWithdrawn {
        user: ctx.accounts.user.key(),
        shares,
        amount,
        epoch: ctx.accounts.vault.epoch,
    });
    Ok(())
}
