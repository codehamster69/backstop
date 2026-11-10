"use client";

import type { ReactNode } from "react";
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
  return (
    <div className={s.slipClip} role="status" data-testid={testId}>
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
  );
}
