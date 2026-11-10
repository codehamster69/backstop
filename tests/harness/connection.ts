// A minimal web3.js `Connection` backed by LiteSVM, so the SDK can be driven end to end in
// tests. It implements only what @backstop/sdk and @pm-amm/sdk call: account reads,
// getProgramAccounts (over accounts that appeared in a transaction or were registered by
// hand), blockhash, send and confirm.
import { PublicKey, Transaction, type AccountInfo, type Connection } from "@solana/web3.js";
import bs58 from "bs58";
import type { TestSvm } from "./svm";

type Filter = { dataSize: number } | { memcmp: { offset: number; bytes: string } };

export class SvmConnection {
  private seen = new Map<string, PublicKey>();
  /** Logs of the most recent failed transaction, for assertions. */
  lastFailureLogs = "";

  constructor(readonly svm: TestSvm) {}

  /** Makes an account visible to getProgramAccounts (accounts in sent transactions are tracked automatically). */
  track(...keys: PublicKey[]) {
    for (const k of keys) this.seen.set(k.toBase58(), k);
  }

  private info(key: PublicKey): AccountInfo<Buffer> | null {
    const a = this.svm.getAccount(key);
    if (!a) return null;
    return { data: Buffer.from(a.data), owner: a.owner, lamports: Number(a.lamports), executable: a.executable };
  }

  async getAccountInfo(key: PublicKey): Promise<AccountInfo<Buffer> | null> {
    return this.info(key);
  }

  async getAccountInfoAndContext(key: PublicKey) {
    return { context: { slot: 0 }, value: this.info(key) };
  }

  async getMultipleAccountsInfoAndContext(keys: PublicKey[]) {
    return { context: { slot: 0 }, value: keys.map((k) => this.info(k)) };
  }

  async getMultipleAccountsInfo(keys: PublicKey[]): Promise<(AccountInfo<Buffer> | null)[]> {
    return keys.map((k) => this.info(k));
  }

  async getBalance(key: PublicKey): Promise<number> {
    return Number(this.svm.getBalance(key) ?? 0n);
  }

  async getProgramAccounts(programId: PublicKey, config?: { filters?: Filter[] } | string) {
    const filters = (typeof config === "object" ? config.filters : undefined) ?? [];
    const out: { pubkey: PublicKey; account: AccountInfo<Buffer> }[] = [];
    for (const key of this.seen.values()) {
      const account = this.info(key);
      if (!account || !account.owner.equals(programId)) continue;
      const ok = filters.every((f) => {
        if ("dataSize" in f) return account.data.length === f.dataSize;
        const want = Buffer.from(bs58.decode(f.memcmp.bytes));
        return account.data.subarray(f.memcmp.offset, f.memcmp.offset + want.length).equals(want);
      });
      if (ok) out.push({ pubkey: key, account });
    }
    return out;
  }

  async getLatestBlockhash() {
    return { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: 1_000_000 };
  }

  async sendRawTransaction(raw: Buffer | Uint8Array): Promise<string> {
    const tx = Transaction.from(raw);
    const res = this.svm.sendTransaction(tx);
    this.svm.expireBlockhash();
    for (const k of tx.compileMessage().accountKeys) this.track(k);
    if ("err" in res) {
      this.lastFailureLogs = res.meta().logs().join("\n");
      throw new Error(`Transaction simulation failed: ${String(res.err())}\n${this.lastFailureLogs}`);
    }
    return bs58.encode(tx.signature!);
  }

  async confirmTransaction() {
    return { context: { slot: 0 }, value: { err: null } };
  }

  asConnection(): Connection {
    return this as unknown as Connection;
  }
}
