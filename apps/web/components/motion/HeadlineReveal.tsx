"use client";

import { createElement, type ElementType } from "react";
import { useRevealPhase } from "./useInView";

/**
 * For `.t-hero` text. Each line slides up from behind a mask over --t-headline, 90ms apart.
 * Lines are passed in, so nothing is measured at runtime. The full text is one accessible heading.
 */
export function HeadlineReveal({
  lines,
  as = "h1",
  className = "t-hero",
  ...rest
}: {
  lines: string[];
  as?: ElementType;
  className?: string;
} & Record<string, unknown>) {
  const [ref, phase] = useRevealPhase();
  return createElement(
    as,
    { ref, className: `${className} ${phase === "ssr" ? "" : `hl hl-${phase}`}`.trim(), ...rest },
    <span className="sr-only">{lines.join(" ")}</span>,
    lines.map((line, i) => (
      <span key={i} className="hl-mask" aria-hidden>
        <span className="hl-line" style={{ transitionDelay: `${i * 90}ms` }}>
          {line}
        </span>
      </span>
    )),
  );
}
