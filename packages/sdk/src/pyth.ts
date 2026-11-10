import type { PublicKey } from "@solana/web3.js";
import type { BackstopClient } from "./client";

/**
 * Posts a Hermes price update (base64, as returned by Hermes `/v2/updates/price/...` with
 * `encoding=base64`) to the Pyth receiver and calls `record_touch` against the posted account, in
 * one batch of transactions signed by the client's wallet. The update is posted with full
 * verification, which `record_touch` requires.
 *
 * Returns the transaction signatures in send order.
 */
export async function postAndRecordTouch(
  client: BackstopClient,
  touchMarket: PublicKey,
  hermesUpdateBase64: string | string[],
): Promise<string[]> {
  // Loaded lazily: the receiver SDK is heavy and its ESM build does not load under raw Node ESM.
  const { PythSolanaReceiver } = await import("@pythnetwork/pyth-solana-receiver");
  const updates = Array.isArray(hermesUpdateBase64) ? hermesUpdateBase64 : [hermesUpdateBase64];
  const feedId = `0x${Buffer.from((await client.fetchTouchMarket(touchMarket)).feedId).toString("hex")}`;
  const receiver = new PythSolanaReceiver({ connection: client.connection, wallet: client.wallet as never });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates(updates);
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount) => {
    const priceUpdate = getPriceUpdateAccount(feedId);
    return [{ instruction: await client.recordTouchInstruction(touchMarket, priceUpdate), signers: [] }];
  });
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  return receiver.provider.sendAll(txs, { skipPreflight: false });
}

