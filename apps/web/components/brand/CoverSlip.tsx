"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Stamp } from "@/components/ui";
import { useReducedMotion } from "./useReducedMotion";
import s from "./brand.module.css";

type Props = {
  /** "Position protected" */
  title: string;
  /** first 8 chars of the signature */
  slipNo: string;
  rows: { label: string; value: string }[];
  /** "Covered" | "Paid" */
  stamp?: string;
  /** links row (Explorer, portfolio) */
  children?: ReactNode;
  "data-testid"?: string;
};

/**
 * The cover slip: a paper document that prints down out of a slot when it mounts,
 * then takes its stamp. Remount it (change its `key`) to print again.
 */
export function CoverSlip({ title, slipNo, rows, stamp, children, "data-testid": testId }: Props) {
  const reduce = useReducedMotion();
  // The space the slip needs opens over 320ms as it starts to print, so the panel beneath it grows instead of jumping.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (reduce) return setOpen(true);
    const id = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(id);
  }, [reduce]);
  return (
    <div className={`${s.slipClip} ${open || reduce ? s.slipOpen : ""}`} role="status" data-testid={testId}>
      <div className={s.slipInner}>
      <div className={`${s.slip} ${reduce ? s.still : s.print}`}>
        {stamp && <Stamp>{stamp}</Stamp>}
        <span className={s.slipNo}>Cover slip no. {slipNo}</span>
        <h4 className={s.slipTitle}>{title}</h4>
        <dl className={s.slipRows}>
          {rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        {children && <div className={s.slipLinks}>{children}</div>}
      </div>
      </div>
    </div>
  );
}
