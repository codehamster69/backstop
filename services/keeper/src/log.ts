import type { Logger } from "./types.js";

/** One JSON object per line, easy to grep in cron logs. */
export const consoleLogger: Logger = {
  info: (m, x) => console.log(JSON.stringify({ level: "info", t: new Date().toISOString(), msg: m, ...x })),
  warn: (m, x) => console.warn(JSON.stringify({ level: "warn", t: new Date().toISOString(), msg: m, ...x })),
  error: (m, x) => console.error(JSON.stringify({ level: "error", t: new Date().toISOString(), msg: m, ...x })),
};
