import { describe, expect, it } from "vitest";
import { friendlyError } from "./errors";

describe("friendlyError", () => {
  it.each([
    ["Blockhash is invalid or cannot be validated", /Devnet/],
    ["WalletSignTransactionError: User rejected the request.", /cancelled/],
    ["WalletSignTransactionError: Unexpected error", /refused to sign/],
    ["Transaction simulation failed: Attempt to debit an account but found no record of a prior credit.", /no devnet SOL/],
    ["custom program error: 0x1770", /slippage/],
    ["not enough liquidity in the market for that many tokens", /cannot fill/],
    ["Your wallet has no devnet SOL for network fees. Get free devnet SOL at faucet.solana.com (choose Devnet), then try again.", /faucet\.solana\.com/],
  ])("%s", (raw, expected) => {
    expect(friendlyError(raw)).toMatch(expected);
  });
  it("hides unknown raw errors", () => {
    expect(friendlyError('{"code":-32002,"message":"boom"} at foo')).toMatch(/Something went wrong/);
  });
});
