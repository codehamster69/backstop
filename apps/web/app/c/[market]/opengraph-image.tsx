import { ImageResponse } from "next/og";
import { loadLine } from "./loader";
import { dateLabel, marketSentence } from "@/lib/marketText";
import { usd } from "@/lib/format";

export const runtime = "nodejs";
export const alt = "Backstop cover line";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: { market: string } }) {
  const m = await loadLine(params.market);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: "#0b1220", color: "#e8eef8" }}>
        <div style={{ fontSize: 30, opacity: 0.7, display: "flex" }}>Backstop · liquidation, covered · devnet</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 72, fontWeight: 700, display: "flex" }}>{m ? marketSentence(m) : "Cover line closed"}</div>
          {m && <div style={{ fontSize: 36, marginTop: 24, opacity: 0.85, display: "flex" }}>{`Pays $1 per $1 of cover · expires ${dateLabel(m.endTs)}`}</div>}
        </div>
        <div style={{ fontSize: 34, display: "flex" }}>{m ? `${Math.round(m.yesPrice * 100)}c per $1 of cover · depth ${usd(m.liquidityUsd, 0)}` : "backstop.hokora.xyz"}</div>
      </div>
    ),
    size,
  );
}
