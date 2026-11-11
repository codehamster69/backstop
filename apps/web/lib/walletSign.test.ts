import { describe, expect, it, vi } from "vitest";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { chainAwareSigner } from "./walletSign";

const kp = Keypair.generate();
const tx = () => {
  const t = new Transaction({ feePayer: kp.publicKey, recentBlockhash: "11111111111111111111111111111111" });
  t.add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: kp.publicKey, lamports: 1 }));
  return t;
};

describe("chainAwareSigner", () => {
  it("passes the chain to the wallet's signTransaction feature", async () => {
    const signTransaction = vi.fn(async ({ transaction }: { transaction: Uint8Array }) => [{ signedTransaction: transaction }]);
    const adapter = {
      publicKey: kp.publicKey,
      wallet: { accounts: [{ address: kp.publicKey.toBase58(), chains: ["solana:mainnet", "solana:devnet"] }], features: { "solana:signTransaction": { signTransaction } } },
      signTransaction: vi.fn(),
    };
    const s = chainAwareSigner(adapter as never, "solana:devnet");
    expect(s.knowsChain()).toBe(true);
    await s.signTransaction(tx());
    expect(signTransaction.mock.calls[0]![0]).toMatchObject({ chain: "solana:devnet" });
    expect(adapter.signTransaction).not.toHaveBeenCalled();
  });
  it("falls back to the adapter when the wallet does not list the chain", async () => {
    const t = tx();
    const adapter = {
      publicKey: kp.publicKey,
      wallet: { accounts: [{ address: kp.publicKey.toBase58(), chains: ["solana:mainnet"] }], features: { "solana:signTransaction": { signTransaction: vi.fn() } } },
      signTransaction: vi.fn(async (x: unknown) => x),
    };
    const s = chainAwareSigner(adapter as never, "solana:devnet");
    expect(s.knowsChain()).toBe(false);
    expect(await s.signTransaction(t)).toBe(t);
  });
});
