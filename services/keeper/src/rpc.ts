/**
 * RPC failover (HW02). The keeper takes an ordered list of RPC URLs (`RPC_URLS`). Every JSON-RPC
 * request goes to the current endpoint; on 429, 5xx, a network error or a timeout it moves to the
 * next one and retries the same request there. After `primaryRetrySecs` on a fallback it tries
 * the first URL again, so a short outage of the primary does not leave the keeper on the public RPC.
 *
 * Plugged into `@solana/web3.js` through `ConnectionConfig.fetch`, so every caller of the
 * connection (SDK, pm-AMM SDK, Pyth receiver) gets it without changes.
 */

type Fetch = typeof fetch;

export interface RpcState {
  urls: string[];
  /** `${index}:${method}` pairs an endpoint refused (see METHOD_UNSUPPORTED); those skip it. */
  unsupported: Set<string>;
  /** Index of the endpoint requests go to now. */
  current: number;
  /** Number of switches since start. */
  failovers: number;
  lastSwitch: { at: number; from: string; to: string; reason: string } | null;
}

export interface RpcFailoverOptions {
  timeoutMs?: number;
  primaryRetrySecs?: number;
  now?: () => number;
  onSwitch?: (s: { from: string; to: string; reason: string }) => void;
  fetchFn?: Fetch;
}

/** Host only, never the query string (API keys live there). */
export function rpcLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

const RETRYABLE = (status: number) => status === 429 || status >= 500;

/**
 * JSON-RPC errors that mean "this endpoint will not serve this method", not "the request is wrong":
 * OrbitFlare's free plan aborts every token-account scan (`getProgramAccounts` on the Token program,
 * `getTokenLargestAccounts`) with -32012 "scan aborted" inside an HTTP 200. These route that method
 * to the next endpoint without moving the other methods off the primary.
 */
const METHOD_UNSUPPORTED = new Set([-32012, -32010, -32601]);

/** Account scans can legitimately take tens of seconds on a public RPC. */
const SLOW_METHODS = new Set(["getProgramAccounts", "getTokenLargestAccounts", "getSignaturesForAddress"]);

function methodOf(init?: RequestInit): string {
  try {
    const body = JSON.parse(String(init?.body ?? ""));
    return String((Array.isArray(body) ? body[0] : body)?.method ?? "");
  } catch {
    return "";
  }
}

/**
 * Reads the body once and hands back a fresh, unread Response with the same content plus the JSON-RPC error
 * code, if any. The caller returns the new Response to web3.js, so nothing ever reads or clones the same body
 * twice (FN02: "Body is unusable: Body has already been read" came from the clone-and-read-both approach).
 */
async function inspect(res: Response): Promise<{ res: Response; code: number | null }> {
  const noBody = res.status === 204 || res.status === 205 || res.status === 304;
  const text = noBody ? "" : await res.text();
  const fresh = new Response(noBody ? null : text, { status: res.status, statusText: res.statusText, headers: res.headers });
  // Error bodies are tiny; do not parse large results.
  if (text.length > 4096) return { res: fresh, code: null };
  try {
    const j = JSON.parse(text);
    const code = (Array.isArray(j) ? j[0] : j)?.error?.code;
    return { res: fresh, code: typeof code === "number" && METHOD_UNSUPPORTED.has(code) ? code : null };
  } catch {
    return { res: fresh, code: null };
  }
}

export function rpcFailover(urls: string[], opts: RpcFailoverOptions = {}): { fetch: Fetch; state: RpcState } {
  if (urls.length === 0) throw new Error("RPC_URLS is empty");
  const f = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const primaryRetrySecs = opts.primaryRetrySecs ?? 300;
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const state: RpcState = { urls, unsupported: new Set(), current: 0, failovers: 0, lastSwitch: null };

  const switchTo = (next: number, reason: string) => {
    const from = rpcLabel(urls[state.current]!);
    const to = rpcLabel(urls[next]!);
    state.current = next;
    state.failovers++;
    state.lastSwitch = { at: now(), from, to, reason };
    opts.onSwitch?.({ from, to, reason });
  };

  const wrapped = (async (_input: unknown, init?: RequestInit) => {
    // Back to the primary once it has had time to recover.
    if (state.current !== 0 && state.lastSwitch && now() - state.lastSwitch.at >= primaryRetrySecs) {
      switchTo(0, "retry primary");
    }
    const method = methodOf(init);
    // Methods an endpoint refused go straight to the first endpoint that has not refused them.
    for (let k = 0; k < urls.length; k++) {
      const i = (state.current + k) % urls.length;
      if (state.unsupported.has(`${i}:${method}`)) continue;
      if (k > 0) return send(i, method, init);
      break;
    }
    let lastErr: unknown;
    for (let tried = 0; tried < urls.length; tried++) {
      const i = state.current;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), SLOW_METHODS.has(method) ? Math.max(timeoutMs, 60_000) : timeoutMs);
      let reason: string;
      try {
        let res = await f(urls[i]!, { ...init, signal: ctl.signal } as RequestInit);
        if (method && urls.length > 1 && res.ok) {
          const seen = await inspect(res);
          res = seen.res;
          const code = seen.code;
          if (code !== null) {
            state.unsupported.add(`${i}:${method}`);
            opts.onSwitch?.({ from: rpcLabel(urls[i]!), to: rpcLabel(urls[(i + 1) % urls.length]!), reason: `${method} refused (${code}), routed elsewhere` });
            return send((i + 1) % urls.length, method, init);
          }
        }
        if (!RETRYABLE(res.status)) return res;
        reason = `HTTP ${res.status}`;
        lastErr = new Error(`${rpcLabel(urls[i]!)} answered ${res.status}`);
        if (tried === urls.length - 1) return res; // every endpoint refused: hand web3.js the last answer
      } catch (e) {
        reason = ctl.signal.aborted ? `timeout ${timeoutMs}ms` : `network: ${e instanceof Error ? e.message : String(e)}`;
        lastErr = e;
      } finally {
        clearTimeout(timer);
      }
      if (urls.length > 1) switchTo((i + 1) % urls.length, reason);
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }) as Fetch;

  /** One request to endpoint `i` (no global switch), skipping endpoints that refused `method`. */
  async function send(start: number, method: string, init?: RequestInit): Promise<Response> {
    let last: Response | undefined;
    let lastErr: unknown;
    for (let k = 0; k < urls.length; k++) {
      const i = (start + k) % urls.length;
      if (state.unsupported.has(`${i}:${method}`)) continue;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), SLOW_METHODS.has(method) ? Math.max(timeoutMs, 60_000) : timeoutMs);
      try {
        let res = await f(urls[i]!, { ...init, signal: ctl.signal } as RequestInit);
        if (res.ok) {
          const seen = await inspect(res);
          res = seen.res;
          if (seen.code !== null) {
            state.unsupported.add(`${i}:${method}`);
            last = res;
            continue;
          }
        }
        if (!RETRYABLE(res.status)) return res;
        last = res;
      } catch (e) {
        lastErr = e;
      } finally {
        clearTimeout(timer);
      }
    }
    if (last) return last;
    throw lastErr instanceof Error ? lastErr : new Error(`no RPC serves ${method}`);
  }

  return { fetch: wrapped, state };
}

/** `RPC_URLS` (comma separated) wins; otherwise `NEXT_PUBLIC_RPC_URL`, then the public devnet RPC. */
export function rpcUrlsFromEnv(env: Record<string, string | undefined>): string[] {
  const list = (env.RPC_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length) return list;
  return [env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com"];
}
