import { createRequire } from "node:module";
import type { PublicKey } from "@solana/web3.js";
import { createTouchMarketPush, isPush, recordTouchPush } from "./push.js";
import { runPostAndCreate, type BackstopClient, type CreateTouchMarketParams } from "@backstop/sdk";

/**
 * Same as the SDK's `postAndRecordTouch`, but loads the Pyth receiver SDK with `require`.
 * Its ESM build (and so a native `import()` from the SDK bundle, even the CJS one) fails under raw
 * Node ESM (extensionless `jito-ts` import); its CJS build loads fine. Posts the Hermes update with
 * full verification and calls `record_touch`, returning the signatures in send order.
 */
export async function postAndRecordTouchNode(
  client: BackstopClient,
  touchMarket: PublicKey,
  updatesBase64: string[],
): Promise<string[]> {
  if (isPush(updatesBase64[0]!)) return recordTouchPush(client, touchMarket, updatesBase64[0]!);
  const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver");
  const feedId = `0x${Buffer.from((await client.fetchTouchMarket(touchMarket)).feedId).toString("hex")}`;
  const receiver = new PythSolanaReceiver({ connection: client.connection, wallet: client.wallet as never });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates(updatesBase64);
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount: (id: string) => PublicKey) => [
    { instruction: await client.recordTouchInstruction(touchMarket, getPriceUpdateAccount(feedId)), signers: [] },
  ]);
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  return receiver.provider.sendAll(txs, { skipPreflight: false });
}

/** `postAndCreateTouchMarket` from the SDK, with the receiver loaded through `require` (see above). */
export async function postAndCreateTouchMarketNode(
  client: BackstopClient,
  params: Omit<CreateTouchMarketParams, "priceUpdate">,
  updateBase64: string,
): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey; signatures: string[] }> {
  if (isPush(updateBase64)) return createTouchMarketPush(client, params, updateBase64);
  const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver");
  return runPostAndCreate(PythSolanaReceiver, client, params, updateBase64);
}
