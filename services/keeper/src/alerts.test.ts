import { generateKeyPairSync, sign } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { AlertStore } from "./alerts/store.js";
import { AlertsService } from "./alerts/service.js";
import { handleAlertRequest, signedText, type Action } from "./alerts/link.js";
import { distancePct, expiringMsg, nearMsg, paidMsg, touchedMsg } from "./alerts/messages.js";
import { sendAlerts } from "./jobs/alerts.js";
import { payoutTouched } from "./jobs/payout.js";
import { NOW, market, mockDeps, newKey } from "./testkit.js";

function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const address = new PublicKey(raw).toBase58();
  const req = (action: Action, nonce = "abcd1234efgh", nearPct = 2, ts = NOW) => ({
    wallet: address,
    action,
    nonce,
    nearPct,
    ts,
    signature: sign(null, Buffer.from(signedText({ action, nonce, nearPct, ts })), privateKey).toString("base64"),
  });
  return { address, req };
}

describe("message formatting", () => {
  it("near, touched, paid, expiring", () => {
    const c = { asset: "SOL" as const, direction: "down" as const, barrier: 140, tokens: 50, market: "M" };
    expect(nearMsg(c, 142.5, 1.754)).toBe("SOL is 1.8% from your $140 line (now $142.5). Your $50 cover pays if it falls to $140.");
    expect(touchedMsg(c)).toContain("Your SOL $140 line was touched. Your $50 cover pays out.");
    expect(paidMsg({ asset: "SOL", barrier: 140, usdc: 50, seconds: 9.2, signature: "S" })).toBe(
      "You were paid $50 on your SOL $140 line 9 seconds after the touch. https://explorer.solana.com/tx/S?cluster=devnet",
    );
    expect(expiringMsg(c, 5.6)).toContain("in about 6 hours");
  });
  it("distance by direction", () => {
    expect(distancePct("down", 140, 150)).toBeCloseTo(6.67, 1);
    expect(distancePct("up", 160, 150)).toBeCloseTo(6.67, 1);
    expect(distancePct("down", 140, 139)).toBeLessThan(0);
  });
});

describe("link flow", () => {
  it("signed link, then /start binds the chat", async () => {
    const store = new AlertStore();
    const w = wallet();
    const out = handleAlertRequest(store, w.req("link"), NOW, "botty");
    expect(out.status).toBe(200);
    expect(out.body.link).toBe("https://t.me/botty?start=abcd1234efgh");
    const sent: string[] = [];
    const f = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("getUpdates")) return new Response(JSON.stringify({ ok: true, result: [{ update_id: 7, message: { chat: { id: 55, type: "private" }, text: "/start abcd1234efgh" } }] }));
      sent.push(JSON.parse(init.body as string).text);
      return new Response(JSON.stringify({ ok: true }));
    });
    const svc = new AlertsService(store, "T", "botty", { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, "devnet", f as never);
    await svc.poll(NOW);
    expect(store.get(w.address)).toMatchObject({ chatId: 55, nearPct: 2 });
    expect(store.offset).toBe(7);
    expect(sent[0]).toContain("Linked.");
    await svc.poll(NOW); // same update would be skipped by offset; here it just reuses the used nonce
    expect(sent.at(-1)).toContain("expired or was already used");
  });
  it("rejects a bad signature, wrong wallet, stale time, and an unknown action", () => {
    const store = new AlertStore();
    const a = wallet();
    const b = wallet();
    expect(handleAlertRequest(store, { ...a.req("link"), wallet: b.address }, NOW, "x").status).toBe(401);
    expect(handleAlertRequest(store, { ...a.req("link"), nearPct: 5 }, NOW, "x").status).toBe(401); // signed 2, sent 5
    expect(handleAlertRequest(store, a.req("link", "abcd1234efgh", 2, NOW - 5000), NOW, "x").status).toBe(400);
    expect(handleAlertRequest(store, { ...a.req("link"), action: "evil" as never }, NOW, "x").status).toBe(400);
  });
  it("prefs and unlink need a link and a signature", () => {
    const store = new AlertStore();
    const w = wallet();
    expect(handleAlertRequest(store, w.req("prefs"), NOW, "x").status).toBe(404);
    handleAlertRequest(store, w.req("link"), NOW, "x");
    store.consume("abcd1234efgh", 9, NOW);
    expect(handleAlertRequest(store, w.req("prefs", "zzzz1111yyyy", 4), NOW, "x").body).toMatchObject({ linked: true, nearPct: 4 });
    expect(store.get(w.address)!.nearPct).toBe(4);
    expect(handleAlertRequest(store, w.req("unlink", "qqqq1111wwww"), NOW, "x").body).toEqual({ linked: false });
    expect(store.get(w.address)).toBeUndefined();
  });
  it("pending links expire", () => {
    const store = new AlertStore();
    store.addPending("n1", { wallet: "W", nearPct: 2, exp: NOW + 10 }, NOW);
    expect(store.consume("n1", 1, NOW + 11)).toBeNull();
  });
});

describe("sendAlerts job", () => {
  function setup(m: ReturnType<typeof market>, spot: number) {
    const mocks = mockDeps({ markets: [m], spot });
    const owner = newKey().toBase58();
    const store = new AlertStore();
    store.addPending("nn", { wallet: owner, nearPct: 2, exp: NOW + 100 }, NOW);
    store.consume("nn", 77, NOW);
    const send = vi.fn(async () => true);
    const svc = new AlertsService(store, "T", "b", mocks.deps.log, "devnet", (async () => new Response(JSON.stringify({ ok: true, result: [] }))) as never);
    svc.send = send;
    mocks.deps.alerts = svc;
    mocks.client.fetchCovers = vi.fn(async () => [{ market: mocks.markets[0]!, tokens: 40 }]);
    (mocks.deps.client as never as { fetchCovers: unknown }).fetchCovers = mocks.client.fetchCovers;
    return { mocks, send, owner };
  }
  it("near the line once, then touched once", async () => {
    const m = market({ barrier: 140, direction: "down", endTs: NOW + 20 * 3600 });
    const { mocks, send } = setup(m, 142);
    await sendAlerts(mocks.deps);
    await sendAlerts(mocks.deps);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toContain("from your $140 line");
    mocks.markets[0]!.touched = true;
    await sendAlerts(mocks.deps);
    await sendAlerts(mocks.deps);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![1]).toContain("was touched");
  });
  it("silent when far from the line, alerts for expiry", async () => {
    const m = market({ barrier: 140, direction: "down", endTs: NOW + 3 * 3600 });
    const { mocks, send } = setup(m, 150);
    await sendAlerts(mocks.deps);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toContain("expires in about 3 hours");
  });
  it("does nothing when nobody is linked", async () => {
    const mocks = mockDeps({ markets: [market()] });
    mocks.deps.alerts = new AlertsService(new AlertStore(), "T", "b", mocks.deps.log, "devnet", (async () => new Response(JSON.stringify({ ok: true, result: [] }))) as never);
    expect((await sendAlerts(mocks.deps)).done).toBe(0);
  });
});

describe("paid alert from the payout job", () => {
  it("messages the linked holder", async () => {
    const holder = newKey();
    const mocks = mockDeps({ markets: [market({ touched: true, touchTime: NOW - 4 })] });
    mocks.client.fetchDelegatedHolders!.mockResolvedValue([{ owner: holder, tokens: 12 }]);
    const store = new AlertStore();
    store.addPending("nn", { wallet: holder.toBase58(), nearPct: 2, exp: NOW + 100 }, NOW);
    store.consume("nn", 5, NOW);
    const svc = new AlertsService(store, "T", "b", mocks.deps.log, "devnet", (async () => new Response("{}")) as never);
    const send = vi.fn(async () => true);
    svc.send = send;
    mocks.deps.alerts = svc;
    await payoutTouched(mocks.deps);
    expect(send).toHaveBeenCalledWith(5, expect.stringContaining("You were paid $12"));
  });
});
