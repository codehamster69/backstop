// A tiny signal for "the wallet has signed". Providers wraps the wallet's signing calls with it, and TxButton reads it
// to tell "Waiting for wallet" (the prompt is open) from "Confirming" (signed, waiting for the chain).

let signed = 0;
let signing = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const walletSignal = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Number of signatures completed so far in this page session. */
  signedCount: () => signed,
  /** True while a signing prompt is open. */
  isSigning: () => signing > 0,
};

async function track<T>(run: () => Promise<T>): Promise<T> {
  signing++;
  emit();
  try {
    return await run();
  } finally {
    signing--;
    signed++;
    emit();
  }
}

/** Wrap a wallet-like object so each signing call reports to the signal. Everything else passes through. */
export function trackWallet<W extends { signTransaction: (...a: never[]) => Promise<unknown>; signAllTransactions: (...a: never[]) => Promise<unknown> }>(w: W): W {
  return {
    ...w,
    publicKey: (w as { publicKey?: unknown }).publicKey,
    signTransaction: (...a: never[]) => track(() => w.signTransaction(...a)),
    signAllTransactions: (...a: never[]) => track(() => w.signAllTransactions(...a)),
  } as W;
}
