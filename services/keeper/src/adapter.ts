import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createRequire } from "node:module";
import {
  allocationPda,
  authorityUsdcAta,
  decodeAllocation,
  decodeVault,
  fetchPlanHoldings,
  fetchPlans,
  payoutPlan,
  postAndRenewCover,
  renewCover,
  sizeRenewal,
  vaultPda,
  type BackstopClient,
} from "@backstop/sdk";
import { postAndCreateTouchMarketNode } from "./post.js";
import type { KeeperClient } from "./types.js";

const USDC_UNIT = 1_000_000;
const CU_DEPOSIT = 1_400_000; // pm-AMM deposit needs well over the 200k default

/**
 * Wraps the SDK's `BackstopClient` into the keeper's narrower `KeeperClient`. Adds the three things
 * the SDK does not expose: fee-ATA balance, wallet balance, and the wallet-funded liquidity deposit
 * (built from pm-AMM's own instruction builder and sent with the client's wallet).
 */
export function adaptClient(client: BackstopClient): KeeperClient {
  const usdcBalance = async (ata: PublicKey) => {
    try {
      const b = await client.connection.getTokenAccountBalance(ata, "confirmed");
      return b.value.uiAmount ?? 0;
    } catch {
      return 0; // account does not exist yet
    }
  };
  return {
    fetchConfig: () => client.fetchConfig(),
    fetchTouchMarkets: () => client.fetchTouchMarkets(),
    fetchTouchMarket: (a) => client.fetchTouchMarket(a),
    createTouchMarket: async ({ priceUpdateBase64, priceAccount, ...p }) => {
      // On-chain fallback: the sponsored feed account is already posted and verified, so pass it straight in.
      if (priceAccount) return client.createTouchMarket({ ...p, priceUpdate: new PublicKey(priceAccount) });
      const { touchMarket, pmMarket } = await postAndCreateTouchMarketNode(client, p, priceUpdateBase64);
      return { touchMarket, pmMarket };
    },
    resolve: (a) => client.resolve(a),
    sweepFees: () => client.sweepFees(),
    feeBalanceUsd: async () => {
      const { collateralMint } = await client.fetchConfig();
      return usdcBalance(authorityUsdcAta(collateralMint, client.programId));
    },
    walletSolBalance: async () => (await client.connection.getBalance(client.wallet.publicKey, "confirmed")) / 1e9,
    walletUsdcBalance: async () => {
      const { collateralMint } = await client.fetchConfig();
      return usdcBalance(getAssociatedTokenAddressSync(collateralMint, client.wallet.publicKey));
    },
    depositLiquidity: async (pmMarket, usdc) => {
      const pm = await client.pm();
      const { collateralMint } = await client.fetchConfig();
      const ix = await pm.ix.depositLiquidity({
        signer: client.wallet.publicKey,
        market: pmMarket,
        amount: Math.floor(usdc * USDC_UNIT),
        collateralMint,
      });
      return client.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: CU_DEPOSIT }), ix]);
    },
    fetchVault: async () => {
      const v = await client.fetchVault();
      const info = await client.connection.getAccountInfo(vaultPda(client.programId), "confirmed");
      return { ...v, activeAllocations: info ? decodeVault(info.data).activeAllocations : undefined };
    },
    fetchRisk: async () => {
      const r = await client.fetchRisk();
      return r && { reserveBps: r.reserveBps, maxAllocationBps: r.maxAllocationBps };
    },
    reserveUsd: async () => (await client.fetchVault()).reserveUsd,
    fetchDelegatedHolders: (pm) => client.fetchDelegatedHolders({ pmMarket: pm.toBase58() }),
    payout: (pm, tokens, holder) => client.payout({ pmMarket: pm.toBase58() }, tokens, holder),
    fetchUncollectedPayouts: () => client.fetchUncollectedPayouts(),
    collectPayout: (pm) => client.collectPayout(pm),
    startEpoch: () => client.startEpoch(),
    allocate: (m, usdc) => client.allocate(m, usdc),
    settle: (m) => client.settle(m),
    endEpoch: () => client.endEpoch(),
    fetchPlans: () => fetchPlans(client),
    renewPlan: async (plan, market, priceUpdateBase64) => {
      const size = await sizeRenewal(client, plan, market);
      if (!size) return null;
      const pm = new PublicKey(market.pmMarket);
      // "push:<account>" (HW02's sponsored push-feed fallback): the price is already on chain.
      if (priceUpdateBase64.startsWith("push:")) {
        const sig = await renewCover(client, plan, pm, size.amountIn, new PublicKey(priceUpdateBase64.slice(5)));
        return { premiumUsd: Number(size.amountIn) / USDC_UNIT, signatures: [sig] };
      }
      const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver");
      const signatures = await postAndRenewCover(PythSolanaReceiver, client, plan, pm, size.amountIn, priceUpdateBase64);
      return { premiumUsd: Number(size.amountIn) / USDC_UNIT, signatures };
    },
    fetchPlanHoldings: (plan, markets) => fetchPlanHoldings(client, new PublicKey(plan.address), markets),
    payoutPlan: (plan, pm, tokens) => payoutPlan(client, plan, pm, BigInt(Math.round(tokens * USDC_UNIT))),
    // The SDK has no allocation read, so decode the `["alloc", pm_market]` PDA here.
    fetchAllocation: async (pmMarket) => {
      const info = await client.connection.getAccountInfo(allocationPda(pmMarket, client.programId), "confirmed");
      return info ? { settled: decodeAllocation(info.data).settled } : null;
    },
  };
}
