/** "14m ago", "3h ago", "2d ago". Under a minute reads "just now". */
export function timeAgo(ts: number, nowSec: number): string {
  const s = Math.max(0, nowSec - ts);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 60) return `${Math.floor(s / 86400)}d ago`;
  return `${Math.floor(s / (86400 * 30))}mo ago`;
}

/** 2026-11-11 13:51:49 UTC, for the hover title. */
export function utcStamp(ts: number): string {
  const iso = new Date(ts * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}
