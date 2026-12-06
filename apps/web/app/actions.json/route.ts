// Maps share links to the Action API (Solana Actions spec).
import { actionHeaders } from "@/lib/coverAction";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify({ rules: [{ pathPattern: "/c/*", apiPath: "/api/actions/cover/*" }, { pathPattern: "/perp", apiPath: "/api/actions/perp" }, { pathPattern: "/perp/*", apiPath: "/api/actions/perp/*" }, { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] }), { headers: actionHeaders() });
}
export const OPTIONS = GET;
