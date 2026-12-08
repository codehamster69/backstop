import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "Cover my perp with Backstop";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: "#0b1220", color: "#e8eef8" }}>
        <div style={{ fontSize: 30, opacity: 0.7, display: "flex" }}>Backstop · liquidation, covered · devnet</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 88, fontWeight: 700, display: "flex" }}>Cover my perp</div>
          <div style={{ fontSize: 36, marginTop: 24, opacity: 0.85, display: "flex" }}>Reads your Jupiter perps, offers cover that pays before liquidation</div>
        </div>
        <div style={{ fontSize: 30, display: "flex", opacity: 0.8 }}>Positions read from mainnet · cover on devnet with test USDC</div>
      </div>
    ),
    size,
  );
}
