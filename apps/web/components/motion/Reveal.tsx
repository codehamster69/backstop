"use client";

import { Children, createElement, type CSSProperties, type ElementType, type ReactNode } from "react";
import { REVEAL_CAP, STAGGER_MS, staggerDelay } from "./stagger";
import { useRevealPhase } from "./useInView";

type RevealProps = {
  children: ReactNode;
  /** Extra delay in ms. */
  delay?: number;
  /** Element to render, default div. */
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
};

/** Children rise 12px and fade in the first time they enter the viewport. */
export function Reveal({ children, delay = 0, as = "div", className = "", style, ...rest }: RevealProps & Record<string, unknown>) {
  const [ref, phase] = useRevealPhase();
  const cls = `${phase === "ssr" ? "" : `rv rv-${phase}`} ${className}`.trim();
  return createElement(
    as,
    { ref, className: cls || undefined, style: delay ? { ...style, transitionDelay: `${delay}ms` } : style, ...rest },
    children,
  );
}

/** Staggers its children by --stagger (60ms), at most 8 steps; later children arrive with the last one. */
export function RevealGroup({
  children,
  as = "div",
  className,
  step = STAGGER_MS,
  cap = REVEAL_CAP,
  ...rest
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  step?: number;
  cap?: number;
} & Record<string, unknown>) {
  return createElement(
    as,
    { className, ...rest },
    Children.toArray(children).map((child, i) => (
      <Reveal key={i} delay={staggerDelay(i, step, cap)}>
        {child}
      </Reveal>
    )),
  );
}
