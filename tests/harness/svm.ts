// Thin adapter that keeps the harness on @solana/web3.js v1 types while running on
// LiteSVM 1.x (which speaks @solana/kit). LiteSVM 0.8.0's native addon aborts with
// std::bad_alloc on the second BPF transaction after a failed one, so 1.x is required.
import { LiteSVM, FailedTransactionMetadata, TransactionMetadata } from "litesvm";
import { address, getTransactionDecoder, lamports as toLamports } from "@solana/kit";
import { PublicKey, Transaction } from "@solana/web3.js";

export interface AccountView {
  lamports: bigint;
  data: Uint8Array;
  owner: PublicKey;
  executable: boolean;
}

export type SendResult = TransactionMetadata | FailedTransactionMetadata;

const decoder = getTransactionDecoder();
const addr = (k: PublicKey) => address(k.toBase58());

export class TestSvm {
  readonly inner = new LiteSVM();

  addProgramFromFile(programId: PublicKey, path: string) {
    this.inner.addProgramFromFile(addr(programId), path);
  }

  getAccount(key: PublicKey): AccountView | null {
    const a = this.inner.getAccount(addr(key));
    if (!a.exists) return null;
    return { lamports: a.lamports, data: a.data, owner: new PublicKey(a.programAddress), executable: a.executable };
  }

  setAccount(key: PublicKey, a: { lamports: bigint | number; data: Uint8Array; owner: PublicKey; executable?: boolean }) {
    this.inner.setAccount({
      address: addr(key),
      lamports: toLamports(BigInt(a.lamports)),
      data: a.data,
      programAddress: addr(a.owner),
      executable: a.executable ?? false,
      space: BigInt(a.data.length),
    });
  }

  getBalance(key: PublicKey): bigint | null {
    return this.inner.getBalance(addr(key));
  }

  airdrop(key: PublicKey, lamports: bigint) {
    const res = this.inner.airdrop(addr(key), toLamports(lamports));
    if (res && "err" in res) throw new Error(`airdrop failed: ${res.toString()}`);
  }

  minimumBalanceForRentExemption(dataLen: bigint): bigint {
    return this.inner.minimumBalanceForRentExemption(dataLen);
  }

  latestBlockhash(): string {
    return this.inner.latestBlockhash();
  }

  expireBlockhash() {
    this.inner.expireBlockhash();
  }

  /** Sends a signed web3.js legacy transaction. */
  sendTransaction(tx: Transaction): SendResult {
    return this.inner.sendTransaction(decoder.decode(tx.serialize()));
  }

  getClock() {
    return this.inner.getClock();
  }

  setClock(clock: ReturnType<LiteSVM["getClock"]>) {
    this.inner.setClock(clock);
  }
}
