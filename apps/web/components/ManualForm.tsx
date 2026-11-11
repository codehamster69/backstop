"use client";

import { useState } from "react";
import type { Asset, PerpPosition } from "@backstop/core";
import { exampleManual, parseManualPosition, type ManualInput } from "@/lib/cover";
import { ErrorNote } from "./ui";

const EMPTY: ManualInput = { asset: "SOL", side: "long", sizeUsd: "", collateralUsd: "", entryPrice: "", liqPrice: "" };

export function ManualForm({ onAdd, spots }: { onAdd: (p: PerpPosition) => void; spots?: Partial<Record<Asset, number>> }) {
  const [f, setF] = useState<ManualInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof ManualInput) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = parseManualPosition(f);
    if ("error" in r) return setError(r.error);
    setError(null);
    onAdd(r.position);
  }

  function example() {
    setF(exampleManual(f.asset as Asset, f.side === "short" ? "short" : "long", spots?.[f.asset as Asset]));
    setError(null);
  }

  const field = (k: keyof ManualInput, label: string, ph: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <input
        className="input mt-1.5"
        inputMode="decimal"
        placeholder={ph}
        value={f[k]}
        onChange={(e) => set(k)(e.target.value)}
        name={k}
        aria-label={label}
      />
    </label>
  );

  return (
    <form onSubmit={submit} className="card-pad space-y-5" data-testid="manual-form">
      <div className="grid gap-x-4 gap-y-4 min-[640px]:grid-cols-2">
        <label className="block">
          <span className="label">Asset</span>
          <select className="input mt-1.5" value={f.asset} onChange={(e) => set("asset")(e.target.value as Asset)} aria-label="Asset">
            <option>SOL</option>
            <option>BTC</option>
            <option>ETH</option>
          </select>
        </label>
        <div>
          <span className="label">Side</span>
          <div className="mt-1.5 flex h-11 gap-[22px] border-b border-seam" role="radiogroup" aria-label="Side">
            {(["long", "short"] as const).map((s) => (
              <button
                type="button"
                key={s}
                role="radio"
                aria-checked={f.side === s}
                onClick={() => set("side")(s)}
                className={`relative text-[14.5px] transition-colors ${f.side === s ? "text-bone" : "text-mist hover:text-bone"}`}
              >
                {s === "long" ? "Long" : "Short"}
                {f.side === s && <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-brass" aria-hidden />}
              </button>
            ))}
          </div>
        </div>
        {field("sizeUsd", "Size (USD)", "5000")}
        {field("collateralUsd", "Collateral (USD)", "500")}
        {field("entryPrice", "Entry price", "150")}
        {field("liqPrice", "Liquidation price", f.side === "long" ? "136.5" : "163.5")}
      </div>
      {error && <ErrorNote message={error} />}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" type="submit" data-testid="add-position">
          Get cover quote
        </button>
        <button className="btn-ghost" type="button" onClick={example}>
          Fill an example
        </button>
        <span className="t-fine">Find the liquidation price in your perp venue's position panel.</span>
      </div>
    </form>
  );
}
