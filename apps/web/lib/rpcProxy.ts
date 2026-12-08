// Request filter for the same-site RPC proxy (app/api/rpc).

/** Methods a page may call: reads plus sending signed transactions. Anything else is refused. */
const ALLOWED = /^(get[A-Za-z]+|sendTransaction|simulateTransaction|isBlockhashValid|minimumLedgerSlot)$/;

export function allowed(body: unknown): boolean {
  const calls = Array.isArray(body) ? body : [body];
  return calls.length > 0 && calls.length <= 100 && calls.every((c) => c && typeof c === "object" && typeof (c as { method?: unknown }).method === "string" && ALLOWED.test((c as { method: string }).method));
}

/** JSON-RPC error -32011: "Transaction history is not available from this node" (single or batch reply). */
export function lacksHistory(text: string): boolean {
  try {
    const j = JSON.parse(text) as unknown;
    return (Array.isArray(j) ? j : [j]).some((x) => (x as { error?: { code?: number } } | null)?.error?.code === -32011);
  } catch {
    return false;
  }
}
