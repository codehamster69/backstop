import type { Asset, PerpPosition } from "@backstop/core";

export type { Asset, PerpPosition };

export interface GetPerpPositionsOptions {
  rpcUrl: string;
  /** Injectable for tests; defaults to global fetch. */
  fetch?: typeof fetch;
}
