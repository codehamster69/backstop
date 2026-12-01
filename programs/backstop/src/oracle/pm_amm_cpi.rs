//! Hand-built CPIs into pm-AMM. Discriminators and account order come from the
//! vendored IDL `tests/fixtures/idl/pm_amm.json` (pm-AMM is built with Anchor 1.0.1).
//! No pm-AMM source is copied here.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::PM_AMM_ID;

pub const IX_INITIALIZE_MARKET: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
pub const IX_RESOLVE_MARKET: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

/// pm-AMM `Side` enum, Borsh encoded as one byte.
pub const SIDE_YES: u8 = 0;
pub const SIDE_NO: u8 = 1;

/// Accounts of pm-AMM `initialize_market`, in IDL order.
pub struct InitializeMarketAccounts<'a, 'info> {
    pub authority: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub yes_mint: &'a AccountInfo<'info>,
    pub no_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub yes_metadata: &'a AccountInfo<'info>,
    pub no_metadata: &'a AccountInfo<'info>,
    pub token_metadata_program: &'a AccountInfo<'info>,
    pub system_program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub rent: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn initialize_market(
    a: InitializeMarketAccounts<'_, '_>,
    market_id: u64,
    end_ts: i64,
    name: &str,
    initial_price_bps: u16,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
    data.extend_from_slice(&IX_INITIALIZE_MARKET);
    data.extend_from_slice(&market_id.to_le_bytes());
    data.extend_from_slice(&end_ts.to_le_bytes());
    data.extend_from_slice(&(name.len() as u32).to_le_bytes());
    data.extend_from_slice(name.as_bytes());
    data.extend_from_slice(&initial_price_bps.to_le_bytes());

    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(a.authority.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.yes_metadata.key(), false),
            AccountMeta::new(a.no_metadata.key(), false),
            AccountMeta::new_readonly(a.token_metadata_program.key(), false),
            AccountMeta::new_readonly(a.system_program.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
            AccountMeta::new_readonly(a.rent.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[
            a.authority.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.vault.clone(),
            a.yes_metadata.clone(),
            a.no_metadata.clone(),
            a.token_metadata_program.clone(),
            a.system_program.clone(),
            a.token_program.clone(),
            a.rent.clone(),
            a.pm_amm_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}

pub fn resolve_market<'info>(
    signer: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    pm_amm_program: &AccountInfo<'info>,
    side: u8,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = Vec::with_capacity(9);
    data.extend_from_slice(&IX_RESOLVE_MARKET);
    data.push(side);
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new_readonly(signer.key(), true),
            AccountMeta::new(market.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[signer.clone(), market.clone(), pm_amm_program.clone()],
        signer_seeds,
    )?;
    Ok(())
}

pub const IX_SWAP: [u8; 8] = [248, 198, 158, 145, 225, 117, 135, 200];
/// pm-AMM `SwapDirection::UsdcToYes`, Borsh encoded as one byte.
pub const SWAP_USDC_TO_YES: u8 = 0;

/// Accounts of pm-AMM `swap`, in IDL order. `creator_usdc` is always passed (the signer is
/// never the market creator here).
pub struct SwapAccounts<'a, 'info> {
    pub signer: &'a AccountInfo<'info>,
    pub market: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub yes_mint: &'a AccountInfo<'info>,
    pub no_mint: &'a AccountInfo<'info>,
    pub vault: &'a AccountInfo<'info>,
    pub user_collateral: &'a AccountInfo<'info>,
    pub user_yes: &'a AccountInfo<'info>,
    pub user_no: &'a AccountInfo<'info>,
    pub dao_usdc: &'a AccountInfo<'info>,
    pub creator_usdc: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub pm_amm_program: &'a AccountInfo<'info>,
}

pub fn swap(
    a: SwapAccounts<'_, '_>,
    direction: u8,
    amount_in: u64,
    min_output: u64,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = Vec::with_capacity(8 + 1 + 8 + 8);
    data.extend_from_slice(&IX_SWAP);
    data.push(direction);
    data.extend_from_slice(&amount_in.to_le_bytes());
    data.extend_from_slice(&min_output.to_le_bytes());
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(a.signer.key(), true),
            AccountMeta::new(a.market.key(), false),
            AccountMeta::new_readonly(a.collateral_mint.key(), false),
            AccountMeta::new(a.yes_mint.key(), false),
            AccountMeta::new(a.no_mint.key(), false),
            AccountMeta::new(a.vault.key(), false),
            AccountMeta::new(a.user_collateral.key(), false),
            AccountMeta::new(a.user_yes.key(), false),
            AccountMeta::new(a.user_no.key(), false),
            AccountMeta::new(a.dao_usdc.key(), false),
            AccountMeta::new(a.creator_usdc.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
        ],
        data,
    };
    invoke_signed(
        &ix,
        &[
            a.signer.clone(),
            a.market.clone(),
            a.collateral_mint.clone(),
            a.yes_mint.clone(),
            a.no_mint.clone(),
            a.vault.clone(),
            a.user_collateral.clone(),
            a.user_yes.clone(),
            a.user_no.clone(),
            a.dao_usdc.clone(),
            a.creator_usdc.clone(),
            a.token_program.clone(),
            a.pm_amm_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}
