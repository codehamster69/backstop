import { Keypair, PublicKey } from "@solana/web3.js";
import { vi } from "vitest";
import type { Candle, KeeperConfig, KeeperDeps, PriceUpdate, TouchMarketView } from "./types.js";

export const NOW = 1_800_000_000; // a fixed "now"
export const newKey = () => Keypair.generate().publicKey;

export const baseConfig: KeeperConfig = {
  assets: ["SOL"],
  pctSteps: [0.05, 0.1],
  assetPctSteps: {},
  dailyAhead: 1,
  weeklyPctSteps: [],
  expirySchedule: "daily",
  liquidityPerMarketUsdc: 50,
  liquidityByPct: {},
  liquiditySource: "wallet",
  weeklyLiquiditySource: "wallet",
  dryRun: false,
  demoLineMinutes: 0,
  demoLineCooldownMinutes: 0,
  demoLinePct: 0.003,
  demoLineUsdc: 20,
  musdcFaucetUrl: "",
  minLeadSecs: 6 * 3600,
  minSeedPriceBps: 0,
  minFundLeadSecs: 900,
};

export function market(over: Partial<TouchMarketView> = {}): TouchMarketView {
  const pm = newKey().toBase58();
  return {
    address: newKey().toBase58(),
    pmMarket: pm,
    asset: "SOL",
    direction: "down",
    barrier: 140,
    startTs: NOW - 3600,
    endTs: NOW + 3600,
    touched: false,
    resolved: false,
    yesPrice: 0.3,
    liquidityUsd: 50,
    ...over,
  };
}

export const update = (price: number, publishTime = NOW): PriceUpdate => ({ base64: `upd-${price}-${publishTime}`, price, publishTime });

export interface Mocks {
  markets: TouchMarketView[];
  deps: KeeperDeps;
  client: Record<string, ReturnType<typeof vi.fn>>;
  prices: { latest: ReturnType<typeof vi.fn>; at: ReturnType<typeof vi.fn> };
  history: { candles: ReturnType<typeof vi.fn> };
  postTouch: ReturnType<typeof vi.fn>;
}

/** Deps with an in-memory chain: created markets show up in later `fetchTouchMarkets` calls. */
export function mockDeps(opts: { markets?: TouchMarketView[]; config?: Partial<KeeperConfig>; spot?: number; candles?: Candle[] } = {}): Mocks {
  const markets = [...(opts.markets ?? [])];
  const touched = new Set<string>();
  const client = {
    fetchConfig: vi.fn(async () => ({ graceSecs: 600 })),
    fetchTouchMarkets: vi.fn(async () => markets.map((m) => ({ ...m }))),
    fetchTouchMarket: vi.fn(async (a: PublicKey) => {
      const m = markets.find((x) => x.address === a.toBase58());
      return { touched: touched.has(a.toBase58()) || !!m?.touched, resolved: !!m?.resolved };
    }),
    createTouchMarket: vi.fn(async (p: { asset: "SOL"; direction: "down" | "up"; barrier: number; endTs: number; initialPriceBps: number }) => {
      const m = market({ ...p, startTs: NOW, liquidityUsd: 0 });
      markets.push(m);
      return { touchMarket: new PublicKey(m.address), pmMarket: new PublicKey(m.pmMarket) };
    }),
    resolve: vi.fn(async () => "sig-resolve"),
    sweepFees: vi.fn(async () => "sig-sweep"),
    feeBalanceUsd: vi.fn(async () => 0),
    walletSolBalance: vi.fn(async () => 5),
    walletUsdcBalance: vi.fn(async () => 1000),
    depositLiquidity: vi.fn(async (pm: PublicKey) => {
      const m = markets.find((x) => x.pmMarket === pm.toBase58());
      if (m) m.liquidityUsd = 50;
      return "sig-deposit";
    }),
    fetchVault: vi.fn(async () => ({ state: "open" as "open" | "live", epoch: 1, tvlUsd: 1000, reserveUsd: 1000 })),
    fetchRisk: vi.fn(async () => ({ reserveBps: 3000, maxAllocationBps: 2000 })),
    reserveUsd: vi.fn(async () => 1000),
    fetchDelegatedHolders: vi.fn(async (): Promise<{ owner: PublicKey; tokens: number }[]> => []),
    payout: vi.fn(async () => "sig-payout"),
    fetchUncollectedPayouts: vi.fn(async (): Promise<PublicKey[]> => []),
    collectPayout: vi.fn(async () => "sig-collect"),
    startEpoch: vi.fn(async () => "sig-start"),
    allocate: vi.fn(async (pm: PublicKey) => {
      const m = markets.find((x) => x.pmMarket === pm.toBase58());
      if (m) m.liquidityUsd = 50;
      return "sig-alloc";
    }),
    settle: vi.fn(async () => "sig-settle"),
    endEpoch: vi.fn(async () => "sig-end"),
  };
  const prices = {
    latest: vi.fn(async () => update(opts.spot ?? 150)),
    at: vi.fn(async (): Promise<PriceUpdate | null> => null),
  };
  const history = { candles: vi.fn(async (_a: string, res: number): Promise<Candle[]> => (res === 1 ? (opts.candles ?? []) : [])) };
  const postTouch = vi.fn(async (a: PublicKey) => {
    touched.add(a.toBase58());
    return ["sig-touch"];
  });
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const deps: KeeperDeps = {
    client: client as never,
    prices,
    history,
    config: { ...baseConfig, ...opts.config },
    log,
    postTouch,
    now: () => NOW,
    state: { scanned: new Map() },
  };
  return { markets, deps, client, prices, history, postTouch };
}
