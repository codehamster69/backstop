"use client";

import { useEffect, useState } from "react";
import type { CoverQuote, TouchMarketView } from "@backstop/core";
import { SWAP_FEE } from "@/lib/constants";
import { marketStatus, num, pct, price, usd } from "@/lib/format";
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

  const deal =
    valid && tradable
      ? side === "buy"
        ? quote && (
            <>
              Pay <span className="text-bone">{usd(quote.premiumUsd)}</span> now. Get <span className="text-brass">{usd(n)}</span> if {market.asset} touches{" "}
              <span className="text-bone">{price(market.barrier)}</span>.
            </>
          )
        : (
            <>
              Sell <span className="text-bone">{num(n)}</span> cover for about <span className="text-bone">{usd(sellProceeds)}</span>.
            </>
          )
      : null;

  return (
    <div className="card-pad space-y-5" data-testid="trade-panel">
      <div className="flex gap-6 border-b border-seam" role="tablist">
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
            className={`relative -mb-px py-2 text-[14.5px] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:bg-brass after:transition-transform after:duration-300 after:ease-out ${
              side === s ? "text-bone after:scale-x-100" : "text-mist after:scale-x-0 hover:text-bone"
            }`}
          >
            {s === "buy" ? "Buy cover" : "Sell cover"}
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
            {side === "buy" ? "Cover amount (USDC paid if touched)" : "Cover to sell"}
          </label>
          {side === "sell" && account.address && (
            <button className="num text-[13px] text-mist underline underline-offset-[3px] hover:text-bone" onClick={() => setAmount(String(held))}>
              Max {num(held)}
            </button>
          )}
        </div>
        <input
          id="trade-amount"
          data-testid="trade-amount"
          className="input mt-1.5"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            tx.reset();
          }}
          disabled={!tradable}
        />
      </div>

      {deal && <p className="t-deal">{deal}</p>}

      {side === "buy" ? (
        <div>
          <KV k="Premium (fee included)" v={quote ? usd(quote.premiumUsd) : valid && tradable ? <Spinner className="inline h-3 w-3" /> : "–"} testId="trade-premium" />
          <KV k="Average price" v={quote ? quote.avgPrice.toFixed(3) : "–"} />
          <KV k="Price impact" v={quote ? pct(quote.priceImpact) : "–"} />
          <KV k="Payout if touched" v={<span className="text-brass">{valid ? usd(n) : "–"}</span>} />
        </div>
      ) : (
        <div>
          <KV k="Estimated proceeds" v={valid ? usd(sellProceeds) : "–"} testId="sell-proceeds" hint="Mark probability less the 2% swap fee, before price impact" />
          <KV k="You hold" v={account.address ? `${num(held)} cover` : "Connect wallet"} />
        </div>
      )}

      {quoteError && <ErrorNote message={quoteError} />}
      {sellTooMuch && <ErrorNote message={`You only hold ${num(held)} cover. Lower the amount or use Max.`} />}
      <SlippageControl />

      <button className="btn-primary btn-lg" disabled={account.address ? disabled : false} onClick={submit} data-testid="trade-submit">
        {tx.state.status === "pending" && <Spinner />}
        {!account.address ? "Connect wallet" : tx.state.status === "pending" ? "Confirming" : side === "buy" ? "Buy cover" : "Sell cover"}
      </button>
      <TxStatus state={tx.state} successLabel={side === "buy" ? "Cover purchased" : "Cover sold"} onDismiss={tx.reset} />
    </div>
  );
}
