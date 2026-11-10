"use client";

import { useState } from "react";
import { CatchScene } from "@/components/brand/CatchScene";
import { CoverSlip } from "@/components/brand/CoverSlip";
import { Mark } from "@/components/brand/Mark";
import { RollingNumber } from "@/components/brand/RollingNumber";
import { CATCH, T_REST } from "@/components/brand/catch";
import { usd } from "@/lib/format";

/** Review page for the signature motion components (DS02). Not linked from the nav. */

const VALUES = [450, 225, 900, 42.1, 675];
const STOPS = [0, 2000, 3650, 3900, 4700, 6000];

export default function BrandLabPage() {
  const [t, setT] = useState(T_REST);
  const [vi, setVi] = useState(0);
  const [print, setPrint] = useState(0);

  return (
    <div className="flex flex-col gap-12">
      <div>
        <h1 className="t-title">Motion lab</h1>
        <p className="mt-2 max-w-[62ch] text-mist">
          The signature motion components, for review. Everything here respects reduced motion.
        </p>
      </div>

      <section className="flex flex-col gap-4" data-testid="lab-loop">
        <h2 className="t-h3">The Catch, looping</h2>
        <div className="max-w-[640px]">
          <CatchScene />
        </div>
      </section>

      <section className="flex flex-col gap-4" data-testid="lab-controlled">
        <h2 className="t-h3">The Catch, controlled</h2>
        <div className="max-w-[640px]">
          <CatchScene mode="controlled" t={t} />
        </div>
        <div className="flex max-w-[640px] flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <label htmlFor="lab-t" className="t-label">
              Time
            </label>
            <output className="num text-[13px] text-bone" data-testid="lab-t-out">
              {Math.round(t)} ms
            </output>
          </div>
          <input
            id="lab-t"
            data-testid="lab-t"
            type="range"
            min={0}
            max={CATCH.T_LOOP}
            step={50}
            value={t}
            style={{ ["--fill" as string]: `${(t / CATCH.T_LOOP) * 100}%` }}
            onChange={(e) => setT(Number(e.target.value))}
          />
          <div className="flex flex-wrap gap-2">
            {STOPS.map((s) => (
              <button key={s} type="button" className="btn-ghost btn-sm num" onClick={() => setT(s)} data-testid={`lab-stop-${s}`}>
                {s}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="t-h3">Rolling number</h2>
        <div className="flex items-center gap-6">
          <RollingNumber value={VALUES[vi] ?? 0} format={usd} className="t-figure text-brass" data-testid="lab-rolling" />
          <button type="button" className="btn-ghost btn-sm" onClick={() => setVi((i) => (i + 1) % VALUES.length)} data-testid="lab-roll">
            Change value
          </button>
        </div>
      </section>

      <section className="flex max-w-[460px] flex-col gap-4">
        <h2 className="t-h3">Cover slip</h2>
        <CoverSlip
          key={print}
          title="Position protected"
          slipNo="5fK2w9xQ"
          stamp="Covered"
          data-testid="lab-slip"
          rows={[
            { label: "Insured", value: "SOL-PERP, long 5x" },
            { label: "Pays", value: "$450.00" },
            { label: "If", value: "SOL touches $126.00 on Pyth" },
            { label: "Before", value: "Nov 18, 2026, 08:00 UTC" },
            { label: "Premium paid", value: "$42.10" },
          ]}
        >
          <a href="#">View on Explorer</a>
          <a href="/portfolio">Open portfolio</a>
        </CoverSlip>
        <div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setPrint((n) => n + 1)} data-testid="lab-print">
            Print again
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="t-h3">Mark</h2>
        <div className="flex items-end gap-6">
          <Mark size={76} />
          <Mark size={32} />
          <Mark size={16} />
          <span className="inline-flex rounded-paper bg-paper p-3">
            <Mark size={32} tone="ink" />
          </span>
        </div>
      </section>
    </div>
  );
}
