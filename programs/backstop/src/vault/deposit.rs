use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::VaultDeposited;
use crate::state::{RiskState, Vault};
use crate::vault::math;

#[derive(Accounts)]
pub struct VaultDeposit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: system-owned PDA with no data; share mint authority.
    #[account(seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(mut, address = vault.share_mint)]
    pub share_mint: Box<Account<'info, Mint>>,

    #[account(mut, token::mint = vault_usdc.mint, token::authority = user)]
    pub user_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = share_mint,
        associated_token::authority = user,
    )]
    pub user_shares: Box<Account<'info, TokenAccount>>,

    #[account(mut, associated_token::mint = share_mint, associated_token::authority = vault_authority)]
    pub locked_shares: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,

    /// Risk limits and outstanding payouts (UP01). Last so older clients can append it.
    #[account(seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,
}

pub fn handler(ctx: Context<VaultDeposit>, amount: u64) -> Result<()> {
    require!(
        ctx.accounts.vault.state == VAULT_OPEN,
        BackstopError::VaultNotOpen
    );
    // Vault value counts payout YES at 1 USDC until collected (SPEC 4.2).
    let risk = &ctx.accounts.risk;
    let value = math::vault_value(ctx.accounts.vault_usdc.amount, risk.payouts_outstanding)?;
    if risk.deposit_cap > 0 {
        let after = value
            .checked_add(amount)
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        require!(after <= risk.deposit_cap, BackstopError::DepositCapExceeded);
    }
    let (shares, locked) = math::shares_for_deposit(amount, ctx.accounts.share_mint.supply, value)?;

    let tp = ctx.accounts.token_program.key();
    token::transfer(
        CpiContext::new(
            tp,
            Transfer {
                from: ctx.accounts.user_usdc.to_account_info(),
                to: ctx.accounts.vault_usdc.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        amount,
    )?;

    let bump = ctx.bumps.vault_authority;
    let seeds: &[&[u8]] = &[VAULT_AUTHORITY_SEED, &[bump]];
    let signer: &[&[&[u8]]] = &[seeds];
    let a = &ctx.accounts;
    let targets = [
        (a.locked_shares.to_account_info(), locked),
        (a.user_shares.to_account_info(), shares),
    ];
    for (to, n) in targets {
        if n == 0 {
            continue;
        }
        token::mint_to(
            CpiContext::new_with_signer(
                tp,
                MintTo {
                    mint: a.share_mint.to_account_info(),
                    to,
                    authority: a.vault_authority.to_account_info(),
                },
                signer,
            ),
            n,
        )?;
    }

    emit!(VaultDeposited {
        user: ctx.accounts.user.key(),
        amount,
        shares,
        locked_shares: locked,
        epoch: ctx.accounts.vault.epoch,
    });
    Ok(())
}
