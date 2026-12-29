"use client";

import { FoldRow, PartLine } from "@/components/staff/owner/payroll/FlowParts";
import type { Odd, supplierOdd } from "@/lib/staff/owner/week-now";

export type SupplierWeek = { weekStart: string } & NonNullable<Parameters<typeof supplierOdd>[0]>;

/** What is out of the ordinary, a line each; one that has several parts opens to them. */
export function OddRows({ list, row }: { list: Odd[]; row: (key: string) => { open: boolean; onToggle: () => void } }) {
  return list.map((o) => (
    <FoldRow key={o.key} title={<span className="font-normal text-attention-ink">{o.title}</span>} {...(o.lines ? row(`odd:${o.key}`) : {})}>
      {o.lines?.map((l) => (
        <PartLine key={l.name} name={l.name} amount={l.amount} />
      ))}
    </FoldRow>
  ));
}
