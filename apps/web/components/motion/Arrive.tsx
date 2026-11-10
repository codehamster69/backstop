"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Data arrival. While `ready` is false the skeleton shows. When it first turns true the skeleton cross-fades to the
 * content over 200ms, and the content's direct children stagger in 20ms apart (first 12). Runs once per mount:
 * a later refetch (ready flipping again, or staying true) never replays it. If `ready` is already true on mount
 * nothing animates.
 */
export function Arrive({
  ready,
  skeleton,
  children,
  className = "",
  list = false,
}: {
  ready: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
  /** Stagger the content's direct children (rows, bars). */
  list?: boolean;
}) {
  const wasReady = useRef(ready);
  const played = useRef(false);
  const seen = useRef(ready);
  const [anim, setAnim] = useState(false); // stays true once played: the classes are inert after the animations end
  const [fading, setFading] = useState(false);

  const shouldPlay = ready && !wasReady.current && !played.current;
  useEffect(() => {
    if (!shouldPlay) return;
    played.current = true;
    setAnim(true);
    setFading(true);
  }, [shouldPlay]);
  useEffect(() => {
    if (!fading) return;
    const t = setTimeout(() => setFading(false), 220);
    return () => clearTimeout(t);
  }, [fading]);

  // After the first arrival the content stays mounted through refetches: no skeleton, no replay.
  if (ready) seen.current = true;
  if (!seen.current) return <div className={className}>{skeleton}</div>;
  const animate = anim || shouldPlay;
  return (
    <div className={`${animate ? "arrive-wrap" : ""} ${className}`.trim()}>
      {fading && (
        <div className="arrive-skel" aria-hidden>
          {skeleton}
        </div>
      )}
      <div className={`${animate ? "arrive-in" : ""} ${animate && list ? "arrive-list" : ""}`.trim() || undefined}>{children}</div>
    </div>
  );
}
