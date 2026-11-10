import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { ClusterBanner, Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "Backstop: Liquidation, covered.",
  description:
    "Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, your cover pays.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <Providers>
          <ClusterBanner />
          <Header />
          <main className="mx-auto max-w-[1200px] px-4 pb-12 pt-10 md:px-6">{children}</main>
          <footer className="t-fine mx-auto max-w-[1200px] px-4 pb-12 pt-4 md:px-6">
            Backstop is experimental software built on the unaudited pm-AMM program. Cover pays at expiry, not at the touch.
            Not financial advice.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
