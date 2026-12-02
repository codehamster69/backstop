// Request filter for the same-site RPC proxy (app/api/rpc).

/** Methods a page may call: reads plus sending signed transactions. Anything else is refused. */
const ALLOWED = /^(get[A-Za-z]+|sendTransaction|simulateTransaction|isBlockhashValid|minimumLedgerSlot)$/;

export function allowed(body: unknown): boolean {
  const calls = Array.isArray(body) ? body : [body];
  return calls.length > 0 && calls.length <= 100 && calls.every((c) => c && typeof c === "object" && typeof (c as { method?: unknown }).method === "string" && ALLOWED.test((c as { method: string }).method));
}
