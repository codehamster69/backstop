import { describe, expect, it } from "vitest";
import { createMockUsdc, createSvm, fundedKeypair, initializeMarketIx, pmMarketAccounts, send, START_TS, PM_AMM_ID } from "./harness";

describe("harness", () => {
  it("creates a pm-AMM market locally with a normal keypair", () => {
    const svm = createSvm();
    const authority = fundedKeypair(svm);
    const usdc = createMockUsdc(svm, authority);
    const marketId = 1n;

    send(
      svm,
      [
        initializeMarketIx({
          authority: authority.publicKey,
          collateralMint: usdc,
          marketId,
          endTs: START_TS + 3600n,
          name: "TEST<=1.00 by harness",
          initialPriceBps: 5000,
        }),
      ],
      authority,
    );

    const a = pmMarketAccounts(marketId);
    const market = svm.getAccount(a.market);
    expect(market).not.toBeNull();
    expect(market!.owner.equals(PM_AMM_ID)).toBe(true);
    expect(svm.getAccount(a.yesMint)).not.toBeNull();
    expect(svm.getAccount(a.noMint)).not.toBeNull();
    expect(svm.getAccount(a.vault)).not.toBeNull();
    // authority pubkey is stored right after the 8-byte discriminator or later; it must appear in the data
    expect(Buffer.from(market!.data).includes(authority.publicKey.toBuffer())).toBe(true);
  });
});
