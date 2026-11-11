import type { PublicKey } from "@solana/web3.js";
import { feedIdFor } from "./constants";
import type { BackstopClient } from "./client";
import type { CreateTouchMarketParams } from "./types";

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


/**
 * Posts a Hermes price update and creates a touch market against it, signed by the client's wallet.
 * `create_touch_market` needs a posted `PriceUpdateV2` that is fully verified and at most 120 s old, so
 * fetch the update right before calling. Returns the market addresses and the signatures in send order.
 */
export async function postAndCreateTouchMarket(
  client: BackstopClient,
  params: Omit<CreateTouchMarketParams, "priceUpdate">,
  hermesUpdateBase64: string,
): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey; signatures: string[] }> {
  const { PythSolanaReceiver } = await import("@pythnetwork/pyth-solana-receiver");
  return runPostAndCreate(PythSolanaReceiver, client, params, hermesUpdateBase64);
}

/** Shared body, so a Node caller that must load the receiver with `require` can pass its own class. */
export async function runPostAndCreate(
  PythSolanaReceiver: new (cfg: any) => any,
  client: BackstopClient,
  params: Omit<CreateTouchMarketParams, "priceUpdate">,
  hermesUpdateBase64: string,
): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey; signatures: string[] }> {
  const feedId = `0x${Buffer.from(feedIdFor(params.asset)).toString("hex")}`;
  const receiver = new PythSolanaReceiver({ connection: client.connection, wallet: client.wallet as never });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates([hermesUpdateBase64]);
  let created: { touchMarket: PublicKey; pmMarket: PublicKey } | undefined;
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount: (id: string) => PublicKey) => {
    const r = await client.createTouchMarketInstruction({ ...params, priceUpdate: getPriceUpdateAccount(feedId) });
    created = { touchMarket: r.touchMarket, pmMarket: r.pmMarket };
    return [{ instruction: r.instruction, signers: [], computeUnits: 600_000 }];
  });
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  const signatures: string[] = await receiver.provider.sendAll(txs, { skipPreflight: false });
  if (!created) throw new Error("create_touch_market instruction was not built");
  return { ...created, signatures };
}
