import type { ReactNode } from "react";
import { Reveal } from "@/components/motion";

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Reveal as="section" className="card-pad">
      <h2 className="t-title">{title}</h2>
      <div className="mt-4 flex max-w-[72ch] flex-col gap-3 text-mist">{children}</div>
    </Reveal>
  );
}

export function PlainList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="max-w-[72ch]">
      {items.map((r, i) => (
        <li key={i} className="border-b border-seam py-3 text-mist first:border-t">
          {r}
        </li>
      ))}
    </ul>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-left text-mist">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="t-fine border-b border-seam py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="border-b border-seam py-3 pr-4 text-left font-normal text-bone">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="border-b border-seam py-3 pr-4 align-top">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
