import { base58Decode, base58Encode } from "./base58";
import { PositionsError } from "./errors";
import {
  JUPITER_PERPS_PROGRAM,
  POSITION_DISCRIMINATOR,
  buildPosition,
  decodeCustody,
  decodePosition,
  type DecodedCustody,
} from "./layout";
import { b64ToBytes, createRpc } from "./rpc";
import type { GetPerpPositionsOptions, PerpPosition } from "./types";

export { PositionsError, type PositionsErrorCode } from "./errors";
export type { Asset, GetPerpPositionsOptions, PerpPosition } from "./types";
export { buildPosition, decodeCustody, decodePosition, JUPITER_PERPS_PROGRAM } from "./layout";

interface ProgramAccount {
  pubkey: string;
  account: { data: [string, string] };
}
interface MultipleAccounts {
  value: ({ data: [string, string] } | null)[];
}

/**
 * Open Jupiter Perps positions (SOL, BTC, ETH) of any mainnet wallet.
 * Read only: issues getProgramAccounts and getMultipleAccounts, nothing else.
 */
export async function getPerpPositions(wallet: string, opts: GetPerpPositionsOptions): Promise<PerpPosition[]> {
  let ownerBytes: Uint8Array;
  try {
    ownerBytes = base58Decode(wallet);
  } catch (cause) {
    throw new PositionsError("INVALID_WALLET", "wallet is not valid base58", { cause });
  }
  if (ownerBytes.length !== 32) throw new PositionsError("INVALID_WALLET", "wallet must decode to 32 bytes");

  const rpc = createRpc(opts.rpcUrl, opts.fetch);
  const accounts = await rpc.call<ProgramAccount[]>("getProgramAccounts", [
    JUPITER_PERPS_PROGRAM,
    {
      encoding: "base64",
      filters: [
        { memcmp: { offset: 0, bytes: base58Encode(POSITION_DISCRIMINATOR) } },
        { memcmp: { offset: 8, bytes: wallet } },
      ],
    },
  ]);

  const decoded = accounts
    .map((a) => decodePosition(b64ToBytes(a.account.data[0])))
    .filter((p) => p.sizeUsd > 0n);
  if (decoded.length === 0) return [];

  const keys = [...new Set(decoded.flatMap((p) => [p.custody, p.collateralCustody]))];
  const custodyRes = await rpc.call<MultipleAccounts>("getMultipleAccounts", [keys, { encoding: "base64" }]);
  const custodies = new Map<string, DecodedCustody>();
  keys.forEach((key, i) => {
    const acc = custodyRes.value[i];
    if (!acc) throw new PositionsError("RPC_FAILED", `custody account ${key} not found`);
    custodies.set(key, decodeCustody(b64ToBytes(acc.data[0])));
  });

  const out: PerpPosition[] = [];
  for (const p of decoded) {
    const built = buildPosition(p, custodies.get(p.custody)!, custodies.get(p.collateralCustody)!);
    if (built) out.push(built);
  }
  return out;
}
