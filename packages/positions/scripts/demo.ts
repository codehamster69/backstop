import { getPerpPositions } from "../src/index";

const wallet = process.argv[2];
if (!wallet) {
  console.error("usage: pnpm --filter @backstop/positions demo <wallet>");
  process.exit(1);
}
const rpcUrl = process.env.NEXT_PUBLIC_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const positions = await getPerpPositions(wallet, { rpcUrl });
if (positions.length === 0) console.log("no open Jupiter Perps positions");
else console.table(positions);
