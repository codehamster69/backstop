import { describe, expect, it } from "vitest";
import { getMultipleChunked } from "./client";

describe("getMultipleChunked", () => {
  it("splits into batches of 100 and keeps order", async () => {
    const calls: number[] = [];
    const conn = {
      getMultipleAccountsInfo: async (keys: unknown[]) => {
        calls.push(keys.length);
        return keys.map((k) => ({ k }) as never);
      },
    };
    const keys = Array.from({ length: 250 }, (_, i) => i) as never[];
    const out = await getMultipleChunked(conn, keys);
    expect(calls).toEqual([100, 100, 50]);
    expect(out.map((o) => (o as never as { k: number }).k)).toEqual(keys);
  });
});
