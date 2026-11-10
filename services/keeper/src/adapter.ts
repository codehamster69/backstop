import { ComputeBudgetProgram, type PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { authorityUsdcAta, type BackstopClient } from "@backstop/sdk";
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
    createTouchMarket: (p) => client.createTouchMarket(p),
    resolve: (a) => client.resolve(a),
    sweepFees: () => client.sweepFees(),
    feeBalanceUsd: async () => {
      const { collateralMint } = await client.fetchConfig();
      return usdcBalance(authorityUsdcAta(collateralMint, client.programId));
    },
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
    fetchVault: () => client.fetchVault(),
    startEpoch: () => client.startEpoch(),
    allocate: (m, usdc) => client.allocate(m, usdc),
    settle: (m) => client.settle(m),
    endEpoch: () => client.endEpoch(),
    // SPEC section 6 has no allocation read. If SDK part 2 adds one, it is picked up here.
    fetchAllocation: (client as unknown as { fetchAllocation?: KeeperClient["fetchAllocation"] }).fetchAllocation?.bind(client),
  };
}
