import type { PublicKey } from "@solana/web3.js";
import type { KeeperDeps } from "./types.js";

/**
 * Seeds one market with `LIQUIDITY_PER_MARKET_USDC`. Wallet source: deposit from the keeper wallet
 * into pm-AMM. Vault source: `startEpoch` if the vault is Open, then `allocate`.
 * Returns signatures, or [] when nothing was sent (dry run, not enough funds).
 */
export async function fundMarket(deps: KeeperDeps, pmMarket: PublicKey): Promise<string[]> {
  const { client, config, log } = deps;
  const usdc = config.liquidityPerMarketUsdc;
  const market = pmMarket.toBase58();
  if (config.dryRun) {
    log.info(`dry run: would fund market from ${config.liquiditySource}`, { market, usdc });
    return [];
  }
  if (config.liquiditySource === "wallet") {
    const have = await client.walletUsdcBalance();
    if (have < usdc) {
      log.warn("keeper wallet has too little USDC to seed liquidity", { market, have, need: usdc });
      return [];
    }
    return [await client.depositLiquidity(pmMarket, usdc)];
  }
  const sigs: string[] = [];
  const vault = await client.fetchVault();
  if (vault.state === "open") sigs.push(await client.startEpoch());
  sigs.push(await client.allocate(pmMarket, usdc));
  return sigs;
}
