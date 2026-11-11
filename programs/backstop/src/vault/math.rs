//! Share math. u128 intermediates, every division rounds down, which is against the
//! user on both sides: a deposit gets at most its fair share count and a withdrawal at
//! most its fair USDC amount.

use anchor_lang::prelude::*;

use crate::constants::{LOCKED_SHARES, MIN_FIRST_DEPOSIT};
use crate::errors::BackstopError;

/// Vault value used for share pricing: liquid USDC plus payout YES valued at 1 USDC.
pub fn vault_value(liquid: u64, payouts_outstanding: u64) -> Result<u64> {
    liquid
        .checked_add(payouts_outstanding)
        .ok_or_else(|| error!(BackstopError::MathOverflow))
}

/// `value * bps / 10_000`, rounded down.
pub fn bps_of(value: u64, bps: u16) -> Result<u64> {
    u64::try_from(u128::from(value) * u128::from(bps) / u128::from(crate::constants::BPS))
        .map_err(|_| error!(BackstopError::MathOverflow))
}

/// Shares for a deposit of `amount` raw USDC: `(to_user, to_lock)`.
pub fn shares_for_deposit(amount: u64, supply: u64, balance: u64) -> Result<(u64, u64)> {
    require!(amount > 0, BackstopError::ZeroAmount);
    if supply == 0 {
        // First deposit: shares are 1:1 and 1 USDC of them is locked forever, so the
        // supply can never return to a few raw units (share inflation attack).
        require!(
            amount >= MIN_FIRST_DEPOSIT,
            BackstopError::FirstDepositTooSmall
        );
        return Ok((amount - LOCKED_SHARES, LOCKED_SHARES));
    }
    require!(balance > 0, BackstopError::VaultEmpty);
    let shares = (amount as u128)
        .checked_mul(supply as u128)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?
        / balance as u128;
    let shares = u64::try_from(shares).map_err(|_| error!(BackstopError::MathOverflow))?;
    require!(shares > 0, BackstopError::ZeroShares);
    Ok((shares, 0))
}

/// Raw USDC paid for burning `shares`.
pub fn usdc_for_shares(shares: u64, supply: u64, balance: u64) -> Result<u64> {
    require!(shares > 0, BackstopError::ZeroAmount);
    require!(supply > 0 && shares <= supply, BackstopError::MathOverflow);
    let out = (shares as u128)
        .checked_mul(balance as u128)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?
        / supply as u128;
    // out <= balance because shares <= supply.
    let out = out as u64;
    require!(out > 0, BackstopError::ZeroPayout);
    Ok(out)
}

/// Whole tokens pm-AMM's `compute_lp_pending` gives for one side, from raw I80F48 bits
/// (48 fractional bits each), rounded down. pm-AMM rounds its I80F48 product down or to
/// nearest, then truncates to u64, so its value is never below this one: when this
/// returns >= 1, `claim_lp_residuals` will not fail with `NoResidualsToClaim`.
pub fn pending_tokens(cum_bits: u128, checkpoint_bits: u128, shares_bits: u128) -> u64 {
    let cum = cum_bits as i128;
    let cp = checkpoint_bits as i128;
    let shares = shares_bits as i128;
    if shares <= 0 || cum <= cp {
        return 0;
    }
    let delta = (cum - cp) as u128;
    match delta.checked_mul(shares as u128) {
        // 96 fractional bits in the product.
        Some(p) => u64::try_from(p >> 96).unwrap_or(u64::MAX),
        None => u64::MAX,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_deposit_locks_one_usdc() {
        assert_eq!(
            shares_for_deposit(10_000_000, 0, 0).unwrap(),
            (9_000_000, 1_000_000)
        );
        assert!(shares_for_deposit(9_999_999, 0, 0).is_err());
        // A donation before the first deposit goes to the first depositor.
        assert_eq!(
            shares_for_deposit(20_000_000, 0, 5).unwrap(),
            (19_000_000, 1_000_000)
        );
    }

    #[test]
    fn proportional_and_rounded_down() {
        assert_eq!(shares_for_deposit(50, 100, 100).unwrap(), (50, 0));
        // 10 * 100 / 30 = 33.3 -> 33
        assert_eq!(shares_for_deposit(10, 100, 30).unwrap(), (33, 0));
        assert!(shares_for_deposit(1, 1_000_000, 1_000_000_000).is_err()); // zero shares
        assert!(shares_for_deposit(1, 1, 0).is_err()); // vault empty
                                                       // 33 * 30 / 133 = 7.44 -> 7
        assert_eq!(usdc_for_shares(33, 133, 30).unwrap(), 7);
        assert!(usdc_for_shares(1, 1_000, 999).is_err()); // zero payout
        assert!(usdc_for_shares(2, 1, 1).is_err()); // more than supply
    }

    #[test]
    fn round_trip_never_profits() {
        for (supply, balance) in [
            (1_000_000u64, 1_000_000u64),
            (1_000_001, 1_000_000_001),
            (7, 13),
        ] {
            for amount in [1u64, 999, 1_000_000, 123_456_789] {
                if let Ok((s, _)) = shares_for_deposit(amount, supply, balance) {
                    let back = usdc_for_shares(s, supply + s, balance + amount).unwrap_or(0);
                    assert!(back <= amount, "{amount} {supply} {balance} -> {back}");
                }
            }
        }
    }

    #[test]
    fn value_and_bps() {
        assert_eq!(vault_value(40, 60).unwrap(), 100);
        assert!(vault_value(u64::MAX, 1).is_err());
        assert_eq!(bps_of(1_000, 3_000).unwrap(), 300);
        assert_eq!(bps_of(999, 3_333).unwrap(), 332); // 332.97 -> 332
        assert_eq!(bps_of(u64::MAX, 10_000).unwrap(), u64::MAX);
        // A payout leaves the share price alone: 100 shares over 100 value before and after
        // 60 USDC moves out as 60 outstanding.
        let before = usdc_for_shares(10, 100, vault_value(100, 0).unwrap()).unwrap();
        let after = usdc_for_shares(10, 100, vault_value(40, 60).unwrap()).unwrap();
        assert_eq!(before, after);
    }

    #[test]
    fn pending_rounds_down() {
        let one = 1u128 << 48;
        assert_eq!(pending_tokens(one * 3, one, one * 5), 10);
        assert_eq!(pending_tokens(one, one * 3, one * 5), 0);
        assert_eq!(pending_tokens(one + 1, one, one), 0); // 2^-48 tokens
        assert_eq!(pending_tokens(one / 2, 0, one * 3), 1); // 1.5 -> 1
        assert_eq!(pending_tokens(u128::MAX >> 1, 0, u128::MAX >> 1), u64::MAX);
    }
}
