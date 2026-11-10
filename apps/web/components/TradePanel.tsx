"use client";

import { useEffect, useState } from "react";
import type { CoverQuote, TouchMarketView } from "@backstop/core";
import { SWAP_FEE } from "@/lib/constants";
import { marketStatus, num, pct, usd } from "@/lib/format";
import { messageOf, useAsync, useNow, useTx } from "@/lib/hooks";
import { useApp } from "./Providers";
import { ErrorNote, KV, SlippageControl, Spinner, TxStatus } from "./ui";

export function TradePanel({ market }: { market: TouchMarketView }) {
  const { account, data, slippageBps } = useApp();
  const now = useNow(5000);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("50");
  const [quote, setQuote] = useState<CoverQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const tx = useTx();

  const status = marketStatus(market, now);
  const tradable = status === "active" || status === "touched";

  const covers = useAsync(async () => (account.address ? data.fetchCovers(account.address) : []), [data, account.address]);
  const held = covers.data?.find((c) => c.market.address === market.address)?.tokens ?? 0;

  const n = Number(amount);
  const valid = Number.isFinite(n) && n > 0;

  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (side !== "buy" || !valid || !tradable) return;
    let cancelled = false;
    const t = setTimeout(() => {
      data
        .quoteCover(market, n)
        .then((q) => !cancelled && setQuote(q))
        .catch((e) => !cancelled && setQuoteError(messageOf(e)));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [data, market, n, valid, side, tradable]);

  const sellProceeds = valid ? n * market.yesPrice * (1 - SWAP_FEE) : 0;

  async function submit() {
    if (!account.address) return account.connect();
    if (side === "buy" && quote) await tx.run(() => data.buyCover(quote, slippageBps));
    if (side === "sell") await tx.run(() => data.sellCover(market, n, slippageBps));
  }

  const sellTooMuch = side === "sell" && valid && n > held + 1e-9;
  const disabled =
    !tradable ||
    !valid ||
    tx.state.status === "pending" ||
    (side === "buy" && !quote) ||
    (!!account.address && side === "sell" && (held <= 0 || sellTooMuch));

  return (
    <div className="card-pad space-y-4" data-testid="trade-panel">
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1" role="tablist">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={side === s}
            data-testid={`trade-${s}`}
            onClick={() => {
              setSide(s);
              tx.reset();
            }}
            className={`rounded-md py-1.5 text-sm font-semibold capitalize ${side === s ? "bg-raised text-ink" : "text-dim"}`}
          >
            {s} cover
          </button>
        ))}
      </div>

      {!tradable && (
        <ErrorNote
          message={
            status === "awaiting"
              ? "Trading is closed. This market expired and is waiting to be resolved."
              : "This market is resolved. Claim winnings from your Portfolio."
          }
        />
      )}

      <div>
        <div className="flex items-baseline justify-between">
          <label className="label" htmlFor="trade-amount">
            {side === "buy" ? "Cover amount (USDC paid on touch)" : "Cover tokens to sell"}
          </label>
          {side === "sell" && account.address && (
            <button className="text-xs text-sky hover:underline" onClick={() => setAmount(String(held))}>
              Max {num(held)}
            </button>
          )}
        </div>
        <input
          id="trade-amount"
          data-testid="trade-amount"
          className="input mt-1"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            tx.reset();
          }}
          disabled={!tradable}
        />
      </div>

      {side === "buy" ? (
        <div className="divide-y divide-line/60 rounded-lg border border-line bg-bg/60 px-3">
          <KV k="Premium (fee included)" v={quote ? usd(quote.premiumUsd) : valid && tradable ? <Spinner className="inline h-3 w-3" /> : "–"} testId="trade-premium" />
          <KV k="Average price" v={quote ? quote.avgPrice.toFixed(3) : "–"} />
          <KV k="Price impact" v={quote ? pct(quote.priceImpact) : "–"} />
          <KV k="Payout if touched" v={<span className="text-mint">{valid ? usd(n) : "–"}</span>} />
        </div>
      ) : (
        <div className="divide-y divide-line/60 rounded-lg border border-line bg-bg/60 px-3">
          <KV k="Estimated proceeds" v={valid ? usd(sellProceeds) : "–"} testId="sell-proceeds" hint="Spot YES price less the 2% swap fee, before price impact" />
          <KV k="You hold" v={account.address ? `${num(held)} tokens` : "Connect wallet"} />
        </div>
      )}

      {quoteError && <ErrorNote message={quoteError} />}
      {sellTooMuch && <ErrorNote message={`You only hold ${num(held)} cover tokens.`} />}
      <SlippageControl />

      <button className="btn-primary w-full" disabled={account.address ? disabled : false} onClick={submit} data-testid="trade-submit">
        {tx.state.status === "pending" && <Spinner />}
        {!account.address ? "Connect wallet" : side === "buy" ? "Buy cover" : "Sell cover"}
      </button>
      <TxStatus state={tx.state} successLabel={side === "buy" ? "Cover purchased" : "Cover sold"} onDismiss={tx.reset} />
    </div>
  );
}
