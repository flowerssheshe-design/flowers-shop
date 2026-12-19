"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Chip } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import type { GuideJob } from "@/lib/staff/guide";

/** The guide: one job at a time (chips when there are several), topics that open to numbered steps. */
export function GuideView({ jobs }: { jobs: GuideJob[] }) {
  const [jobKey, setJobKey] = React.useState(jobs[0]?.key);
  const [open, setOpen] = React.useState<number | null>(0);
  const job = jobs.find((j) => j.key === jobKey) ?? jobs[0];
  if (!job) return null;

  return (
    <div className="space-y-3">
      {jobs.length > 1 && (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0" role="tablist" aria-label="תפקיד">
          {jobs.map((j) => (
            <Chip
              key={j.key}
              on={j.key === job.key}
              onClick={() => {
                setJobKey(j.key);
                setOpen(0);
              }}
              className="shrink-0"
            >
              {j.label}
            </Chip>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card px-3.5">
        {job.topics.map((t, i) => {
          const isOpen = open === i;
          return (
            <div key={t.title} className={cn(i > 0 && "border-t border-[#ECE8DE]")}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                className="flex min-h-12 w-full items-center gap-3 text-start"
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#F1EEE6] text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                <span className={cn("flex-1", isOpen && "font-medium")}>{t.title}</span>
                <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <div className="pb-3.5 ps-9">
                  <ol className="space-y-2 text-[15px] leading-relaxed">
                    {t.steps.map((s, n) => (
                      <li key={n} className="flex gap-2">
                        {t.steps.length > 1 && <span className="shrink-0 tabular-nums text-muted-foreground">{n + 1}.</span>}
                        <span>{s}</span>
                      </li>
                    ))}
                  </ol>
                  {t.tip && <p className="mt-2.5 rounded-lg bg-[#F7F5F0] px-3 py-2 text-sm text-muted-foreground">{t.tip}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
