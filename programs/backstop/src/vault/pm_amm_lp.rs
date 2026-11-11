//! Hand-built pm-AMM LP CPIs and read-only views of pm-AMM accounts. Discriminators,
//! account order and layouts come from the vendored IDL `tests/fixtures/idl/pm_amm.json`
//! and pm-AMM `state.rs` (Borsh, no padding). No pm-AMM source is copied here.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::{PM_AMM_ID, PM_LP_POSITION_DISC, PM_MARKET_DISC};
use crate::errors::BackstopError;

pub const IX_DEPOSIT_LIQUIDITY: [u8; 8] = [245, 99, 59, 25, 151, 71, 233, 249];
pub const IX_CLAIM_LP_RESIDUALS: [u8; 8] = [245, 137, 197, 230, 204, 93, 183, 28];
pub const IX_CLAIM_WINNINGS: [u8; 8] = [161, 215, 24, 59, 14, 236, 242, 221];

/// pm-AMM `Market.winning_side`: 0 unresolved, 1 YES, 2 NO.
pub const WINNING_YES: u8 = 1;
pub const WINNING_NO: u8 = 2;

/// The `Market` fields the vault needs.
pub struct PmMarketView {
    pub collateral_mint: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub vault: Pubkey,
    pub end_ts: i64,
    pub cum_yes_per_share: u128,
    pub cum_no_per_share: u128,
    pub resolved: bool,
    pub winning_side: u8,
}

fn pk(d: &[u8], at: usize) -> Pubkey {
    Pubkey::new_from_array(d[at..at + 32].try_into().unwrap())
}
fn u128_at(d: &[u8], at: usize) -> u128 {
    u128::from_le_bytes(d[at..at + 16].try_into().unwrap())
}
fn u64_at(d: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(d[at..at + 8].try_into().unwrap())
}

/// Reads a pm-AMM `Market`. Checks owner and discriminator.
pub fn read_market(info: &AccountInfo) -> Result<PmMarketView> {
    require_keys_eq!(*info.owner, PM_AMM_ID, BackstopError::InvalidPmAccount);
    let d = info.try_borrow_data()?;
    require!(
        d.len() >= 315 && d[..8] == PM_MARKET_DISC,
        BackstopError::InvalidPmAccount
    );
    // 8 disc, authority 8, market_id 40, collateral_mint 48, yes_mint 80, no_mint 112,
    // vault 144, start_ts 176, end_ts 184, l_zero 192, reserve_yes 208, reserve_no 224,
    // last_accrual_ts 240, cum_yes 248, cum_no 264, total_yes_distributed 280,
    // total_no_distributed 288, total_lp_shares 296, resolved 312, winning_side 313.
    Ok(PmMarketView {
        collateral_mint: pk(&d, 48),
        yes_mint: pk(&d, 80),
        no_mint: pk(&d, 112),
        vault: pk(&d, 144),
        end_ts: i64::from_le_bytes(d[184..192].try_into().unwrap()),
        cum_yes_per_share: u128_at(&d, 248),
        cum_no_per_share: u128_at(&d, 264),
        resolved: d[312] != 0,
        winning_side: d[313],
    })
}

/// The `LpPosition` fields needed to predict `claim_lp_residuals`.
pub struct PmLpView {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub shares: u128,
    pub yes_checkpoint: u128,
    pub no_checkpoint: u128,
    pub excess_yes: u64,
    pub excess_no: u64,
}

/// Reads a pm-AMM `LpPosition`. Checks owner and discriminator.
pub fn read_lp_position(info: &AccountInfo) -> Result<PmLpView> {
    require_keys_eq!(*info.owner, PM_AMM_ID, BackstopError::InvalidPmAccount);
    let d = info.try_borrow_data()?;
    require!(
        d.len() >= 145 && d[..8] == PM_LP_POSITION_DISC,
        BackstopError::InvalidPmAccount
    );
    // 8 disc, owner 8, market 40, shares 72, collateral_deposited 88, yes_cp 96,
    // no_cp 112, bump 128, excess_yes 129, excess_no 137.
    Ok(PmLpView {
        owner: pk(&d, 8),
        market: pk(&d, 40),
        shares: u128_at(&d, 72),
        yes_checkpoint: u128_at(&d, 96),
        no_checkpoint: u128_at(&d, 112),
        excess_yes: u64_at(&d, 129),
        excess_no: u64_at(&d, 137),
    })
}

/// `amount` of an SPL token account, read straight from its data (fresh after a CPI).
pub fn token_amount(info: &AccountInfo) -> Result<u64> {
    require_keys_eq!(
        *info.owner,
        anchor_spl::token::ID,
        BackstopError::InvalidPmAccount
    );
    let d = info.try_borrow_data()?;
    require!(d.len() >= 72, BackstopError::InvalidPmAccount);
    Ok(u64_at(&d, 64))
}

/// Derives pm-AMM `LpPosition` `["lp", market, owner]`.
pub fn lp_position_address(market: &Pubkey, owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"lp", market.as_ref(), owner.as_ref()], &PM_AMM_ID).0
}

fn call(ix: Instruction, infos: &[AccountInfo], signer: &[&[&[u8]]]) -> Result<()> {
    invoke_signed(&ix, infos, signer)?;
    Ok(())
}

pub struct DepositLiquidityAccounts<'a, 'info> {
    pub signer: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub user_collateral: &'a AccountInfo<'info>,
    pub lp_position: &'a AccountInfo<'info>,
    pub system_program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn deposit_liquidity(
    a: DepositLiquidityAccounts<'_, '_>,
    amount: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    let mut data = IX_DEPOSIT_LIQUIDITY.to_vec();
    data.extend_from_slice(&amount.to_le_bytes());
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(a.signer.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.user_collateral.key(), false),
            AccountMeta::new(a.lp_position.key(), false),
            AccountMeta::new_readonly(a.system_program.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
        ],
        data,
    };
    call(
        ix,
        &[
            a.signer.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.vault.clone(),
            a.user_collateral.clone(),
            a.lp_position.clone(),
            a.system_program.clone(),
            a.token_program.clone(),
            a.pm_amm_program.clone(),
        ],
        signer,
    )
}

pub struct ClaimAccounts<'a, 'info> {
    pub signer: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub yes_mint: &'a AccountInfo<'info>,
    pub no_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub lp_position: &'a AccountInfo<'info>,
    pub user_yes: &'a AccountInfo<'info>,
    pub user_no: &'a AccountInfo<'info>,
    pub user_collateral: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn claim_lp_residuals(a: &ClaimAccounts<'_, '_>, signer: &[&[&[u8]]]) -> Result<()> {
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new_readonly(a.signer.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.lp_position.key(), false),
            AccountMeta::new(a.user_yes.key(), false),
            AccountMeta::new(a.user_no.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
        ],
        data: IX_CLAIM_LP_RESIDUALS.to_vec(),
    };
    call(
        ix,
        &[
            a.signer.clone(),
            a.market.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.lp_position.clone(),
            a.user_yes.clone(),
            a.user_no.clone(),
            a.token_program.clone(),
            a.pm_amm_program.clone(),
        ],
        signer,
    )
}

/// pm-AMM burns the signer's whole YES and NO balances, pays 1 USDC per winning token
/// and closes token accounts left empty (rent to the signer). `amount` is ignored by
/// pm-AMM 0.2; we pass the winning balance.
pub fn claim_winnings(a: &ClaimAccounts<'_, '_>, amount: u64, signer: &[&[&[u8]]]) -> Result<()> {
    let mut data = IX_CLAIM_WINNINGS.to_vec();
    data.extend_from_slice(&amount.to_le_bytes());
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(a.signer.key(), true),
            AccountMeta::new_readonly(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.user_yes.key(), false),
            AccountMeta::new(a.user_no.key(), false),
            AccountMeta::new(a.user_collateral.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
        ],
        data,
    };
    call(
        ix,
        &[
            a.signer.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.vault.clone(),
            a.user_yes.clone(),
            a.user_no.clone(),
            a.user_collateral.clone(),
            a.token_program.clone(),
            a.pm_amm_program.clone(),
        ],
        signer,
    )
}
