import { Transaction, VersionedTransaction, type Keypair, type PublicKey } from "@solana/web3.js";
import type { AnchorWallet } from "./types";

/** A wallet that signs with an in-memory keypair (keeper service, scripts, tests). */
export class KeypairWallet implements AnchorWallet {
  constructor(readonly keypair: Keypair) {}
  get publicKey(): PublicKey {
    return this.keypair.publicKey;
  }
  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (tx instanceof Transaction) tx.partialSign(this.keypair);
    else tx.sign([this.keypair]);
    return tx;
  }
  async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
    return Promise.all(txs.map((t) => this.signTransaction(t)));
  }
}

/** A wallet for read-only use before a user connects: any attempt to sign throws. */
export function readOnlyWallet(publicKey: PublicKey): AnchorWallet {
  const fail = async (): Promise<never> => {
    throw new Error("read-only wallet cannot sign");
  };
  return { publicKey, signTransaction: fail, signAllTransactions: fail };
}
