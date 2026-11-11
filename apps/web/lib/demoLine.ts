import type { TouchMarketView } from "@backstop/core";

/** A demo line is a short SOL "down" market that ends off the 08:00 UTC grid (the keeper's DEMO_LINE_MINUTES job lists them). */
export const isDemoLine = (m: Pick<TouchMarketView, "asset" | "direction" | "endTs">) => m.asset === "SOL" && m.direction === "down" && m.endTs % 86_400 !== 8 * 3600;
