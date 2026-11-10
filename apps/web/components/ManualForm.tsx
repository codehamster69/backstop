"use client";

import { useState } from "react";
import type { Asset, PerpPosition } from "@backstop/core";
import { parseManualPosition, type ManualInput } from "@/lib/cover";
import { ErrorNote } from "./ui";

const EMPTY: ManualInput = { asset: "SOL", side: "long", sizeUsd: "", collateralUsd: "", entryPrice: "", liqPrice: "" };

export function ManualForm({ onAdd }: { onAdd: (p: PerpPosition) => void }) {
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
    setF({ asset: "SOL", side: "long", sizeUsd: "5000", collateralUsd: "500", entryPrice: "150", liqPrice: "136.5" });
    setError(null);
  }

  const field = (k: keyof ManualInput, label: string, ph: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <input
        className="input mt-1"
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
    <form onSubmit={submit} className="card-pad space-y-4" data-testid="manual-form">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className="block">
          <span className="label">Asset</span>
          <select className="input mt-1" value={f.asset} onChange={(e) => set("asset")(e.target.value as Asset)} aria-label="Asset">
            <option>SOL</option>
            <option>BTC</option>
            <option>ETH</option>
          </select>
        </label>
        <div>
          <span className="label">Side</span>
          <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1" role="radiogroup" aria-label="Side">
            {(["long", "short"] as const).map((s) => (
              <button
                type="button"
                key={s}
                role="radio"
                aria-checked={f.side === s}
                onClick={() => set("side")(s)}
                className={`rounded-md py-1 text-sm font-semibold capitalize ${
                  f.side === s ? (s === "long" ? "bg-mint/15 text-mint" : "bg-coral/15 text-coral") : "text-dim"
                }`}
              >
                {s}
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
        <span className="text-xs text-faint">Find the liquidation price in your perp venue's position panel.</span>
      </div>
    </form>
  );
}
