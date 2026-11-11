// Turns one confirmed transaction into a ledger record for one wallet. Pure: no RPC, no web3.js,
// so it is unit-tested with hand-built transactions (parse.test.ts). Amounts are read from the
// wallet's own token balance changes, never guessed from instruction arguments.

export type HistoryKind = "buy" | "sell" | "claim" | "lapsed" | "underwrite" | "withdraw";

export interface HistoryRecord {
  signature: string;
  /** Unix seconds, null when the cluster has no block time for it. */
  blockTime: number | null;
  kind: HistoryKind;
  /** pm-AMM market address; absent for vault actions. */
  market?: string;
  /** Covers (YES tokens) bought, sold, claimed or lapsed; vault shares for vault actions. */
  tokens: number;
  /** Net USDC change for the wallet: negative when it paid, positive when it received. */
  usdc: number;
  /** Average USDC per cover for buys and sells. */
  price?: number;
}

export interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  /** Raw integer amount as a string. */
  amount: string;
}

export interface ParsableTx {
  signature: string;
  blockTime: number | null;
  failed: boolean;
  accountKeys: string[];
  instructions: { programIdIndex: number; accounts: number[]; data: Uint8Array }[];
  preTokenBalances: TokenBalance[];
  postTokenBalances: TokenBalance[];
}

export interface ParseContext {
  wallet: string;
  usdcMint: string;
  backstopProgram: string;
  pmAmmProgram: string;
}

// Anchor instruction discriminators. history.test.ts checks them against the IDLs.
export const PM_AMM_DISC = {
  swap: [248, 198, 158, 145, 225, 117, 135, 200],
  claim_winnings: [161, 215, 24, 59, 14, 236, 242, 221],
};
export const BACKSTOP_DISC = {
  deposit: [242, 35, 198, 137, 82, 225, 242, 182],
  withdraw: [183, 18, 70, 156, 148, 109, 161, 34],
  payout: [149, 140, 194, 236, 174, 189, 6, 239],
};

/** Account positions in the instructions above (from the IDLs; checked in history.test.ts). */
export const PM_MARKET_IX = 1;
export const PM_YES_MINT_IX = 3;
export const PAYOUT_PM_MARKET_IX = 10;
export const PAYOUT_YES_MINT_IX = 11;

const UNIT = 1_000_000;

function startsWith(data: Uint8Array, disc: number[]): boolean {
  return data.length >= 8 && disc.every((b, i) => data[i] === b);
}

/** Net change per mint across the token accounts the wallet owns, in raw units. */
function walletDeltas(tx: ParsableTx, wallet: string): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const pre = new Map<number, bigint>();
  for (const b of tx.preTokenBalances) if (b.owner === wallet) pre.set(b.accountIndex, BigInt(b.amount));
  const seen = new Set<number>();
  for (const b of tx.postTokenBalances) {
    if (b.owner !== wallet) continue;
    seen.add(b.accountIndex);
    out.set(b.mint, (out.get(b.mint) ?? 0n) + BigInt(b.amount) - (pre.get(b.accountIndex) ?? 0n));
  }
  // Token accounts closed in the transaction only appear in the pre list.
  for (const b of tx.preTokenBalances) {
    if (b.owner === wallet && !seen.has(b.accountIndex)) out.set(b.mint, (out.get(b.mint) ?? 0n) - BigInt(b.amount));
  }
  return out;
}

export function parseTx(tx: ParsableTx, ctx: ParseContext): HistoryRecord | null {
  if (tx.failed) return null;
  const deltas = walletDeltas(tx, ctx.wallet);
  const usdc = Number(deltas.get(ctx.usdcMint) ?? 0n) / UNIT;
  const key = (i: number) => tx.accountKeys[i];

  for (const ix of tx.instructions) {
    const program = key(ix.programIdIndex);
    const acct = (n: number) => (ix.accounts[n] === undefined ? undefined : key(ix.accounts[n]));

    if (program === ctx.pmAmmProgram) {
      const isSwap = startsWith(ix.data, PM_AMM_DISC.swap);
      const isClaim = startsWith(ix.data, PM_AMM_DISC.claim_winnings);
      if (!isSwap && !isClaim) continue;
      const yesMint = acct(PM_YES_MINT_IX);
      const market = acct(PM_MARKET_IX);
      const yes = Number(deltas.get(yesMint ?? "") ?? 0n) / UNIT;
      if (!yesMint || !market || yes === 0) continue; // not about this wallet's covers
      const base = { signature: tx.signature, blockTime: tx.blockTime, market, tokens: Math.abs(yes), usdc };
      if (isSwap) {
        return yes > 0
          ? { ...base, kind: "buy", price: Math.abs(usdc) / yes }
          : { ...base, kind: "sell", price: Math.abs(usdc) / -yes };
      }
      return { ...base, kind: usdc > 0 ? "claim" : "lapsed" };
    }

    if (program === ctx.backstopProgram) {
      if (startsWith(ix.data, BACKSTOP_DISC.payout)) {
        const market = acct(PAYOUT_PM_MARKET_IX);
        const yesMint = acct(PAYOUT_YES_MINT_IX);
        const yes = Number(deltas.get(yesMint ?? "") ?? 0n) / UNIT;
        if (!market || yes >= 0) continue;
        return { signature: tx.signature, blockTime: tx.blockTime, kind: "claim", market, tokens: -yes, usdc };
      }
      const dep = startsWith(ix.data, BACKSTOP_DISC.deposit);
      const wd = startsWith(ix.data, BACKSTOP_DISC.withdraw);
      if (!dep && !wd) continue;
      let shares = 0;
      for (const [mint, d] of deltas) if (mint !== ctx.usdcMint) shares += Number(d) / UNIT;
      return {
        signature: tx.signature,
        blockTime: tx.blockTime,
        kind: dep ? "underwrite" : "withdraw",
        tokens: Math.abs(shares),
        usdc,
      };
    }
  }
  return null;
}
