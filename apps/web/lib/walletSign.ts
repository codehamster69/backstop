// Signing that tells the wallet which Solana network the transaction is for.
//
// wallet-adapter's plain `signTransaction` calls the Wallet Standard `solana:signTransaction` feature WITHOUT a `chain`,
// so the wallet signs and simulates on whatever network it is set to. A mainnet-set wallet (MetaMask, Phantom by default)
// then shows "reverted during simulation" for a devnet transaction. Here we call the feature ourselves and pass the
// chain, then the app sends the signed bytes through its own RPC connection (see BackstopClient.sendTx).
import { Transaction, VersionedTransaction } from "@solana/web3.js";

type Chain = "solana:devnet" | "solana:mainnet";
interface StdAccount {
  address: string;
  chains?: readonly string[];
  features?: readonly string[];
}
interface StdWallet {
  accounts: readonly StdAccount[];
  features: Record<string, { signTransaction?: (...inputs: unknown[]) => Promise<{ signedTransaction: Uint8Array }[]> } | undefined>;
}
interface AdapterLike {
  publicKey: { toBase58(): string } | null;
  wallet?: StdWallet;
  signTransaction?: (tx: never) => Promise<never>;
}

export const chainFor = (cluster: "devnet" | "mainnet-beta"): Chain => (cluster === "devnet" ? "solana:devnet" : "solana:mainnet");

/** Returns a signer that passes `chain` to the wallet when the wallet supports it, else uses the adapter's own signer. */
export function chainAwareSigner(adapter: AdapterLike | null | undefined, chain: Chain) {
  async function signOne<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    const std = adapter?.wallet;
    const feature = std?.features["solana:signTransaction"];
    const address = adapter?.publicKey?.toBase58();
    const account = std?.accounts.find((a) => a.address === address);
    if (feature?.signTransaction && account && account.chains?.includes(chain)) {
      const bytes = "version" in tx ? (tx as VersionedTransaction).serialize() : (tx as Transaction).serialize({ requireAllSignatures: false, verifySignatures: false });
      try {
        const [out] = await feature.signTransaction({ account, chain, transaction: bytes });
        const signed = out!.signedTransaction;
        return ("version" in tx ? VersionedTransaction.deserialize(signed) : Transaction.from(signed)) as T;
      } catch (e) {
        // A wallet that lists the chain but chokes on it still gets a plain signature request below. A refusal by the person ends it.
        if (/reject|cancel|denied|declined/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e))) throw e;
        console.warn("[backstop] wallet refused the devnet chain, retrying without it:", e);
      }
    }
    if (!adapter?.signTransaction) throw new Error("This wallet cannot sign transactions.");
    return (await adapter.signTransaction(tx as never)) as T;
  }
  return {
    signTransaction: signOne,
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> => {
      const out: T[] = [];
      for (const t of txs) out.push(await signOne(t)); // one prompt per transaction keeps every wallet working
      return out;
    },
    /** True when the wallet can be told the network (so a mainnet-set wallet still simulates on the right chain). */
    knowsChain: () => {
      const address = adapter?.publicKey?.toBase58();
      return !!adapter?.wallet?.accounts.find((a) => a.address === address)?.chains?.includes(chain);
    },
  };
}
