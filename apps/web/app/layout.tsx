import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { ClusterBanner, Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "Backstop: liquidation insurance for perp traders",
  description:
    "Cover your perp position against liquidation. Pyth-resolved touch markets on pm-AMM, underwritten by a vault.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Providers>
          <ClusterBanner />
          <Header />
          <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
          <footer className="mx-auto max-w-6xl px-4 pb-10 pt-4 text-xs text-faint">
            Backstop is experimental software built on the unaudited pm-AMM program. Cover pays at expiry, not at the touch.
            Not financial advice.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
