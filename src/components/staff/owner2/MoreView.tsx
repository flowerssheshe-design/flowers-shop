"use client";

// The owner's "עוד" (demo board "בעלים ושותף" 4): a search, the topics
// (each opens its pages), and "לעבוד כמו" to open any role's screen.

import * as React from "react";
import Link from "next/link";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Line, Muted, Pill } from "@/components/staff/ui/kit";

export type MoreItem = { key: string; href: string; label: string; group: string };

const ROLES = [
  { label: "עובד", href: "/staff/me?as=worker" },
  { label: "מוכר", href: "/staff/stall" },
  { label: "נהג", href: "/staff/supply" },
  { label: "שליח", href: "/staff/deliveries" },
  { label: "מנהל תפעול", href: "/staff/stalls?as=ops" },
  { label: "אחראי הזמנות", href: "/staff/orders?as=orders" },
];

export function MoreView({ items, groups }: { items: MoreItem[]; groups: { key: string; label: string }[] }) {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const s = q.trim();
  const found = s ? items.filter((i) => i.label.includes(s) || groups.find((g) => g.key === i.group)?.label.includes(s)) : [];
  const shown = groups.filter((g) => items.some((i) => i.group === g.key));

  return (
    <>
      <StaffPageHeader title="עוד" refresh={false} />
      <div className="flex flex-col gap-2.5 lg:max-w-2xl">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="חיפוש: הזמנות, לקוחות, עובדים, זרים…"
          aria-label="חיפוש"
          className="min-h-12 w-full rounded-xl border border-border bg-card px-3.5 text-[15px] outline-none focus:border-primary"
        />
        {s ? (
          <Box className="py-1">
            {found.length === 0 && <Muted className="py-3 text-center">לא נמצא</Muted>}
            {found.map((i) => (
              <Link key={i.key} href={i.href} className="block">
                <Line>
                  <span>{i.label}</span>
                  <b>›</b>
                </Line>
              </Link>
            ))}
          </Box>
        ) : (
          <Box className="py-1">
            {shown.map((g) => (
              <div key={g.key}>
                <button type="button" className="block w-full text-start" aria-expanded={open === g.key} onClick={() => setOpen(open === g.key ? null : g.key)}>
                  <Line>
                    <span>{g.label}</span>
                    <b className={open === g.key ? "-rotate-90 transition" : "transition"}>›</b>
                  </Line>
                </button>
                {open === g.key && (
                  <div className="mb-1 rounded-[10px] bg-muted/60 px-3">
                    {items
                      .filter((i) => i.group === g.key)
                      .map((i) => (
                        <Link key={i.key} href={i.href} className="block">
                          <Line className="border-secondary text-[15px]">
                            <span>{i.label}</span>
                            <b>›</b>
                          </Line>
                        </Link>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </Box>
        )}
        <Muted className="mt-1">לעבוד כמו</Muted>
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <Link key={r.href} href={r.href} className="inline-flex min-h-11 items-center">
              <Pill className="min-h-9 px-3.5 text-sm">{r.label}</Pill>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
