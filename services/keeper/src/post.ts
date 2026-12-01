import { createRequire } from "node:module";
import { PublicKey } from "@solana/web3.js";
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
  account?: string,
): Promise<string[]> {
  // On-chain fallback: the sponsored feed account is already posted, so record against it directly.
  if (account) {
    const ix = await client.recordTouchInstruction(touchMarket, new PublicKey(account));
    return [await client.sendTx([ix])];
  }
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
  const { PythSolanaReceiver } = createRequire(import.meta.url)("@pythnetwork/pyth-solana-receiver");
  return runPostAndCreate(PythSolanaReceiver, client, params, updateBase64);
}
