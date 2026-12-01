use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::BackstopError;
use crate::events::CoverReleased;
use crate::plan::with_plan_signer;
use crate::state::CoverPlan;

/// Owner only. Moves all of the plan's YES of one market to the owner's YES ATA, so the
/// owner can sell it, claim it at expiry, or call `payout` themselves (SPEC 4.2b).
#[derive(Accounts)]
pub struct ReleaseCover<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        has_one = owner @ BackstopError::NotPlanOwner,
        seeds = [PLAN_SEED, plan.owner.as_ref(), plan.feed_id.as_ref(), &[plan.direction]],
        bump = plan.bump,
    )]
    pub plan: Box<Account<'info, CoverPlan>>,

    pub yes_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = yes_mint,
        associated_token::authority = plan,
    )]
    pub plan_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = yes_mint,
        associated_token::authority = owner,
    )]
    pub owner_yes: Box<Account<'info, TokenAccount>>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(ctx: Context<ReleaseCover>) -> Result<()> {
    let amount = ctx.accounts.plan_yes.amount;
    require!(amount > 0, BackstopError::ZeroAmount);
    let a = &ctx.accounts;
    let plan_ai = a.plan.to_account_info();
    with_plan_signer(&a.plan, |seeds| {
        token::transfer(
            CpiContext::new_with_signer(
                a.token_program.key(),
                Transfer {
                    from: a.plan_yes.to_account_info(),
                    to: a.owner_yes.to_account_info(),
                    authority: plan_ai.clone(),
                },
                &[seeds],
            ),
            amount,
        )
    })?;
    emit!(CoverReleased {
        plan: a.plan.key(),
        owner: a.owner.key(),
        yes_mint: a.yes_mint.key(),
        amount,
    });
    Ok(())
}
