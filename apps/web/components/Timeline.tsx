"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./brand/useReducedMotion";

interface Step {
  title: string;
  detail: string;
  reached: boolean;
}

/**
 * The resolution timeline. A Brass rail is drawn down the Seam rail to the last reached step on first load (480ms);
 * it only grows afterwards if a later step is reached. Every step keeps its testable text.
 */
export function Timeline({ steps }: { steps: Step[] }) {
  const list = useRef<HTMLOListElement>(null);
  const [h, setH] = useState(0);
  const last = steps.reduce((acc, s, i) => (s.reached ? i : acc), -1);

  useEffect(() => {
    const ol = list.current;
    if (!ol || last < 0) return setH(0);
    const dot = ol.children[last + 1]?.querySelector<HTMLElement>("[data-dot]");
    if (dot) setH(dot.offsetTop + dot.offsetHeight / 2);
  }, [last, steps.length]);

  return (
    <ol ref={list} className="relative ml-1 mt-5 border-l border-seam">
      <li aria-hidden className="tl-rail" style={{ height: h, transition: prefersReducedMotion() ? "none" : undefined }} />
      {steps.map((s, i) => (
        <li key={s.title} className="relative pb-5 pl-6 last:pb-0">
          <span
            aria-hidden
            data-dot
            className={`absolute -left-[4.5px] top-[7px] h-2 w-2 rounded-full ${s.reached ? "bg-brass" : "bg-seam2"}`}
          />
          <div className={`font-medium ${s.reached ? "text-bone" : "text-mist"}`}>
            <span className="num mr-2 text-fog">{i + 1}</span>
            {s.title}
          </div>
          <div className="num mt-0.5 text-[14.5px] text-mist">{s.detail}</div>
        </li>
      ))}
    </ol>
  );
}
