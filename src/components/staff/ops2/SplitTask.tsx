"use client";

// "חלוקה לדוכנים" during the week: the suggestion from past weeks is already
// filled in, changes save by themselves, and one tap approves it as it is. On
// Friday, after the split was set, the same screen moves bouquets between the
// stalls and the driver's lists follow.

import * as React from "react";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Btn, Muted, Quiet } from "@/components/staff/ui/kit";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { opsFetch } from "@/lib/staff/ops/client";
import { T } from "@/lib/staff/labels";
import { SplitBoxed, useSplitDraft, type SplitData } from "./SplitEditor";

/** `initial`: the split as "השבוע" last loaded it (shown at once; a fresh load follows). */
export function SplitTask({ onBack, initial }: { onBack: () => void; initial?: unknown }) {
  const given = initial && typeof initial === "object" && Array.isArray((initial as SplitData).products) ? (initial as SplitData) : null;
  const [data, setData] = React.useState<SplitData | null>(given);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    setError(null);
    opsFetch<SplitData>("/api/staff/inventory/split")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : T.loadError));
  }, []);
  React.useEffect(load, [load]);
  if (data) return <Editor data={data} onBack={onBack} />;
  return (
    <>
      <StaffPageHeader title="חלוקה לדוכנים" onBack={onBack} refresh={false} />
      <Quiet>
        {error ?? "טוען…"}
        {error && (
          <Btn tone="outline" small className="mx-auto mt-3" onClick={load}>
            לנסות שוב
          </Btn>
        )}
      </Quiet>
    </>
  );
}

function Editor({ data, onBack }: { data: SplitData; onBack: () => void }) {
  const undo = useUndo();
  const draft = useSplitDraft(data, { undo });
  const leaving = React.useRef(false);
  const saved = draft.locked || draft.base.mode === "count";
  /** What waits is saved first. If it can't be, the reason shows here, and a second tap leaves anyway. */
  async function back() {
    if (leaving.current || (await draft.finish())) return onBack();
    leaving.current = true;
  }
  return (
    <>
      <StaffPageHeader
        title={draft.locked ? "שינוי חלוקה" : "חלוקה לדוכנים"}
        sub={draft.totalLeft > 0 ? `נשארו ${draft.totalLeft} לחלק` : "הכל חולק ✓"}
        onBack={() => void back()}
        refresh={false}
        actions={
          saved && !draft.locked ? (
            <button type="button" onClick={draft.suggest} className="min-h-11 text-sm underline underline-offset-2">
              כמו בדרך כלל
            </button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-1 lg:max-w-2xl">
        <SplitBoxed draft={draft} />
        {draft.locked ? (
          <Muted className="px-1">הזרים כבר חולקו. שינוי כאן עובר לרשימה של הדוכנים.</Muted>
        ) : (
          !saved &&
          draft.products.length > 0 && (
            <>
              <Muted className="px-1 pb-2">ההצעה לפי המכירות בשבועות האחרונים. אפשר לשנות כל מספר.</Muted>
              <Btn disabled={draft.status === "saving"} onClick={draft.approve}>
                {draft.status === "saving" ? "שומר…" : "לאשר את ההצעה"}
              </Btn>
            </>
          )
        )}
      </div>
      <UndoBar state={undo} />
    </>
  );
}
