"use client";

import { useState } from "react";
import { CatchScene } from "@/components/brand/CatchScene";
import { CoverSlip } from "@/components/brand/CoverSlip";
import { Mark } from "@/components/brand/Mark";
import { RollingNumber } from "@/components/brand/RollingNumber";
import { CATCH, T_REST } from "@/components/brand/catch";
import { CatchHero, type HeroStatus } from "@/components/brand/CatchHero";
import { GlCatch, type GlQuality } from "@/components/gl/GlCatch";
import { FALLBACK_LABEL, type FallbackReason } from "@/components/gl/support";
import { usd } from "@/lib/format";

/** Review page for the signature motion components (DS02). Not linked from the nav. */

const VALUES = [450, 225, 900, 42.1, 675];
const STOPS = [0, 2000, 3600, 3650, 3900, 4700, 6000];
const FORCES: (FallbackReason | null)[] = [null, "reduced-motion", "save-data", "no-webgl2", "context-lost", "slow"];

function Quality({ q }: { q: GlQuality | null }) {
  const rows: [string, string][] = q
    ? [
        ["Draw calls", String(q.calls)],
        ["Triangles", q.triangles.toLocaleString("en-US")],
        ["Frame time", `${q.frameMs.toFixed(1)} ms`],
        ["Pixel ratio", String(q.pixelRatio)],
        ["Canvas", `${q.width}×${q.height}`],
      ]
    : [["GL", "not running"]];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-[13px]" data-testid="lab-quality">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-mist">{k}</dt>
          <dd className="num text-bone">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function BrandLabPage() {
  const [t, setT] = useState(T_REST);
  const [vi, setVi] = useState(0);
  const [print, setPrint] = useState(0);
  const [quality, setQuality] = useState<GlQuality | null>(null);
  const [force, setForce] = useState<FallbackReason | null | undefined>(undefined);
  const [hero, setHero] = useState<HeroStatus | null>(null);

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
        <h2 className="t-h3">The Catch, controlled: SVG and GL at the same t</h2>
        <div className="grid gap-4 min-[900px]:grid-cols-2">
          <CatchScene mode="controlled" t={t} />
          <GlCatch t={t} onQuality={setQuality} />
        </div>
        <Quality q={quality} />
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

      <section className="flex flex-col gap-4" data-testid="lab-hero">
        <h2 className="t-h3">The hero and its fallbacks</h2>
        <p className="max-w-[62ch] text-mist">
          The Protect hero as it ships. Pick a path to show it; each fallback button forces one way back to the SVG. Status:{" "}
          <span className="text-bone" data-testid="lab-hero-status">
            {force === undefined ? "not shown" : hero ? (hero.mode === "fallback" && hero.reason ? `SVG (${FALLBACK_LABEL[hero.reason]})` : hero.mode) : "svg"}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {FORCES.map((f) => (
            <button
              key={f ?? "none"}
              type="button"
              className="btn-ghost btn-sm"
              aria-pressed={force === f}
              onClick={() => setForce(f)}
              data-testid={`lab-force-${f ?? "none"}`}
            >
              {f ? FALLBACK_LABEL[f] : "No fallback"}
            </button>
          ))}
        </div>
        {force !== undefined && (
          <section className="relative grid items-center min-[900px]:h-[560px] min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="relative z-[2]">
              <p className="t-title">Forced: {force ? FALLBACK_LABEL[force] : "none"}</p>
            </div>
            <CatchHero key={force ?? "none"} force={force} onStatus={setHero} />
          </section>
        )}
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
