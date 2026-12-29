"use client";

// "רוצים לעבוד" on the owner's team page: one white surface. The head line
// shares the link of /join; under it a line per sign-up, that opens in place
// to change the jobs, call, approve or decline. Owners only.

import * as React from "react";
import { Copy, MessageCircle, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Box, Btn, Chip, Muted, Pill, Warn } from "@/components/staff/ui/kit";
import { sendJson, useStaffJson } from "@/components/staff/owner/shared";
import { FoldRow } from "@/components/staff/owner/payroll/FlowParts";
import { SITE_URL } from "@/lib/constants";
import { copyText } from "@/lib/copy-text";
import { formatPhone } from "@/lib/shop";
import { WORK_TYPE_LABELS, type WorkType } from "@/lib/staff/access";
import type { ApplicationView, ApplicationsResponse, ApproveResult } from "@/lib/staff/join/applications";
import { JOIN_JOBS, approvedText, joinShareText, joinUrl } from "@/lib/staff/join/join";
import { NEED_064 } from "@/lib/staff/join/m064";
import { T } from "@/lib/staff/labels";
import { ContactIcons } from "./ContactIcons";

const API = "/api/staff/applications";
const RESULT: Record<ApproveResult, string> = {
  created: "בצוות, עם הקוד מההרשמה",
  added: "העבודות נוספו, הקוד לא השתנה",
  back: "חזר לצוות, עם הקוד הישן",
  already: "כבר אושר קודם",
};

type Approved = { app: ApplicationView; result: ApproveResult };

/** `onApproved`: someone joined the team, so the page's own list should load again. */
export const useApplications = () => useStaffJson<ApplicationsResponse>(API);

/** `source`: only the sign-ups, inside a row that has the heading itself ("לטפל" of "השבוע"). */
export function JoinRequests({ onApproved, source }: { onApproved?: () => void; source?: ReturnType<typeof useApplications> }) {
  const { toast } = useToast();
  const own = useStaffJson<ApplicationsResponse>(source ? null : API);
  const { data, setData, error, reload } = source ?? own;
  const [approved, setApproved] = React.useState<Approved[]>([]);
  const [open, setOpen] = React.useState<string | null>(null);

  if (data && !data.ready) return <Box className="py-2.5 text-sm text-warning-ink">{NEED_064}</Box>;

  // A kept answer of an earlier visit may still list someone who was just approved.
  const decided = new Set(approved.map((x) => x.app.id));
  const list = (data?.applications ?? []).filter((a) => !decided.has(a.id));
  const drop = (id: string) => {
    setOpen(null);
    setData((d) => (d ? { ...d, applications: d.applications.filter((a) => a.id !== id) } : d));
  };

  async function copy() {
    const ok = await copyText(joinUrl(SITE_URL));
    toast(ok ? { title: "קישור ההרשמה הועתק", variant: "success" } : { title: "לא הצלחנו להעתיק", description: joinUrl(SITE_URL), variant: "error" });
  }

  return (
    <Box className={source ? "rounded-none border-0 bg-transparent p-0" : "py-1"}>
      {!source && <div className="flex min-h-12 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <b className="font-medium">רוצים לעבוד</b>
          {list.length > 0 ? <Pill tone="wait">{list.length}</Pill> : data && <Muted>אין חדשים</Muted>}
        </span>
        <span className="-me-2 flex shrink-0">
          <IconButton label="להעתיק קישור" className="hover:bg-accent" onClick={() => void copy()}>
            <Copy className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(joinShareText(SITE_URL))}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="לשלוח את קישור ההרשמה בוואטסאפ"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-accent active:opacity-70"
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </a>
        </span>
      </div>}
      {error && (
        <div className="flex items-center justify-between gap-2 border-t border-line">
          <Warn>{error}</Warn>
          <button type="button" onClick={() => void reload()} className="min-h-11 shrink-0 text-sm underline underline-offset-2">
            לנסות שוב
          </button>
        </div>
      )}
      {approved.map((x) => (
        <div key={x.app.id} role="status" className="flex min-h-[52px] items-center justify-between gap-2 border-t border-line py-1">
          <span className="min-w-0">
            <span className="block truncate font-medium text-success">{x.app.full_name} ✓</span>
            <span className="block text-sm leading-tight text-muted-foreground">{RESULT[x.result]}</span>
          </span>
          <span className="-me-2 flex shrink-0">
            <ContactIcons name={x.app.full_name} phone={x.app.phone} text={x.result === "created" ? approvedText(x.app.full_name, SITE_URL) : undefined} />
            <IconButton label="סגירה" className="hover:bg-accent" onClick={() => setApproved((l) => l.filter((y) => y !== x))}>
              <X className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          </span>
        </div>
      ))}
      {list.length > 0 && (
        <div className="border-t border-line">
          {list.map((a) => (
            <Application
              key={a.id}
              app={a}
              open={open === a.id}
              onToggle={() => setOpen(open === a.id ? null : a.id)}
              onApproved={(result) => {
                drop(a.id);
                setApproved((l) => [{ app: a, result }, ...l]);
                onApproved?.();
              }}
              onDeclined={() => drop(a.id)}
            />
          ))}
        </div>
      )}
    </Box>
  );
}

const jobsText = (jobs: WorkType[]) => jobs.map((j) => WORK_TYPE_LABELS[j]).join(", ") || "בלי עבודה";

function Application({
  app,
  open,
  onToggle,
  onApproved,
  onDeclined,
}: {
  app: ApplicationView;
  open: boolean;
  onToggle: () => void;
  onApproved: (r: ApproveResult) => void;
  onDeclined: () => void;
}) {
  const [jobs, setJobs] = React.useState<WorkType[]>(app.work_types);
  const [busy, setBusy] = React.useState<"approve" | "decline" | null>(null);
  /** Declining clears their code for good: it takes a second tap. */
  const [sure, setSure] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const known = app.known;

  async function decide(action: "approve" | "decline") {
    if (busy) return;
    setBusy(action);
    setFailed(null);
    try {
      const res = await sendJson<{ result: ApproveResult }>(`${API}/${app.id}`, "POST", action === "approve" ? { action, work_types: jobs } : { action });
      if (action === "approve") onApproved(res.result);
      else onDeclined();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : T.saveError);
      setBusy(null);
    }
  }

  return (
    <FoldRow
      title={app.full_name}
      sub={jobsText(jobs)}
      end={known && <Pill tone="wait">{known.active ? "כבר בצוות" : "היה בצוות"}</Pill>}
      open={open}
      onToggle={onToggle}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <bdi dir="ltr" className="tabular-nums">
            {formatPhone(app.phone)}
          </bdi>
          <span className="-me-2">
            <ContactIcons name={app.full_name} phone={app.phone} />
          </span>
        </div>
        {known && (
          <p className="text-sm text-warning-ink">
            {known.blocked
              ? `זה הטלפון של ${known.name}, מנהל לא פעיל. מחזירים אותו מכרטיס העובד.`
              : known.active
                ? `זה הטלפון של ${known.name} מהצוות. אישור רק מוסיף את העבודות, והקוד לא משתנה.`
                : `זה הטלפון של ${known.name}, עובד לא פעיל. אישור מחזיר אותו עם הקוד הישן.`}
          </p>
        )}
        <div role="group" aria-label={`העבודות של ${app.full_name}`} className="flex flex-wrap gap-x-1.5">
          {JOIN_JOBS.map(({ key }) => {
            const on = jobs.includes(key);
            return (
              <Chip key={key} on={on} onClick={() => !busy && setJobs((l) => (on ? l.filter((x) => x !== key) : [...l, key]))}>
                {WORK_TYPE_LABELS[key]}
              </Chip>
            );
          })}
        </div>
        {failed && (
          <div role="alert">
            <Warn>{failed}</Warn>
          </div>
        )}
        {sure ? (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 text-sm">לדחות? כדי לחזור צריך להירשם שוב.</span>
            <Btn small tone="danger" disabled={busy !== null} onClick={() => void decide("decline")}>
              {busy === "decline" ? "רגע…" : "כן, לדחות"}
            </Btn>
            <Btn small tone="outline" disabled={busy !== null} onClick={() => setSure(false)}>
              לא
            </Btn>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Btn
              small
              className="min-w-0 flex-1"
              aria-label={`לאשר את ${app.full_name}`}
              disabled={busy !== null || jobs.length === 0 || known?.blocked}
              onClick={() => void decide("approve")}
            >
              {busy === "approve" ? "רגע…" : jobs.length === 0 ? "בחרו עבודה" : "לאשר"}
            </Btn>
            <button
              type="button"
              aria-label={`לדחות את ${app.full_name}`}
              disabled={busy !== null}
              onClick={() => setSure(true)}
              className="min-h-11 shrink-0 px-3 text-sm text-attention-ink underline underline-offset-2 disabled:opacity-50"
            >
              לא מתאים
            </button>
          </div>
        )}
      </div>
    </FoldRow>
  );
}
