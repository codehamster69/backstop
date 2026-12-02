import { describe, expect, it, vi } from "vitest";
import { TelegramFeed, feedFromEnv, formatEvent } from "./feed.js";
import { publishFeed } from "./jobs/publishFeed.js";
import { payoutTouched } from "./jobs/payout.js";
import { NOW, market, mockDeps, newKey } from "./testkit.js";

describe("feed formatting", () => {
  it("touch", () => {
    const t = formatEvent({ kind: "touch", asset: "SOL", direction: "down", barrier: 140, price: 139.8, signature: "SIG", market: "M" });
    expect(t).toBe("SOL fell to the $140 line (139.8): the touch is recorded on chain. https://explorer.solana.com/tx/SIG?cluster=devnet");
  });
  it("payout with seconds", () => {
    expect(formatEvent({ kind: "payout", asset: "BTC", barrier: 90000, usdc: 25, seconds: 12.4, signature: "S", market: "M" })).toContain(
      "$25 paid to a cover holder on the $90,000 BTC line 12 seconds after the touch.",
    );
  });
  it("resolved yes and no", () => {
    expect(formatEvent({ kind: "resolved", asset: "ETH", direction: "up", barrier: 4000, touched: true, market: "M" })).toContain("resolved YES");
    expect(formatEvent({ kind: "resolved", asset: "ETH", direction: "up", barrier: 4000, touched: false, market: "M" })).toContain("resolved NO");
  });
});

describe("telegram sender", () => {
  it("posts to sendMessage and never throws", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    await new TelegramFeed("TOK", "@chan", log, "devnet", f as never).post({ kind: "resolved", asset: "SOL", direction: "down", barrier: 1, touched: false, market: "M" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.telegram.org/botTOK/sendMessage");
    expect(JSON.parse(init.body as string).chat_id).toBe("@chan");
    const bad = vi.fn(async () => {
      throw new Error("down");
    });
    await expect(new TelegramFeed("T", "@c", log, "devnet", bad as never).post({ kind: "resolved", asset: "SOL", direction: "down", barrier: 1, touched: true, market: "M" })).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalled();
  });
  it("is off without env", () => {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    expect(feedFromEnv({}, log)).toBeNull();
    expect(feedFromEnv({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_FEED_CHANNEL: "@c" }, log)).not.toBeNull();
  });
});

describe("publishFeed job", () => {
  it("announces a fresh touch once, skips old ones, announces resolution only after priming", async () => {
    const fresh = market({ touched: true, touchTime: NOW - 30, touchPrice: 139 });
    const old = market({ touched: true, touchTime: NOW - 5000 });
    const done = market({ touched: true, resolved: true, touchTime: NOW - 9000 });
    const m = mockDeps({ markets: [fresh, old, done] });
    const post = vi.fn(async () => {});
    m.deps.feed = { post };
    await publishFeed(m.deps);
    await publishFeed(m.deps);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toMatchObject({ kind: "touch", market: fresh.address });
    const next = m.markets.find((x) => x.address === fresh.address)!;
    next.resolved = true;
    await publishFeed(m.deps);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]![0]).toMatchObject({ kind: "resolved", touched: true });
  });
  it("does nothing without a feed", async () => {
    const m = mockDeps({ markets: [market({ touched: true, touchTime: NOW })] });
    expect((await publishFeed(m.deps)).done).toBe(0);
  });
});

describe("payout posts to the feed", () => {
  it("reports seconds from touch to payout", async () => {
    const m = mockDeps({ markets: [market({ touched: true, touchTime: NOW - 7 })] });
    m.client.fetchDelegatedHolders!.mockResolvedValue([{ owner: newKey(), tokens: 10 }]);
    const post = vi.fn(async () => {});
    m.deps.feed = { post };
    await payoutTouched(m.deps);
    expect(post.mock.calls[0]![0]).toMatchObject({ kind: "payout", usdc: 10, seconds: 7, signature: "sig-payout" });
  });
});
