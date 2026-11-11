import { describe, expect, it } from "vitest";
import { claimMemo, decide, parseClaim, waitText, type Claim } from "./faucet";

const NOW = 1_800_000_000;
const W1 = "6YXxFLc8axoKyoC81rBBAYsCEAiKWaPU6hjgSZ5NXjC9";
const W2 = "DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE";
const claim = (wallet: string, ip: string, ago: number): Claim => ({ wallet, ip, time: NOW - ago });
const limits = { perWallet: 1, perIp: 2, daily: 3 };

describe("faucet rules", () => {
  it("lets a fresh wallet claim", () => {
    expect(decide(NOW, W1, "aa", [], limits).ok).toBe(true);
  });

  it("refuses a second claim from the same wallet and says when it is free again", () => {
    const d = decide(NOW, W1, "bb", [claim(W1, "aa", 3600)], limits);
    expect(d).toMatchObject({ ok: false, reason: "wallet", retryAt: NOW - 3600 + 86400 });
  });

  it("lets the wallet claim again after 24 hours", () => {
    expect(decide(NOW, W1, "aa", [claim(W1, "aa", 86400 + 1)], limits).ok).toBe(true);
  });

  it("limits each network", () => {
    const h = [claim("x1", "aa", 100), claim("x2", "aa", 200)];
    expect(decide(NOW, W1, "aa", h, limits)).toMatchObject({ ok: false, reason: "ip" });
    expect(decide(NOW, W1, "zz", h, limits).ok).toBe(true);
  });

  it("enforces the daily total cap", () => {
    const h = [claim("x1", "a1", 100), claim("x2", "a2", 200), claim("x3", "a3", 300)];
    const d = decide(NOW, W2, "a4", h, limits);
    expect(d).toMatchObject({ ok: false, reason: "daily", retryAt: NOW - 300 + 86400 });
  });

  it("parses memos the RPC returns and ignores everything else", () => {
    const memo = `[80] ${claimMemo("0a1b2c3d4e", W1)}`;
    expect(parseClaim(memo, NOW)).toEqual({ time: NOW, ip: "0a1b2c3d4e", wallet: W1 });
    expect(parseClaim("hello", NOW)).toBeNull();
    expect(parseClaim(null, NOW)).toBeNull();
  });

  it("words the wait", () => {
    expect(waitText(30)).toBe("1 minute");
    expect(waitText(3 * 3600)).toBe("3 hours");
  });
});
