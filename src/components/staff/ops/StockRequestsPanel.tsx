"use client";

// Waitlist and "לבקש בכל זאת" requests from the website (docs/stock-plan.md
// §5.1, §9 row 7): the customer manager checks with the stall, answers on
// WhatsApp, and marks what was decided. Shown above the orders list.

import * as React from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { opsFetch, formatDateTime } from "@/lib/staff/ops/client";
import {
  STOCK_REQUEST_STATUS_LABELS,
  requestWhatsAppLink,
  type StockRequest,
  type StockRequestStatus,
} from "@/lib/stock-requests";
import { useOpsData } from "./common";

type Data = { requests: StockRequest[]; missing?: string };

const ANSWERS: { status: StockRequestStatus; label: string }[] = [
  { status: "approved", label: "יש, לתשלום" },
  { status: "offered", label: "הצעתי חלופה" },
  { status: "declined", label: "אין" },
];

export function StockRequestsPanel() {
  const { data, setData } = useOpsData<Data>("/api/staff/stock-requests", (u) => opsFetch(u));
  const [busy, setBusy] = React.useState<string | null>(null);
  const { toast } = useToast();

  if (!data || data.missing || data.requests.length === 0) return null;
  const open = data.requests.filter((r) => r.status === "open");

  async function mark(r: StockRequest, status: StockRequestStatus) {
    setBusy(r.id);
    try {
      const res = await opsFetch<{ request: StockRequest }>("/api/staff/stock-requests", { method: "PATCH", body: { id: r.id, status } });
      setData((d) => (d ? { ...d, requests: d.requests.map((x) => (x.id === r.id ? res.request : x)) } : d));
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "השמירה נכשלה", variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <details className="rounded-lg border border-amber-200 bg-amber-50/60 p-3" open={open.length > 0}>
      <summary className="cursor-pointer font-medium">
        בקשות מלקוחות לזר שאזל ({open.length} פתוחות מתוך {data.requests.length})
      </summary>
      <p className="mt-1 text-xs text-muted-foreground">
        בודקים מול הדוכן (או עודף מהספק) ועונים בוואטסאפ: מאשרים, מציעים זר אחר או את שישי הבא. בשעות הדוכנים עונים תוך 20 דקות. משלמים רק אחרי אישור.
      </p>
      <ul className="mt-3 space-y-2">
        {data.requests.map((r) => (
          <li key={r.id} className="rounded-md border bg-background p-2 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {r.customer_name} · {r.product_title} × {r.qty}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.kind === "now" ? "לבקש בכל זאת (היום)" : "רשימת המתנה"} · {r.fulfillment === "delivery" ? "משלוח" : "איסוף"} ·{" "}
                  {formatDateTime(r.created_at)}
                </p>
              </div>
              <a
                href={requestWhatsAppLink(r)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium hover:bg-accent"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                וואטסאפ
              </a>
            </div>
            {r.status === "open" ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {ANSWERS.map((a) => (
                  <Button key={a.status} size="sm" variant="outline" disabled={busy === r.id} onClick={() => void mark(r, a.status)}>
                    {a.label}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="mt-1 flex items-center gap-2 text-xs">
                <span className="rounded bg-muted px-1.5 py-0.5">{STOCK_REQUEST_STATUS_LABELS[r.status]}</span>
                {r.status !== "done" && (
                  <button type="button" className="underline" disabled={busy === r.id} onClick={() => void mark(r, "done")}>
                    סימון כטופל
                  </button>
                )}
                <button type="button" className="text-muted-foreground underline" disabled={busy === r.id} onClick={() => void mark(r, "open")}>
                  החזרה לפתוחות
                </button>
              </p>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
