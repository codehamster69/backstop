//! Minimal, local mirror of Pyth's `PriceUpdateV2` account.
//!
//! `pyth-solana-receiver-sdk` pins an older anchor-lang and does not build against
//! Anchor 1.0.1, so the layout is mirrored from:
//! https://github.com/pyth-network/pyth-crosschain/blob/main/target_chains/solana/pyth_solana_receiver_sdk/src/price_update.rs
//! (`PriceUpdateV2`, `VerificationLevel`) and
//! https://github.com/pyth-network/pyth-crosschain/blob/main/pythnet/pythnet_sdk/src/messages.rs
//! (`PriceFeedMessage`).

use anchor_lang::prelude::*;

use crate::constants::{DIRECTION_DOWN, DIRECTION_UP, PYTH_RECEIVER_ID};
use crate::errors::BackstopError;

/// `sha256("account:PriceUpdateV2")[..8]`.
pub const PRICE_UPDATE_V2_DISCRIMINATOR: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];

#[derive(AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum VerificationLevel {
    Partial { num_signatures: u8 },
    Full,
}

#[derive(AnchorDeserialize, Clone, Copy, Debug)]
pub struct PriceFeedMessage {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub exponent: i32,
    pub publish_time: i64,
    pub prev_publish_time: i64,
    pub ema_price: i64,
    pub ema_conf: u64,
}

#[derive(AnchorDeserialize, Clone, Copy, Debug)]
pub struct PriceUpdateV2 {
    pub write_authority: Pubkey,
    pub verification_level: VerificationLevel,
    pub price_message: PriceFeedMessage,
    pub posted_slot: u64,
}

/// Owner check, discriminator check and Borsh decode. Does not check verification level.
pub fn load_price_update(account: &AccountInfo) -> Result<PriceUpdateV2> {
    require_keys_eq!(
        *account.owner,
        PYTH_RECEIVER_ID,
        BackstopError::InvalidPriceOwner
    );
    let data = account.try_borrow_data()?;
    require!(data.len() >= 8, BackstopError::InvalidPriceAccount);
    require!(
        data[..8] == PRICE_UPDATE_V2_DISCRIMINATOR,
        BackstopError::InvalidPriceAccount
    );
    let mut body: &[u8] = &data[8..];
    PriceUpdateV2::deserialize(&mut body).map_err(|_| error!(BackstopError::InvalidPriceAccount))
}

fn pow10(exp: i64) -> Result<i64> {
    let e = u32::try_from(exp).map_err(|_| error!(BackstopError::MathOverflow))?;
    10i64
        .checked_pow(e)
        .ok_or_else(|| error!(BackstopError::MathOverflow))
}

/// Result of comparing a Pyth price against an e8 barrier.
#[derive(Debug, PartialEq, Eq)]
pub struct BarrierCheck {
    pub touched: bool,
    /// The price normalized to e8, truncated toward zero when `exponent < -8`.
    pub price_e8: i64,
}

/// Compares `price * 10^exponent` with `barrier_e8 * 1e-8` exactly.
///
/// When the exponent is finer than e8 the barrier is scaled up instead of the price
/// being truncated down, so rounding can never create a false touch.
pub fn check_barrier(
    price: i64,
    exponent: i32,
    barrier_e8: i64,
    direction: u8,
) -> Result<BarrierCheck> {
    require!(price > 0, BackstopError::NonPositivePrice);
    let shift = 8i64
        .checked_add(exponent as i64)
        .ok_or_else(|| error!(BackstopError::MathOverflow))?;
    let (lhs, rhs, price_e8) = if shift >= 0 {
        let p = price
            .checked_mul(pow10(shift)?)
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        (p, barrier_e8, p)
    } else {
        let f = pow10(-shift)?;
        let b = barrier_e8
            .checked_mul(f)
            .ok_or_else(|| error!(BackstopError::MathOverflow))?;
        (price, b, price / f)
    };
    let touched = match direction {
        DIRECTION_DOWN => lhs <= rhs,
        DIRECTION_UP => lhs >= rhs,
        _ => return err!(BackstopError::InvalidDirection),
    };
    Ok(BarrierCheck { touched, price_e8 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn e8_exponent() {
        let r = check_barrier(14_250_000_000, -8, 14_250_000_000, DIRECTION_DOWN).unwrap();
        assert!(r.touched);
        assert_eq!(r.price_e8, 14_250_000_000);
        assert!(
            !check_barrier(14_250_000_001, -8, 14_250_000_000, DIRECTION_DOWN)
                .unwrap()
                .touched
        );
        assert!(
            check_barrier(14_250_000_001, -8, 14_250_000_000, DIRECTION_UP)
                .unwrap()
                .touched
        );
        assert!(
            !check_barrier(14_249_999_999, -8, 14_250_000_000, DIRECTION_UP)
                .unwrap()
                .touched
        );
    }

    #[test]
    fn coarser_exponent_scales_price() {
        // 142.5 with exponent -5 = 14_250_000 -> e8 14_250_000_000
        let r = check_barrier(14_250_000, -5, 14_250_000_000, DIRECTION_DOWN).unwrap();
        assert!(r.touched);
        assert_eq!(r.price_e8, 14_250_000_000);
    }

    #[test]
    fn finer_exponent_never_rounds_into_a_touch() {
        // 142.500000001 at exponent -9 truncates to the barrier in e8 but is above it.
        let r = check_barrier(142_500_000_001, -9, 14_250_000_000, DIRECTION_DOWN).unwrap();
        assert!(!r.touched);
        assert_eq!(r.price_e8, 14_250_000_000);
        assert!(
            check_barrier(142_500_000_000, -9, 14_250_000_000, DIRECTION_DOWN)
                .unwrap()
                .touched
        );
        assert!(
            check_barrier(142_500_000_001, -9, 14_250_000_000, DIRECTION_UP)
                .unwrap()
                .touched
        );
    }

    #[test]
    fn rejects_bad_inputs() {
        assert!(check_barrier(0, -8, 1, DIRECTION_DOWN).is_err());
        assert!(check_barrier(-5, -8, 1, DIRECTION_DOWN).is_err());
        assert!(check_barrier(1, -8, 1, 2).is_err());
        assert!(check_barrier(i64::MAX, 0, 1, DIRECTION_UP).is_err());
        assert!(check_barrier(1, i32::MIN, 1, DIRECTION_UP).is_err());
        assert!(check_barrier(1, i32::MAX, 1, DIRECTION_UP).is_err());
    }
}
