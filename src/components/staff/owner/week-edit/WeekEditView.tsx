"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Save, Trash2, XOctagon, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { formatILS, cn } from "@/lib/utils";
import type { MoneyWeek } from "@/lib/staff/owner/money";
import { ErrorState, LoadingState, RefreshButton, Tabs, fmtWeek, sendJson, useStaffJson } from "../shared";
import { useToast } from "@/components/ui/toaster";
import { FormSheet } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { useWeekAction } from "../money/WeekActions";
import { WeekSummaryTab, type SaveResult } from "./SummaryTab";
import { OrdersTab } from "./OrdersTab";
import { SupplierTab } from "./SupplierTab";
import { ExpensesTab } from "./ExpensesTab";
import { ShiftsTab } from "./ShiftsTab";
import { PurgeWeekDialog } from "./PurgeWeekDialog";

type Tab = "summary" | "orders" | "supplier" | "expenses" | "shifts";

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg border bg-card p-2 text-center">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("font-bold tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-attention-ink")}>{formatILS(value)}</div>
    </div>
  );
}

/** /staff/money/week/[weekStart]: everything of one past week, editable. */
export function WeekEditView({ weekStart }: { weekStart: string }) {
  const { data, error, loading, reload } = useStaffJson<{ week: MoneyWeek }>(`/api/staff/week/${weekStart}/money`);
  const [tab, setTab] = React.useState<Tab>("summary");
  const [purging, setPurging] = React.useState(false);
  const [choosing, setChoosing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const saveRef = React.useRef<(() => Promise<SaveResult>) | null>(null);
  const { toast } = useToast();
  const reloadMoney = React.useCallback(() => void reload(), [reload]);
  const { ask, dialog } = useWeekAction(() => {
    reloadMoney();
  });
  const w = data?.week;
  const f = w?.finance;

  /** The one "שמירה": saves pay and corrections (first tab), and closes a week that was open for editing. */
  async function saveAll() {
    if (!w) return;
    setSaving(true);
    try {
      const r = saveRef.current ? await saveRef.current() : "none";
      if (r === "error") {
        setTab("summary");
        return;
      }
      if (w.reopened) {
        await sendJson(`/api/staff/week/${w.weekStart}`, "PATCH", { action: "close" });
        toast({ title: "נשמר, והשבוע נסגר", variant: "success" });
      } else {
        toast({ title: r === "saved" ? "נשמר" : "הכול כבר שמור", variant: "success" });
      }
      reloadMoney();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <Link href="/staff/money" className="inline-flex items-center gap-1 text-sm text-primary underline">
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
        חזרה לכסף
      </Link>
      <StaffPageHeader
        refresh={false}
        title={`עריכת שבוע ${w ? fmtWeek(w.weekStart, w.weekEnd) : ""}`}
        description={
          w
            ? w.isCurrent
              ? "זה השבוע הנוכחי: עורכים אותו במסכים הרגילים. כאן רואים את הסיכום."
              : w.removed
                ? "השבוע נמחק מהכסף ולא נספר. אפשר להחזיר אותו בדף הכסף."
                : w.reopened
                  ? "השבוע פתוח לעריכה. כשמסיימים, סוגרים אותו שוב."
                  : w.closed
                    ? "השבוע נסגר. כל שינוי כאן משנה את הכסף של השבוע."
                    : "השבוע עוד לא נסגר."
            : undefined
        }
        actions={<RefreshButton onClick={reloadMoney} loading={loading} />}
      />

      {error && !data && <ErrorState message={error} onRetry={reloadMoney} />}
      {loading && !data && <LoadingState />}

      {w && f && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="הכנסות" value={f.revenue.total} />
            <Stat label="ספק" value={f.supplierCost} />
            <Stat label="הוצאות" value={f.expenses.total} />
            <Stat label="שכר" value={f.payroll} />
            <Stat label="רווח נקי" value={f.netProfit} tone={f.netProfit >= 0 ? "good" : "bad"} />
          </div>

          {!w.isCurrent && (
            <>
              <Tabs<Tab>
                tabs={[
                  { key: "summary", label: "שכר ותיקונים" },
                  { key: "orders", label: "הזמנות ומכירות" },
                  { key: "supplier", label: "ספק" },
                  { key: "expenses", label: "הוצאות" },
                  { key: "shifts", label: "משמרות ותקציב" },
                ]}
                value={tab}
                onChange={setTab}
              />

              {tab === "summary" ? (
                <WeekSummaryTab week={w} onChanged={reloadMoney} saveRef={saveRef} />
              ) : tab === "orders" ? (
                <OrdersTab weekStart={weekStart} onChanged={reloadMoney} />
              ) : tab === "supplier" ? (
                <SupplierTab weekStart={weekStart} onChanged={reloadMoney} />
              ) : tab === "expenses" ? (
                <ExpensesTab weekStart={weekStart} onChanged={reloadMoney} />
              ) : (
                <ShiftsTab weekStart={weekStart} closed={w.closed} onChanged={reloadMoney} />
              )}

              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button className="h-11 sm:h-10" disabled={saving} onClick={() => void saveAll()}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? T.saving : w.reopened ? "שמירה וסגירת השבוע" : "שמירה"}
                </Button>
                <Button variant="destructive" className="h-11 sm:h-10" onClick={() => setChoosing(true)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  מחיקה
                </Button>
              </div>
            </>
          )}
          {dialog}
          {choosing && (
            <DeleteChooser
              removed={w.removed}
              onClose={() => setChoosing(false)}
              onRemove={() => {
                setChoosing(false);
                ask(w.weekStart, w.weekEnd, "remove");
              }}
              onPurge={() => {
                setChoosing(false);
                setPurging(true);
              }}
            />
          )}
          {purging && <PurgeWeekDialog weekStart={w.weekStart} weekEnd={w.weekEnd} onClose={() => setPurging(false)} />}
        </>
      )}
    </div>
  );
}

/** "מחיקה": which kind? Only from the money pages (can be restored), or everything. */
function DeleteChooser({
  removed,
  onClose,
  onRemove,
  onPurge,
}: {
  removed: boolean;
  onClose: () => void;
  onRemove: () => void;
  onPurge: () => void;
}) {
  const option = "flex w-full items-start gap-3 rounded-lg border p-3 text-start transition-colors hover:bg-muted/50 disabled:opacity-50";
  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="איזו מחיקה?"
      footer={
        <Button variant="outline" className="h-11 sm:h-10" onClick={onClose}>
          {T.cancel}
        </Button>
      }
    >
      <div className="space-y-3">
        <button type="button" className={option} disabled={removed} onClick={onRemove}>
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            <span className="block font-semibold">רק מהכסף</span>
            <span className="block text-sm text-muted-foreground">
              {removed
                ? "השבוע כבר לא נספר בכסף."
                : "השבוע לא ייספר בדף הכסף ובסיכומים. שום נתון לא נמחק, ואפשר להחזיר אותו בכל רגע."}
            </span>
          </span>
        </button>
        <button type="button" className={`${option} border-destructive/40`} onClick={onPurge}>
          <XOctagon className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
          <span>
            <span className="block font-semibold text-destructive">מחיקה לגמרי</span>
            <span className="block text-sm text-muted-foreground">
              כל הנתונים של השבוע נמחקים לתמיד: הזמנות, משמרות, שכר, תשלומים, ספק, תקציב והוצאות חד-פעמיות. אי אפשר לבטל.
            </span>
          </span>
        </button>
      </div>
    </FormSheet>
  );
}
