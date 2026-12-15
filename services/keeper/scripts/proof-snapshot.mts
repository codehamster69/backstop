// Writes apps/web/lib/proofSnapshot.json: the /proof page's fallback when the keeper's GET /stats is unreachable.
// Same counting code as the keeper (StatsService). Run from services/keeper:
//   ../../scripts/node_modules/.bin/tsx scripts/proof-snapshot.mts
// Takes ~30 min on the public devnet RPC (history walk, rate limited); progress is cached in .snap/ so a rerun resumes.
import fs from "node:fs";
import { statsFromEnv } from "../src/stats.js";

const log = { info: () => {}, debug: () => {}, warn: (m: string, x?: unknown) => console.error(m, x), error: (m: string, x?: unknown) => console.error(m, x) } as never;
const now = () => Math.floor(Date.now() / 1000);
const stats = statsFromEnv(
  { DOCS_DIR: "../../docs", STATS_DIR: ".snap", STATS_RPC_URL: process.env.STATS_RPC_URL },
  { prices: null as never, assets: [], walletAddress: "DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE", now, log },
)!;
await stats.refresh();
const report = stats.latest();
if (!report) throw new Error("no report");
// Price feed ages are only true at the moment of a live read, so the snapshot carries none.
fs.writeFileSync("../../apps/web/lib/proofSnapshot.json", JSON.stringify({ ...report, assets: [] }, null, 1) + "\n");
console.log("wrote snapshot as of", new Date(report.asOf * 1000).toISOString());
