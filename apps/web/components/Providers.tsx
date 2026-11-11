"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { clusterApiUrl } from "@solana/web3.js";
import { ConnectionProvider, WalletProvider, useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CLUSTER, DATA_MODE, RPC_URL } from "@/lib/config";
import { DEMO_WALLET } from "@/lib/constants";
import { getData, type DataLayer } from "@/lib/data";
import { chainAwareSigner, chainFor } from "@/lib/walletSign";
import { trackWallet } from "./walletSignal";

const DEMO_KEY = "backstop-demo-connected";
const SLIPPAGE_KEY = "backstop-slippage-bps";

interface Account {
  address: string | null;
  isDemo: boolean;
  connect: () => void;
  disconnect: () => void;
}

interface AppContextValue {
  account: Account;
  data: DataLayer;
  slippageBps: number;
  setSlippageBps: (bps: number) => void;
  /** Bumped after every successful action so views reload. */
  version: number;
  refresh: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <Providers>");
  return ctx;
}

function AppState({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const anchorWallet = useAnchorWallet();
  const { setVisible } = useWalletModal();
  const [demoOn, setDemoOn] = useState(false);
  const [slippageBps, setSlippage] = useState(100);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    try {
      setDemoOn(localStorage.getItem(DEMO_KEY) === "1");
      const s = Number(localStorage.getItem(SLIPPAGE_KEY));
      if (s > 0 && s <= 5000) setSlippage(s);
    } catch {
      // storage unavailable: defaults apply
    }
  }, []);

  const mock = DATA_MODE === "mock";
  const address = mock ? (demoOn ? DEMO_WALLET : null) : (wallet.publicKey?.toBase58() ?? null);

  const connect = useCallback(() => {
    if (mock) {
      setDemoOn(true);
      try {
        localStorage.setItem(DEMO_KEY, "1");
      } catch {
        /* ignore */
      }
    } else {
      setVisible(true);
    }
  }, [mock, setVisible]);

  const disconnect = useCallback(() => {
    if (mock) {
      setDemoOn(false);
      try {
        localStorage.removeItem(DEMO_KEY);
      } catch {
        /* ignore */
      }
    } else {
      void wallet.disconnect();
    }
  }, [mock, wallet]);

  const setSlippageBps = useCallback((bps: number) => {
    setSlippage(bps);
    try {
      localStorage.setItem(SLIPPAGE_KEY, String(bps));
    } catch {
      /* ignore */
    }
  }, []);

  const adapter = wallet.wallet?.adapter;
  const signer = useMemo(() => chainAwareSigner(adapter as never, chainFor(CLUSTER)), [adapter, wallet.publicKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const chainWallet = useMemo(
    () => (anchorWallet ? trackWallet({ publicKey: anchorWallet.publicKey, signTransaction: signer.signTransaction, signAllTransactions: signer.signAllTransactions } as never) : anchorWallet),
    [anchorWallet, signer],
  );
  const data = useMemo(() => getData(address, chainWallet as never), [address, chainWallet]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const value = useMemo<AppContextValue>(
    () => ({
      account: { address, isDemo: mock && !!address, connect, disconnect },
      data,
      slippageBps,
      setSlippageBps,
      version,
      refresh,
    }),
    [address, mock, connect, disconnect, data, slippageBps, setSlippageBps, version, refresh],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const endpoint = RPC_URL || clusterApiUrl(CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet");
  // Wallet Standard wallets (Phantom, Solflare, Backpack) register themselves.
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={[]} autoConnect={DATA_MODE === "live"}>
        <WalletModalProvider>
          <AppState>{children}</AppState>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
