// Same-site JSON-RPC proxy for the browser (Dec 2): keeps the provider key server-side and avoids provider CORS.
// Set NEXT_PUBLIC_RPC_URL=/api/rpc; upstreams are PROOF_RPC_URL (comma list), then the public devnet RPC.
import { devnetRpcUrls } from "@/lib/priceFallback";
import { CLUSTER } from "@/lib/config";
import { allowed, lacksHistory } from "@/lib/rpcProxy";

export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;
export async function POST(req: Request): Promise<Response> {
  if (CLUSTER !== "devnet") return Response.json({ error: "devnet only" }, { status: 404 });
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: "body too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (!allowed(body)) return Response.json({ error: "method not allowed" }, { status: 403 });
  let last: Response | null = null;
  let fallback: string | null = null;
  for (const url of devnetRpcUrls()) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: text, cache: "no-store" });
      if (r.ok) {
        const out = await r.text();
        // FN01: a node without transaction history answers 200 with a JSON-RPC error; try the next upstream instead.
        if (!lacksHistory(out)) return new Response(out, { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
        fallback ??= out;
        continue;
      }
      last = r;
    } catch {
      // next upstream
    }
  }
  if (fallback) return new Response(fallback, { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  return Response.json({ error: "all upstream RPCs failed" }, { status: last?.status === 429 ? 429 : 502 });
}
