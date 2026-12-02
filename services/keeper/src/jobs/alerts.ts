import type { Asset, JobResult, KeeperDeps, PriceUpdate } from "../types.js";
import { guarded, newResult, pk } from "../util.js";
import { distancePct, expiringMsg, nearMsg, touchedMsg } from "../alerts/messages.js";

/** Tell the holder about an expiring cover once it is this close to the end. */
export const EXPIRY_ALERT_SECS = 6 * 3600;

/**
 * alerts: answer the bot's commands, then for every linked wallet send "near the line", "touched" and
 * "expires soon" once per cover. "Paid" is sent from payoutTouched, where the signature is known.
 */
export async function sendAlerts(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("sendAlerts");
  const svc = deps.alerts;
  if (!svc) return res;
  const now = deps.now();
  await guarded(deps, res, "poll bot", undefined, () => svc.poll(now));
  const linked = svc.store.all();
  if (linked.length === 0 || !deps.client.fetchCovers) return res;

  const prices = new Map<Asset, PriceUpdate | null>();
  const spot = async (a: Asset) => {
    if (!prices.has(a)) prices.set(a, (await guarded(deps, res, `fetch ${a} price`, undefined, () => deps.prices.latest(a))) ?? null);
    return prices.get(a) ?? null;
  };
  for (const [wallet, link] of linked) {
    await guarded(deps, res, "alerts for wallet", wallet, async () => {
      for (const c of await deps.client.fetchCovers!(pk(wallet))) {
        const m = c.market;
        const info = { asset: m.asset, direction: m.direction, barrier: m.barrier, tokens: c.tokens, market: m.address };
        const key = `${wallet}:${m.address}`;
        if (m.resolved) continue;
        if (m.touched) {
          if (svc.store.once(`touched:${key}`, now) && (await svc.notify(wallet, touchedMsg(info, svc.cluster)))) res.done++;
          continue;
        }
        const left = m.endTs - now;
        if (left <= 0) continue;
        const px = await spot(m.asset);
        if (px) {
          const d = distancePct(m.direction, m.barrier, px.price);
          if (d >= 0 && d <= link.nearPct && svc.store.once(`near:${key}`, now) && (await svc.notify(wallet, nearMsg(info, px.price, d)))) res.done++;
        }
        if (left <= EXPIRY_ALERT_SECS && svc.store.once(`expiring:${key}`, now) && (await svc.notify(wallet, expiringMsg(info, left / 3600)))) res.done++;
      }
    });
  }
  return res;
}
