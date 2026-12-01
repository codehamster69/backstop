use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::PaidOut;
use crate::state::{Config, PayoutLedger, RiskState, TouchMarket, Vault};
use crate::vault::pm_amm_lp;

/// Permissionless payout at the touch (UP01).
///
/// Once a touch is latched, a YES token of that market is certain to pay 1 USDC at expiry:
/// Backstop is the only resolver and `touched` is never unset. So the vault buys touched YES
/// at 1 USDC (minus `payout_fee_bps`) out of its liquid USDC, holds them in the ATA of
/// `PayoutAuthority`, and claims them from pm-AMM after resolution with `collect_payout`.
///
/// Authorization is either the holder's signature or a token delegation of the YES account
/// to `PayoutAuthority`, so the keeper can pay a delegated holder with no click. The USDC
/// always goes to the USDC ATA of the YES account's owner, never to the caller.
#[derive(Accounts)]
pub struct Payout<'info> {
    /// Pays for any account created here. May be the holder or anyone else (the keeper).
    #[account(mut)]
    pub caller: Signer<'info>,

    /// CHECK: the owner of `holder_yes` (address checked). Must sign unless `holder_yes` is
    /// delegated to `PayoutAuthority`.
    #[account(address = holder_yes.owner @ BackstopError::InvalidHolder)]
    pub holder: UncheckedAccount<'info>,

    #[account(mut, token::mint = yes_mint)]
    pub holder_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = collateral_mint,
        associated_token::authority = holder,
    )]
    pub holder_usdc: Box<Account<'info, TokenAccount>>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    #[account(seeds = [VAULT_SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,

    #[account(mut, seeds = [RISK_SEED], bump = risk.bump)]
    pub risk: Box<Account<'info, RiskState>>,

    /// CHECK: system-owned PDA with no data; owns `vault_usdc`.
    #[account(seeds = [VAULT_AUTHORITY_SEED], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut, address = vault.usdc_account)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,

    #[account(seeds = [TOUCH_SEED, pm_market.key().as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: address checked; owner, layout and mints read in the handler.
    #[account(address = touch_market.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    /// Checked against the pm-AMM market in the handler.
    pub yes_mint: Box<Account<'info, Mint>>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// CHECK: system-owned PDA with no data. Delegate on holders' YES accounts and owner of
    /// the YES the vault buys.
    #[account(seeds = [PAYOUT_AUTHORITY_SEED], bump)]
    pub payout_authority: UncheckedAccount<'info>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = yes_mint,
        associated_token::authority = payout_authority,
    )]
    pub payout_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = caller,
        space = 8 + PayoutLedger::INIT_SPACE,
        seeds = [PAYOUT_SEED, pm_market.key().as_ref()],
        bump,
    )]
    pub payout_ledger: Box<Account<'info, PayoutLedger>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(mut ctx: Context<Payout>, amount: u64) -> Result<()> {
    // The PDAs hold no YES of their own to sell; refusing them also rules out aliasing
    // `holder_yes` with `payout_yes` or `holder_usdc` with `vault_usdc`.
    let holder = ctx.accounts.holder.key();
    let payout_authority = ctx.accounts.payout_authority.key();
    require!(
        holder != payout_authority && holder != ctx.accounts.vault_authority.key(),
        BackstopError::InvalidHolder
    );

    let delegated = !ctx.accounts.holder.is_signer;
    if delegated {
        let y = &ctx.accounts.holder_yes;
        require!(
            y.delegate == COption::Some(payout_authority) && y.delegated_amount >= amount,
            BackstopError::PayoutNotAuthorized
        );
    }

    let pa_bump = ctx.bumps.payout_authority;
    let pa_seeds: &[&[u8]] = &[PAYOUT_AUTHORITY_SEED, &[pa_bump]];
    let a = &mut ctx.accounts;
    let (yes_authority, yes_seeds): (AccountInfo, Option<&[&[u8]]>) = if delegated {
        (a.payout_authority.to_account_info(), Some(pa_seeds))
    } else {
        (a.holder.to_account_info(), None)
    };
    let r = execute_payout(
        PayoutCore {
            touch_market: &a.touch_market,
            pm_market: &a.pm_market.to_account_info(),
            yes_mint: &a.yes_mint,
            collateral_mint: &a.collateral_mint,
            holder_yes: &a.holder_yes.to_account_info(),
            yes_authority,
            yes_seeds,
            holder_usdc: &a.holder_usdc.to_account_info(),
            vault_usdc: &a.vault_usdc,
            vault_authority: &a.vault_authority.to_account_info(),
            vault_authority_bump: ctx.bumps.vault_authority,
            payout_yes: &a.payout_yes.to_account_info(),
            token_program: &a.token_program.to_account_info(),
            ledger: &mut a.payout_ledger,
            ledger_bump: ctx.bumps.payout_ledger,
            risk: &mut a.risk,
        },
        amount,
    )?;

    emit!(PaidOut {
        pm_market: a.pm_market.key(),
        holder,
        caller: a.caller.key(),
        amount,
        fee: r.fee,
        usdc_paid: r.usdc_paid,
        delegated,
        payouts_outstanding: a.risk.payouts_outstanding,
    });
    Ok(())
}

/// Accounts and signers shared by `payout` and `payout_plan`.
pub struct PayoutCore<'a, 'info> {
    pub touch_market: &'a TouchMarket,
    pub pm_market: &'a AccountInfo<'info>,
    pub yes_mint: &'a Account<'info, Mint>,
    pub collateral_mint: &'a Account<'info, Mint>,
    pub holder_yes: &'a AccountInfo<'info>,
    /// Signs the YES transfer out of `holder_yes`: the holder, `PayoutAuthority` or a plan.
    pub yes_authority: AccountInfo<'info>,
    /// PDA seeds of `yes_authority`, or `None` when it signed the transaction.
    pub yes_seeds: Option<&'a [&'a [u8]]>,
    pub holder_usdc: &'a AccountInfo<'info>,
    pub vault_usdc: &'a Account<'info, TokenAccount>,
    pub vault_authority: &'a AccountInfo<'info>,
    pub vault_authority_bump: u8,
    pub payout_yes: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub ledger: &'a mut Account<'info, PayoutLedger>,
    pub ledger_bump: u8,
    pub risk: &'a mut Account<'info, RiskState>,
}

pub struct PayoutResult {
    pub fee: u64,
    pub usdc_paid: u64,
}

/// The vault buys `amount` touched YES from `holder_yes` at 1 USDC minus the payout fee.
pub fn execute_payout(c: PayoutCore<'_, '_>, amount: u64) -> Result<PayoutResult> {
    require!(amount > 0, BackstopError::ZeroAmount);
    let tm = c.touch_market;
    require!(tm.touched, BackstopError::NotTouched);
    require!(!tm.resolved, BackstopError::AlreadyResolved);

    let m = pm_amm_lp::read_market(c.pm_market)?;
    require!(!m.resolved, BackstopError::AlreadyResolved);
    require_keys_eq!(m.yes_mint, c.yes_mint.key(), BackstopError::InvalidPmAccount);
    require_keys_eq!(
        m.collateral_mint,
        c.collateral_mint.key(),
        BackstopError::InvalidPmAccount
    );

    let fee_bps = u64::from(c.risk.payout_fee_bps);
    let fee = u64::try_from(u128::from(amount) * u128::from(fee_bps) / u128::from(BPS))
        .map_err(|_| error!(BackstopError::MathOverflow))?;
    let usdc_paid = amount - fee; // fee <= amount because fee_bps <= BPS
    require!(c.vault_usdc.amount >= usdc_paid, BackstopError::ReserveEmpty);

    let tp = c.token_program.key();

    // 1. YES: holder -> PayoutAuthority's ATA.
    let yes_transfer = Transfer {
        from: c.holder_yes.clone(),
        to: c.payout_yes.clone(),
        authority: c.yes_authority,
    };
    match c.yes_seeds {
        Some(seeds) => token::transfer(CpiContext::new_with_signer(tp, yes_transfer, &[seeds]), amount)?,
        None => token::transfer(CpiContext::new(tp, yes_transfer), amount)?,
    }

    // 2. USDC: vault -> holder's ATA.
    let va_seeds: &[&[u8]] = &[VAULT_AUTHORITY_SEED, &[c.vault_authority_bump]];
    token::transfer(
        CpiContext::new_with_signer(
            tp,
            Transfer {
                from: c.vault_usdc.to_account_info(),
                to: c.holder_usdc.clone(),
                authority: c.vault_authority.clone(),
            },
            &[va_seeds],
        ),
        usdc_paid,
    )?;

    // 3. Books. Share value is unchanged: liquid USDC falls by `usdc_paid`, outstanding
    // payouts (valued at 1 USDC per YES) rise by `amount`, and the fee stays in the vault.
    let ledger = c.ledger;
    require!(!ledger.collected, BackstopError::AlreadyCollected);
    if ledger.pm_market == Pubkey::default() {
        ledger.pm_market = c.pm_market.key();
        ledger.bump = c.ledger_bump;
    }
    let add = |a: u64, b: u64| {
        a.checked_add(b)
            .ok_or_else(|| error!(BackstopError::MathOverflow))
    };
    ledger.yes_bought = add(ledger.yes_bought, amount)?;
    ledger.usdc_paid = add(ledger.usdc_paid, usdc_paid)?;
    ledger.fees = add(ledger.fees, fee)?;

    let risk = c.risk;
    risk.payouts_outstanding = add(risk.payouts_outstanding, amount)?;
    risk.total_payouts = add(risk.total_payouts, amount)?;
    risk.total_payout_fees = add(risk.total_payout_fees, fee)?;
    Ok(PayoutResult { fee, usdc_paid })
}
