import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode } from "./base58";
import { PositionsError, buildPosition, decodeCustody, decodePosition, getPerpPositions } from "./index";

interface Fixture {
  positions: { wallet: string; pubkey: string; data: string; expected: Record<string, string> }[];
  custodies: Record<string, string>;
}
const fx = JSON.parse(readFileSync(new URL("../fixtures/jupiter-positions.json", import.meta.url), "utf8")) as Fixture;
const bytes = (b64: string) => Uint8Array.from(Buffer.from(b64, "base64"));

function build(p: Fixture["positions"][number]) {
  const dec = decodePosition(bytes(p.data));
  const built = buildPosition(
    dec,
    decodeCustody(bytes(fx.custodies[dec.custody]!)),
    decodeCustody(bytes(fx.custodies[dec.collateralCustody]!)),
  );
  return built!;
}
const within = (actual: number, expected: number, tol: number) =>
  expect(Math.abs(actual - expected) / expected).toBeLessThan(tol);

describe("decode real Jupiter Perps accounts", () => {
  for (const p of fx.positions) {
    const e = p.expected;
    it(`${e.side} ${p.pubkey.slice(0, 6)} matches Jupiter's API`, () => {
      const got = build(p);
      expect(got.venue).toBe("jupiter");
      expect(got.side).toBe(e.side);
      within(got.entryPrice, Number(e.entryPrice), 0.005);
      within(got.sizeUsd, Number(e.size), 0.005);
      within(got.collateralUsd, Number(e.collateral), 0.005);
      within(got.liqPrice, Number(e.liquidationPrice), 0.01);
      within(got.leverage, Number(e.leverage), 0.01);
    });
  }
  it("covers a long and a short, and SOL and BTC", () => {
    const got = fx.positions.map(build);
    expect(got.map((g) => g.side)).toEqual(expect.arrayContaining(["long", "short"]));
    expect(got.map((g) => g.asset)).toEqual(expect.arrayContaining(["SOL", "BTC"]));
  });
  it("rejects bytes that are not a Position", () => {
    expect(() => decodePosition(new Uint8Array(216))).toThrow(PositionsError);
  });
});

describe("getPerpPositions", () => {
  const wallet = fx.positions[0]!.wallet;
  const jsonRes = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));

  it("returns positions via filtered RPC calls", async () => {
    const p = fx.positions[0]!;
    const dec = decodePosition(bytes(p.data));
    const calls: { method: string; params: unknown[] }[] = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      calls.push(body);
      if (body.method === "getProgramAccounts") return jsonRes([{ pubkey: p.pubkey, account: { data: [p.data, "base64"] } }]);
      const keys = body.params[0] as string[];
      return jsonRes({ value: keys.map((k) => ({ data: [fx.custodies[k], "base64"] })) });
    }) as unknown as typeof fetch;
    const res = await getPerpPositions(wallet, { rpcUrl: "http://x", fetch: fakeFetch });
    expect(res).toHaveLength(1);
    expect(res[0]!.asset).toBe("SOL");
    expect(dec.side).toBe("long");
    const filters = (calls[0]!.params[1] as { filters: { memcmp: { offset: number; bytes: string } }[] }).filters;
    expect(filters[1]!.memcmp).toEqual({ offset: 8, bytes: wallet });
    expect(calls.map((c) => c.method)).toEqual(["getProgramAccounts", "getMultipleAccounts"]);
  });

  it("returns [] for a wallet with no positions", async () => {
    const f = (async () => jsonRes([])) as unknown as typeof fetch;
    expect(await getPerpPositions(wallet, { rpcUrl: "http://x", fetch: f })).toEqual([]);
  });

  it("throws a typed error on RPC failure", async () => {
    const down = (async () => {
      throw new Error("boom");
    }) as unknown as typeof fetch;
    await expect(getPerpPositions(wallet, { rpcUrl: "http://x", fetch: down })).rejects.toMatchObject({ code: "RPC_FAILED" });
    const http500 = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
    await expect(getPerpPositions(wallet, { rpcUrl: "http://x", fetch: http500 })).rejects.toBeInstanceOf(PositionsError);
  });

  it("rejects an invalid wallet", async () => {
    await expect(getPerpPositions("not-a-wallet!", { rpcUrl: "http://x" })).rejects.toMatchObject({ code: "INVALID_WALLET" });
  });
});

describe("base58", () => {
  it("round trips", () => {
    const k = fx.positions[0]!.wallet;
    expect(base58Encode(base58Decode(k))).toBe(k);
  });
});
