use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::AllocationAbandoned;
use crate::state::{Allocation, Config, Vault};
use crate::vault::pm_amm_lp;

/// Admin-only escape hatch for an allocation that cannot be settled (WP11).
///
/// `end_epoch` needs every allocation settled, and `settle` needs the pm-AMM market
/// resolved. A market that never resolves (a far-future `end_ts` chosen by a faulty or
/// compromised keeper, or a pm-AMM upgrade that breaks `resolve_market` or the claims)
/// would otherwise keep the vault Live, and every underwriter's USDC locked, forever.
///
/// This writes the allocation off: it is marked settled and stops counting toward
/// `active_allocations`, so the epoch can end and underwriters can withdraw the idle USDC.
/// The pm-AMM LP position stays owned by `VaultAuthority`; recovering it needs a program
/// upgrade. Anything it is still worth is not in the share price after the write-off.
#[derive(Accounts)]
pub struct AbandonAllocation<'info> {
    pub admin: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ BackstopError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,

    #[account(mut, seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        seeds = [ALLOC_SEED, pm_market.key().as_ref()],
        bump = allocation.bump,
        constraint = !allocation.settled @ BackstopError::AlreadySettled,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    /// CHECK: address checked; owner and layout read in the handler when present.
    #[account(address = allocation.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<AbandonAllocation>) -> Result<()> {
    require!(
        ctx.accounts.vault.state == VAULT_LIVE,
        BackstopError::VaultNotLive
    );
    // A resolved market can be settled normally, which returns its value to the vault.
    // If the account no longer reads as a pm-AMM market (pm-AMM upgraded or closed it),
    // settle cannot work either, so the write-off is allowed.
    if let Ok(m) = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info()) {
        require!(!m.resolved, BackstopError::MarketResolvedUseSettle);
    }

    ctx.accounts.allocation.settled = true;
    let vault = &mut ctx.accounts.vault;
    vault.active_allocations = vault
        .active_allocations
        .checked_sub(1)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    emit!(AllocationAbandoned {
        pm_market: ctx.accounts.allocation.pm_market,
        amount: ctx.accounts.allocation.amount,
        epoch: vault.epoch,
        active_allocations: vault.active_allocations,
    });
    Ok(())
}
