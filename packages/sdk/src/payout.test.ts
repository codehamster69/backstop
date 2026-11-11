import { AccountLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { BackstopClient, payoutAuthorityPda, readOnlyWallet } from "./index";

const market = { pmMarket: Keypair.generate().publicKey.toBase58() } as never;

/** A client whose reads are stubbed: a YES account with the given delegate, and a recorded `sendTx`. */
function stubbed(delegate: PublicKey | null, amount = 5_000_000n) {
  const owner = Keypair.generate().publicKey;
  const c = new BackstopClient(new Connection("http://localhost:1"), readOnlyWallet(owner), { cluster: "devnet" });
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint: Keypair.generate().publicKey,
      owner,
      amount,
      delegateOption: delegate ? 1 : 0,
      delegate: delegate ?? PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: delegate ? amount : 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    data,
  );
  vi.spyOn(c.connection, "getAccountInfo").mockResolvedValue({ data, executable: false, lamports: 1, owner: TOKEN_PROGRAM_ID } as never);
  vi.spyOn(c, "pm").mockResolvedValue({
    yesMint: () => Keypair.generate().publicKey,
    noMint: () => Keypair.generate().publicKey,
    ix: { swap: async () => ({ programId: TOKEN_PROGRAM_ID, keys: [], data: Buffer.alloc(0) }) as TransactionInstruction },
  } as never);
  let sent: TransactionInstruction[] = [];
  vi.spyOn(c, "sendTx").mockImplementation(async (ixs) => {
    sent = ixs;
    return "sig";
  });
  return { c, sent: () => sent };
}

const quote = { market: { pmMarket: market.pmMarket }, tokens: 3, premiumUsd: 2 } as never;
// SPL token instruction tags: Approve = 4, Revoke = 5.
const tags = (ixs: TransactionInstruction[]) => ixs.filter((i) => i.programId.equals(TOKEN_PROGRAM_ID)).map((i) => i.data[0]);

describe("buyCover delegation", () => {
  it("approves PayoutAuthority for the existing balance plus the buy by default", async () => {
    const { c, sent } = stubbed(null, 5_000_000n);
    await c.buyCover(quote, 100);
    const approve = sent().find((i) => i.programId.equals(TOKEN_PROGRAM_ID) && i.data[0] === 4)!;
    expect(approve).toBeDefined();
    expect(approve.data.readBigUInt64LE(1)).toBe(8_000_000n);
    expect(approve.keys[1]!.pubkey.equals(payoutAuthorityPda())).toBe(true);
  });

  it("sends no approve when the buyer opts out and nothing was delegated", async () => {
    const { c, sent } = stubbed(null);
    await c.buyCover(quote, 100, { autoPayout: false });
    expect(tags(sent())).not.toContain(4);
    expect(tags(sent())).not.toContain(5);
  });

  it("revokes an earlier opt-in when the buyer opts out", async () => {
    const { c, sent } = stubbed(payoutAuthorityPda());
    await c.buyCover(quote, 100, { autoPayout: false });
    expect(tags(sent())).toContain(5);
  });

  it("leaves a delegation to someone else alone when opting out", async () => {
    const { c, sent } = stubbed(Keypair.generate().publicKey);
    await c.buyCover(quote, 100, { autoPayout: false });
    expect(tags(sent())).not.toContain(5);
  });
});
