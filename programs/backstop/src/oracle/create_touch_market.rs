use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};
use anchor_spl::token::{Mint, Token};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::TouchMarketCreated;
use crate::oracle::pm_amm_cpi;
use crate::oracle::pyth::{check_barrier, load_price_update, VerificationLevel};
use crate::state::{Config, TouchMarket};

#[derive(Accounts)]
pub struct CreateTouchMarket<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = keeper @ BackstopError::NotKeeper,
    )]
    pub config: Box<Account<'info, Config>>,

    /// System-owned PDA with no data. Pays for and signs the pm-AMM CPI.
    #[account(mut, seeds = [AUTHORITY_SEED], bump)]
    pub market_authority: SystemAccount<'info>,

    #[account(
        init,
        payer = keeper,
        space = 8 + TouchMarket::INIT_SPACE,
        seeds = [TOUCH_SEED, pm_market.key().as_ref()],
        bump,
    )]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: pm-AMM `Market` PDA `["market", market_id]`, created and checked by pm-AMM.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    /// CHECK: created and checked by pm-AMM.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: created and checked by pm-AMM.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM collateral vault, created and checked by pm-AMM.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex through pm-AMM.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex through pm-AMM.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,

    /// CHECK: address checked.
    #[account(address = TOKEN_METADATA_ID)]
    pub token_metadata_program: UncheckedAccount<'info>,
    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,

    /// CHECK: a Pyth `PriceUpdateV2`; owner, discriminator, verification, feed and age are
    /// checked in the handler (UP01 creation guards). Last so older clients can append it.
    pub price_update: UncheckedAccount<'info>,
}

/// Lamports `MarketAuthority` must hold before pm-AMM `initialize_market`.
pub fn market_creation_budget(rent: &Rent) -> Result<u64> {
    let parts = [
        rent.minimum_balance(PM_MARKET_LEN),
        rent.minimum_balance(SPL_MINT_LEN),
        rent.minimum_balance(SPL_MINT_LEN),
        rent.minimum_balance(SPL_TOKEN_ACCOUNT_LEN),
        rent.minimum_balance(METADATA_MAX_LEN),
        rent.minimum_balance(METADATA_MAX_LEN),
        METAPLEX_FEE_ALLOWANCE,
        METAPLEX_FEE_ALLOWANCE,
        // MarketAuthority itself stays rent exempt (zero data still needs a minimum balance).
        rent.minimum_balance(0),
    ];
    parts
        .iter()
        .try_fold(0u64, |acc, x| acc.checked_add(*x))
        .ok_or_else(|| error!(BackstopError::MathOverflow))
}

pub fn handler(
    ctx: Context<CreateTouchMarket>,
    market_id: u64,
    feed_id: [u8; 32],
    direction: u8,
    barrier_e8: i64,
    end_ts: i64,
    initial_price_bps: u16,
    name: String,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(
        direction == DIRECTION_DOWN || direction == DIRECTION_UP,
        BackstopError::InvalidDirection
    );
    require!(barrier_e8 > 0, BackstopError::InvalidBarrier);
    require!(end_ts > now, BackstopError::InvalidEndTs);
    require!(
        market_id >= ctx.accounts.config.next_market_nonce,
        BackstopError::MarketIdTooLow
    );
    // pm-AMM itself enforces end_ts > now + 300, the 1..=64 byte name and the bps range.
    let latest_end = now
        .checked_add(MAX_MARKET_DURATION_SECS)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    require!(end_ts <= latest_end, BackstopError::EndTsTooFar);

    // A market whose barrier is already crossed would be touched at once: YES is certain and
    // the opening price is wrong. Same price checks as `record_touch`, plus freshness.
    let update = load_price_update(&ctx.accounts.price_update.to_account_info())?;
    require!(
        update.verification_level == VerificationLevel::Full,
        BackstopError::PriceNotFullyVerified
    );
    let msg = update.price_message;
    require!(msg.feed_id == feed_id, BackstopError::FeedMismatch);
    let age = now
        .checked_sub(msg.publish_time)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    require!(age <= CREATE_PRICE_MAX_AGE_SECS, BackstopError::StalePrice);
    let check = check_barrier(msg.price, msg.exponent, barrier_e8, direction)?;
    require!(!check.touched, BackstopError::BarrierAlreadyCrossed);
    // UP02: the barrier must also sit outside the confidence band (price -/+ conf), so a wide
    // band in a fast move cannot hide a price that is already through the barrier.
    let conf = i64::try_from(msg.conf).map_err(|_| error!(BackstopError::BarrierWithinConfidence))?;
    let edge = if direction == DIRECTION_DOWN {
        msg.price.checked_sub(conf)
    } else {
        msg.price.checked_add(conf)
    }
    .ok_or_else(|| error!(BackstopError::BarrierWithinConfidence))?;
    require!(edge > 0, BackstopError::BarrierWithinConfidence);
    let edge_check = check_barrier(edge, msg.exponent, barrier_e8, direction)?;
    require!(!edge_check.touched, BackstopError::BarrierWithinConfidence);

    let rent = &ctx.accounts.rent;
    let authority_ai = ctx.accounts.market_authority.to_account_info();
    let authority_bump = ctx.bumps.market_authority;
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[authority_bump]];
    let signer: &[&[&[u8]]] = &[seeds];

    // 1. Fund MarketAuthority from the keeper.
    let budget = market_creation_budget(rent)?;
    let top_up = budget.saturating_sub(authority_ai.lamports());
    if top_up > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.keeper.to_account_info(),
                    to: authority_ai.clone(),
                },
            ),
            top_up,
        )?;
    }

    // 2. pm-AMM initialize_market signed by MarketAuthority.
    pm_amm_cpi::initialize_market(
        pm_amm_cpi::InitializeMarketAccounts {
            authority: &authority_ai,
            market: &ctx.accounts.pm_market.to_account_info(),
            collateral_mint: &ctx.accounts.collateral_mint.to_account_info(),
            yes_mint: &ctx.accounts.yes_mint.to_account_info(),
            no_mint: &ctx.accounts.no_mint.to_account_info(),
            vault: &ctx.accounts.pm_vault.to_account_info(),
            yes_metadata: &ctx.accounts.yes_metadata.to_account_info(),
            no_metadata: &ctx.accounts.no_metadata.to_account_info(),
            token_metadata_program: &ctx.accounts.token_metadata_program.to_account_info(),
            system_program: &ctx.accounts.system_program.to_account_info(),
            token_program: &ctx.accounts.token_program.to_account_info(),
            rent: &ctx.accounts.rent.to_account_info(),
            pm_amm_program: &ctx.accounts.pm_amm_program.to_account_info(),
        },
        market_id,
        end_ts,
        &name,
        initial_price_bps,
        signer,
    )?;

    // 3. Refund whatever the CPI did not spend, keeping MarketAuthority rent exempt.
    let keep = rent.minimum_balance(0);
    let refund = authority_ai.lamports().saturating_sub(keep);
    if refund > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: authority_ai.clone(),
                    to: ctx.accounts.keeper.to_account_info(),
                },
                signer,
            ),
            refund,
        )?;
    }

    // 4. TouchMarket.
    let pm_market = ctx.accounts.pm_market.key();
    let tm = &mut ctx.accounts.touch_market;
    tm.pm_market = pm_market;
    tm.feed_id = feed_id;
    tm.direction = direction;
    tm.barrier_e8 = barrier_e8;
    tm.start_ts = now;
    tm.end_ts = end_ts;
    tm.touched = false;
    tm.touched_price_e8 = 0;
    tm.touched_publish_time = 0;
    tm.resolved = false;
    tm.bump = ctx.bumps.touch_market;

    ctx.accounts.config.next_market_nonce = market_id
        .checked_add(1)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    emit!(TouchMarketCreated {
        touch_market: tm.key(),
        pm_market,
        market_id,
        feed_id,
        direction,
        barrier_e8,
        start_ts: now,
        end_ts,
        initial_price_bps,
    });
    Ok(())
}
