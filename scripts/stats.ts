// Usage numbers pulled from chain for the submission docs (WP12). Read only.
//   pnpm --filter @backstop/scripts stats [--json]
// Env: RPC_URL (devnet, default public), MAINNET_RPC_URL (default public mainnet), SELF_WALLETS (extra comma list).
// Reports devnet (where Backstop is deployed) and checks mainnet for the program account.
// Every figure in README.md, docs/why-pm-amm.md and docs/submission-form.md must come from this output.
import { BackstopClient, BACKSTOP_PROGRAM_ID, PM_AMM_PROGRAM_ID } from "@backstop/sdk";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import { createHash } from "node:crypto";

const DEVNET_URL = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const MAINNET_URL = process.env.MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const DEPLOY_JSON = `${process.env.DEPLOY_DIR ?? "/mnt/project-files/backstop/deploy"}/devnet.json`;
const AS_JSON = process.argv.includes("--json");
const USDC = 1e6;
const SWAP_DISC = createHash("sha256").update("global:swap").digest().subarray(0, 8);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= 5) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

interface Stats {
  cluster: string;
  programId: string;
  deployed: boolean;
  markets?: number;
  marketsTouched?: number;
  marketsResolved?: number;
  marketsActive?: number;
  liquidityUsd?: number;
  swaps?: number;
  buys?: number;
  sells?: number;
  volumeUsd?: number;
  feesUsd?: number;
  creatorFeesUsd?: number;
  uniqueWallets?: number;
  uniqueWalletsExcludingOurs?: number;
  swapsExcludingOurs?: number;
  vault?: { state: string; epoch: number; tvlUsd: number; sharePrice: number };
  asOf: string;
  notes: string[];
}

async function devnetStats(): Promise<Stats> {
  const conn = new Connection(DEVNET_URL, "confirmed");
  const out: Stats = {
    cluster: "devnet",
    programId: BACKSTOP_PROGRAM_ID.toBase58(),
    deployed: false,
    asOf: new Date().toISOString(),
    notes: [],
  };
  const info = await retry(() => conn.getAccountInfo(BACKSTOP_PROGRAM_ID));
  out.deployed = !!info?.executable;
  if (!out.deployed) return out;

  const ours = new Set<string>((process.env.SELF_WALLETS ?? "").split(",").filter(Boolean));
  if (fs.existsSync(DEPLOY_JSON)) {
    const d = JSON.parse(fs.readFileSync(DEPLOY_JSON, "utf8"));
    for (const k of ["admin", "keeper", "traderWallet"]) if (d[k]) ours.add(d[k]);
  } else out.notes.push(`${DEPLOY_JSON} not found: "excluding ours" figures count every wallet`);

  const client = new BackstopClient(conn, { publicKey: Keypair.generate().publicKey } as never, { cluster: "devnet" });
  const markets = await retry(() => client.fetchTouchMarkets());
  out.markets = markets.length;
  out.marketsTouched = markets.filter((m) => m.touched).length;
  out.marketsResolved = markets.filter((m) => m.resolved).length;
  out.marketsActive = markets.filter((m) => !m.resolved && !m.touched && m.endTs > Date.now() / 1000).length;
  out.liquidityUsd = round(markets.filter((m) => !m.resolved).reduce((s, m) => s + m.liquidityUsd, 0));
  try {
    const v = await retry(() => client.fetchVault());
    out.vault = { state: v.state, epoch: v.epoch, tvlUsd: round(v.tvlUsd), sharePrice: v.sharePrice };
  } catch (e) {
    out.notes.push(`vault not read: ${(e as Error).message.slice(0, 80)}`);
  }

  // Swaps: walk every transaction that touched a market's pm-AMM account and decode pm-AMM `swap` instructions.
  const all = new Set<string>();
  const outside = new Set<string>();
  let swaps = 0, buys = 0, sells = 0, swapsOutside = 0, volume = 0, fees = 0, creatorFees = 0;
  const seen = new Set<string>();
  for (const m of markets) {
    let before: string | undefined;
    for (;;) {
      const sigs = await retry(() => conn.getSignaturesForAddress(new PublicKey(m.pmMarket), { before, limit: 100 }));
      if (!sigs.length) break;
      before = sigs[sigs.length - 1]!.signature;
      for (const s of sigs) {
        if (s.err || seen.has(s.signature)) continue;
        seen.add(s.signature);
        const tx = await retry(() => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
        if (!tx?.meta || tx.meta.err) continue;
        const msg = tx.transaction.message;
        const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses }).keySegments().flat();
        const sigr = keys[0]!.toBase58();
        const ixs = [...msg.compiledInstructions];
        for (const ix of ixs) {
          if (!keys[ix.programIdIndex]!.equals(PM_AMM_PROGRAM_ID)) continue;
          const data = Buffer.from(ix.data);
          if (data.length < 17 || !data.subarray(0, 8).equals(SWAP_DISC)) continue;
          const dir = data[8]!; // 0 UsdcToYes, 1 UsdcToNo, 2 YesToUsdc, 3 NoToUsdc, 4 YesToNo, 5 NoToYes
          const amountIn = Number(data.readBigUInt64LE(9));
          const idxOf = (slot: number) => ix.accountKeyIndexes[slot]!;
          // Creator half of the fee = balance change of the creator ATA (account slot 9) in this transaction.
          const bal = (arr: typeof tx.meta.postTokenBalances, idx: number) =>
            Number(arr?.find((b) => b.accountIndex === idx)?.uiTokenAmount.amount ?? 0);
          const daoIdx = idxOf(8);
          const daoDelta = bal(tx.meta.postTokenBalances, daoIdx) - bal(tx.meta.preTokenBalances, daoIdx);
          let usdcLeg = 0;
          if (dir <= 1) usdcLeg = amountIn;
          else if (dir <= 3) usdcLeg = daoDelta * 100; // DAO gets 1% of the USDC leg
          else continue; // YES<->NO swaps have no USDC leg
          swaps++;
          dir <= 1 ? buys++ : sells++;
          volume += usdcLeg;
          fees += usdcLeg * 0.02;
          creatorFees += usdcLeg * 0.01;
          all.add(sigr);
          if (!ours.has(sigr)) {
            outside.add(sigr);
            swapsOutside++;
          }
        }
      }
      if (sigs.length < 100) break;
    }
  }
  Object.assign(out, {
    swaps, buys, sells, swapsExcludingOurs: swapsOutside,
    volumeUsd: round(volume / USDC), feesUsd: round(fees / USDC), creatorFeesUsd: round(creatorFees / USDC),
    uniqueWallets: all.size, uniqueWalletsExcludingOurs: outside.size,
  });
  out.notes.push(
    "Devnet collateral is pm-AMM's mock USDC, so all USD figures are test money.",
    "Volume is the USDC leg of each pm-AMM swap (fee included). Fees are 2% of it; the creator half (1%) is routed to the vault.",
    '"Ours" = admin, keeper and trader wallets in deploy/devnet.json plus SELF_WALLETS.',
  );
  return out;
}

async function mainnetStats(): Promise<Stats> {
  const conn = new Connection(MAINNET_URL, "confirmed");
  const info = await retry(() => conn.getAccountInfo(BACKSTOP_PROGRAM_ID));
  const deployed = !!info?.executable;
  return {
    cluster: "mainnet-beta",
    programId: BACKSTOP_PROGRAM_ID.toBase58(),
    deployed,
    asOf: new Date().toISOString(),
    notes: deployed
      ? ["Program account exists on mainnet; per-market mainnet figures are not computed by this script yet."]
      : ["Backstop is not deployed on mainnet. No mainnet figures exist."],
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

const results = [await devnetStats(), await mainnetStats()];
if (AS_JSON) console.log(JSON.stringify(results, null, 2));
else
  for (const s of results) {
    console.log(`\n== ${s.cluster} (${s.programId}) as of ${s.asOf}`);
    console.log(`deployed: ${s.deployed ? "yes" : "no"}`);
    for (const [k, v] of Object.entries(s))
      if (!["cluster", "programId", "deployed", "asOf", "notes"].includes(k)) console.log(`${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
    for (const n of s.notes) console.log(`note: ${n}`);
  }
