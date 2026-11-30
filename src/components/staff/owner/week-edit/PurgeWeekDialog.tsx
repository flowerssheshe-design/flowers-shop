"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { FormError, FormSheet } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import type { WeekDeletePreview } from "@/lib/staff/owner/week-edit-parts";
import { ErrorState, LoadingState, fmtWeek, sendJson, useStaffJson } from "../shared";

const WORD = "מחק";

/** "מחיקה לגמרי": shows what will be deleted, and asks to type "מחק" first. Cannot be undone. */
export function PurgeWeekDialog({ weekStart, weekEnd, onClose }: { weekStart: string; weekEnd: string; onClose: () => void }) {
  const url = `/api/staff/week/${weekStart}/purge`;
  const { data, error, loading, reload } = useStaffJson<WeekDeletePreview>(url);
  const { toast } = useToast();
  const router = useRouter();
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function purge() {
    setBusy(true);
    setErr(null);
    try {
      await sendJson(url, "DELETE");
      toast({ title: "השבוע נמחק לגמרי", variant: "success" });
      router.push("/staff/money");
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
      setBusy(false);
    }
  }

  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={`למחוק לגמרי את שבוע ${fmtWeek(weekStart, weekEnd)}?`}
      footer={
        <>
          <Button variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={busy}>
            {T.cancel}
          </Button>
          <Button variant="destructive" className="h-11 sm:h-10" disabled={busy || !data || typed.trim() !== WORD} onClick={() => void purge()}>
            {busy ? "מוחק…" : "מחיקה לגמרי"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="rounded-md bg-destructive/10 p-3 font-medium text-destructive">אי אפשר לבטל את זה. הנתונים של השבוע יימחקו לתמיד.</p>
        {loading && !data ? (
          <LoadingState />
        ) : error && !data ? (
          <ErrorState message={error} onRetry={() => void reload()} />
        ) : data ? (
          <>
            {data.parts.length === 0 ? (
              <p>אין נתונים בשבוע הזה. השבוע רק ייעלם מדף הכסף.</p>
            ) : (
              <div>
                <p className="mb-1 font-medium">מה יימחק:</p>
                <ul className="list-inside list-disc space-y-0.5">
                  {data.parts.map((p) => (
                    <li key={p.key}>
                      {p.label}: {p.count}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-muted-foreground">
              לא נמחקים: הוצאות קבועות, זרים, עובדים, והמלאי של עכשיו. מחיקת ההזמנות משנה גם את ההיסטוריה של הלקוחות (למשל הנחת לקוח קבוע).
            </p>
            <label className="block">
              כדי לאשר, כתבו <span className="font-bold">{WORD}</span>
              <Input className="mt-1 h-11 md:h-10" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </label>
            <FormError message={err} />
          </>
        ) : null}
      </div>
    </FormSheet>
  );
}
