use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::CoverRenewed;
use crate::oracle::pm_amm_cpi;
use crate::oracle::pyth::{check_barrier, load_price_update, VerificationLevel};
use crate::plan::with_plan_signer;
use crate::state::{Config, CoverPlan, TouchMarket};
use crate::vault::pm_amm_lp;

/// Permissionless daily renewal of a plan (SPEC 4.2b). Every limit comes from the plan the
/// owner signed, so the caller only chooses which valid market and when.
#[derive(Accounts)]
pub struct RenewCover<'info> {
    /// Pays the plan's YES (and transient NO) ATA rent. Anyone; the keeper in practice.
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [PLAN_SEED, plan.owner.as_ref(), plan.feed_id.as_ref(), &[plan.direction]],
        bump = plan.bump,
    )]
    pub plan: Box<Account<'info, CoverPlan>>,

    /// The owner's USDC account delegated to `PlanAuthority`.
    #[account(
        mut,
        token::mint = collateral_mint,
        constraint = owner_usdc.owner == plan.owner @ BackstopError::NotPlanOwner,
    )]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,

    /// CHECK: system-owned PDA with no data; delegate on owners' USDC accounts.
    #[account(seeds = [PLAN_AUTHORITY_SEED], bump)]
    pub plan_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        associated_token::mint = collateral_mint,
        associated_token::authority = plan,
    )]
    pub plan_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = yes_mint,
        associated_token::authority = plan,
    )]
    pub plan_yes: Box<Account<'info, TokenAccount>>,

    /// pm-AMM's swap takes a NO account; created here and closed again when empty.
    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = no_mint,
        associated_token::authority = plan,
    )]
    pub plan_no: Box<Account<'info, TokenAccount>>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,

    #[account(seeds = [TOUCH_SEED, pm_market.key().as_ref()], bump = touch_market.bump)]
    pub touch_market: Box<Account<'info, TouchMarket>>,

    /// CHECK: address checked; owner, layout and mints read in the handler.
    #[account(mut, address = touch_market.pm_market @ BackstopError::WrongPmMarket)]
    pub pm_market: UncheckedAccount<'info>,

    #[account(address = config.collateral_mint)]
    pub collateral_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,
    /// CHECK: checked against the pm-AMM market in the handler.
    #[account(mut)]
    pub pm_vault: UncheckedAccount<'info>,

    /// pm-AMM protocol DAO's USDC account (half the swap fee).
    #[account(
        mut,
        token::mint = collateral_mint,
        constraint = dao_usdc.owner == PM_PROTOCOL_DAO @ BackstopError::InvalidPmAccount,
    )]
    pub dao_usdc: Box<Account<'info, TokenAccount>>,

    /// CHECK: system-owned PDA; the creator of every Backstop market.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub market_authority: UncheckedAccount<'info>,

    /// The market creator's USDC ATA (the other half of the swap fee, swept to the vault).
    #[account(
        mut,
        associated_token::mint = collateral_mint,
        associated_token::authority = market_authority,
    )]
    pub creator_usdc: Box<Account<'info, TokenAccount>>,

    /// CHECK: a Pyth `PriceUpdateV2`; owner, discriminator, verification, feed and age are
    /// checked in the handler.
    pub price_update: UncheckedAccount<'info>,

    /// CHECK: address checked.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

/// `x * bps / 10_000`, saturating at `u64::MAX` (the u128 product cannot overflow).
fn bps_of(x: u64, bps: u64) -> u64 {
    u64::try_from(u128::from(x) * u128::from(bps) / u128::from(BPS)).unwrap_or(u64::MAX)
}

pub fn handler(ctx: Context<RenewCover>, amount_in: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let plan = &ctx.accounts.plan;
    let tm = &ctx.accounts.touch_market;

    // 1. Plan and market.
    require!(plan.active, BackstopError::PlanInactive);
    require!(
        tm.feed_id == plan.feed_id && tm.direction == plan.direction,
        BackstopError::PlanMarketMismatch
    );
    require!(!tm.touched && !tm.resolved, BackstopError::MarketNotOpen);
    require!(
        tm.end_ts.rem_euclid(DAY_SECS) == DAILY_GRID_OFFSET_SECS,
        BackstopError::NotDailyMarket
    );
    let horizon = now
        .checked_add(DAY_SECS)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    require!(
        tm.end_ts > now && tm.end_ts <= horizon,
        BackstopError::NotNextExpiry
    );
    require!(tm.end_ts > plan.last_end_ts, BackstopError::AlreadyRenewed);
    require!(tm.end_ts <= plan.end_ts, BackstopError::PlanEnded);

    let m = pm_amm_lp::read_market(&ctx.accounts.pm_market.to_account_info())?;
    require!(!m.resolved, BackstopError::MarketNotOpen);
    require!(
        m.yes_mint == ctx.accounts.yes_mint.key()
            && m.no_mint == ctx.accounts.no_mint.key()
            && m.vault == ctx.accounts.pm_vault.key()
            && m.collateral_mint == ctx.accounts.collateral_mint.key(),
        BackstopError::InvalidPmAccount
    );

    // 2. Spot from Pyth: fresh, full, same feed, barrier not crossed and inside the band.
    let update = load_price_update(&ctx.accounts.price_update.to_account_info())?;
    require!(
        update.verification_level == VerificationLevel::Full,
        BackstopError::PriceNotFullyVerified
    );
    let msg = update.price_message;
    require!(msg.feed_id == plan.feed_id, BackstopError::FeedMismatch);
    let age = now
        .checked_sub(msg.publish_time)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    require!(age <= RENEW_PRICE_MAX_AGE_SECS, BackstopError::StalePrice);
    let check = check_barrier(msg.price, msg.exponent, tm.barrier_e8, tm.direction)?;
    require!(!check.touched, BackstopError::BarrierAlreadyCrossed);
    let price = i128::from(check.price_e8);
    let barrier = i128::from(tm.barrier_e8);
    let gap = if tm.direction == DIRECTION_DOWN {
        price - barrier
    } else {
        barrier - price
    };
    // gap > 0 (not crossed) and price > 0, so distance >= 0.
    let distance = gap * i128::from(BPS) / price;
    let off = (distance - i128::from(plan.distance_bps)).abs();
    require!(
        off <= i128::from(plan.distance_tol_bps),
        BackstopError::BarrierOutOfRange
    );

    // 3. Budget and funding.
    require!(amount_in > 0, BackstopError::ZeroAmount);
    require!(
        amount_in <= plan.max_premium_usdc,
        BackstopError::PremiumCapExceeded
    );
    let pa = ctx.accounts.plan_authority.key();
    let src = &ctx.accounts.owner_usdc;
    require!(
        src.delegate == COption::Some(pa) && src.delegated_amount >= amount_in,
        BackstopError::PlanNotFunded
    );
    require!(src.amount >= amount_in, BackstopError::PlanInsufficientFunds);

    // 4. Owner USDC -> plan USDC, signed by PlanAuthority.
    let tp = ctx.accounts.token_program.key();
    let pa_seeds: &[&[u8]] = &[PLAN_AUTHORITY_SEED, &[ctx.bumps.plan_authority]];
    token::transfer(
        CpiContext::new_with_signer(
            tp,
            Transfer {
                from: ctx.accounts.owner_usdc.to_account_info(),
                to: ctx.accounts.plan_usdc.to_account_info(),
                authority: ctx.accounts.plan_authority.to_account_info(),
            },
            &[pa_seeds],
        ),
        amount_in,
    )?;

    // 5. pm-AMM swap UsdcToYes signed by the plan, with the price cap as min_output.
    let max_price = u128::from(plan.max_price_bps);
    let min_output = u64::try_from((u128::from(amount_in) * u128::from(BPS)).div_ceil(max_price))
        .map_err(|_| error!(BackstopError::MathOverflow))?;
    let yes_before = ctx.accounts.plan_yes.amount;
    let a = &ctx.accounts;
    let plan_ai = a.plan.to_account_info();
    with_plan_signer(&a.plan, |seeds| {
        pm_amm_cpi::swap(
            pm_amm_cpi::SwapAccounts {
                signer: &plan_ai,
                market: &a.pm_market.to_account_info(),
                collateral_mint: &a.collateral_mint.to_account_info(),
                yes_mint: &a.yes_mint.to_account_info(),
                no_mint: &a.no_mint.to_account_info(),
                vault: &a.pm_vault.to_account_info(),
                user_collateral: &a.plan_usdc.to_account_info(),
                user_yes: &a.plan_yes.to_account_info(),
                user_no: &a.plan_no.to_account_info(),
                dao_usdc: &a.dao_usdc.to_account_info(),
                creator_usdc: &a.creator_usdc.to_account_info(),
                token_program: &a.token_program.to_account_info(),
                pm_amm_program: &a.pm_amm_program.to_account_info(),
            },
            pm_amm_cpi::SWAP_USDC_TO_YES,
            amount_in,
            min_output,
            &[seeds],
        )
    })?;
    ctx.accounts.plan_yes.reload()?;
    ctx.accounts.plan_no.reload()?;
    let received = ctx
        .accounts
        .plan_yes
        .amount
        .checked_sub(yes_before)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    // 6. Price cap and cover size.
    let plan = &ctx.accounts.plan;
    require!(
        u128::from(received) * max_price >= u128::from(amount_in) * u128::from(BPS),
        BackstopError::PriceCapExceeded
    );
    require!(
        received <= bps_of(plan.cover_usdc, BPS + PLAN_COVER_SLACK_BPS),
        BackstopError::CoverTooLarge
    );
    require!(
        received >= bps_of(plan.cover_usdc, BPS - PLAN_COVER_SLACK_BPS)
            || amount_in == plan.max_premium_usdc,
        BackstopError::CoverTooSmall
    );

    // 7. Return the NO ATA's rent to the caller when it is empty (it always is after a
    // UsdcToYes swap, unless someone sent NO to it; then it simply stays).
    if ctx.accounts.plan_no.amount == 0 {
        let a = &ctx.accounts;
        let plan_ai = a.plan.to_account_info();
        with_plan_signer(&a.plan, |seeds| {
            token::close_account(CpiContext::new_with_signer(
                tp,
                CloseAccount {
                    account: a.plan_no.to_account_info(),
                    destination: a.caller.to_account_info(),
                    authority: plan_ai.clone(),
                },
                &[seeds],
            ))
        })?;
    }

    // 8. Books.
    let pm_market = ctx.accounts.pm_market.key();
    let plan_key = ctx.accounts.plan.key();
    let p = &mut ctx.accounts.plan;
    p.last_market = pm_market;
    p.last_end_ts = ctx.accounts.touch_market.end_ts;
    p.renewals = p
        .renewals
        .checked_add(1)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    p.total_premium = p
        .total_premium
        .checked_add(amount_in)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    p.total_cover = p
        .total_cover
        .checked_add(received)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;

    emit!(CoverRenewed {
        plan: plan_key,
        owner: p.owner,
        pm_market,
        caller: ctx.accounts.caller.key(),
        end_ts: p.last_end_ts,
        barrier_e8: ctx.accounts.touch_market.barrier_e8,
        price_e8: check.price_e8,
        premium: amount_in,
        yes_bought: received,
        renewals: p.renewals,
    });
    Ok(())
}
