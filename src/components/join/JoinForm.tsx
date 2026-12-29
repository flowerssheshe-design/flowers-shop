"use client";

// The sign-up form of /join in two short steps, each on one phone screen:
// who and what, then a code. What is missing is said next to its field, and
// nothing typed is lost when sending fails.

import * as React from "react";
import { ArrowRight, Check, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { PRIVACY_PATH } from "@/lib/shop";
import type { WorkType } from "@/lib/staff/access";
import { JOIN_JOBS, JOIN_STEPS, cleanPin, joinErrors, type JoinField } from "@/lib/staff/join/join";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";

const FIELD = "h-12 w-full min-w-0 rounded-xl border border-input bg-card px-3.5 text-base outline-none focus:border-primary focus:ring-1 focus:ring-primary";
const MAIN =
  "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-medium text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60";

const field = (f: JoinField) => `join-${f}`;

export function JoinForm() {
  const [step, setStep] = React.useState<0 | 1>(0);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [jobs, setJobs] = React.useState<WorkType[]>([]);
  const [pin, setPin] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [showPin, setShowPin] = React.useState(false);
  /** The steps that were tried: their errors show, and then follow the typing. */
  const [tried, setTried] = React.useState([false, false]);
  const [sending, setSending] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  /** Where to put the cursor once the step is on screen. */
  const focusNext = React.useRef<JoinField | null>(null);

  React.useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(field(focusNext.current))?.focus();
    focusNext.current = null;
  }, [step]);

  const input = { full_name: name, phone, work_types: jobs, pin, pin_confirm: confirm };
  const wrong = joinErrors(input);
  const errors = tried[step] ? wrong : {};

  function go(to: 0 | 1, focus: JoinField) {
    focusNext.current = focus;
    setFailed(null);
    setStep(to);
  }

  async function next(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    setTried((t) => t.map((x, i) => x || i === step));
    const missing = JOIN_STEPS[step].find((f) => wrong[f]);
    if (missing) return document.getElementById(field(missing))?.focus();
    if (step === 0) return go(1, "pin");
    setSending(true);
    setFailed(null);
    try {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, website }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) return setFailed(data?.error ?? "ההרשמה לא נשלחה. נסו שוב.");
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch {
      setFailed(T.networkError);
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 pt-8 text-center">
        <CheckCircle2 className="h-14 w-14 text-success" aria-hidden="true" />
        <h2 className="brand-serif text-2xl font-bold text-primary">קיבלנו, תודה!</h2>
        <p className="text-lg">נבדוק ונחזור אליכם.</p>
        <p>
          אחרי שנאשר, נכנסים ב
          <a href="/staff/login" className="font-medium underline underline-offset-4">
            כניסת צוות
          </a>{" "}
          עם הטלפון והקוד שבחרתם.
        </p>
        {/* Shown to everyone: it must not say whether this phone is known. */}
        <p className="text-sm text-muted-foreground">נרשמתם כבר קודם? הקוד מההרשמה הראשונה הוא הקובע.</p>
      </div>
    );
  }

  const bad = (f: JoinField) => ({
    id: field(f),
    "aria-invalid": errors[f] ? true : undefined,
    "aria-describedby": errors[f] ? `${field(f)}-error` : undefined,
  });

  return (
    <form onSubmit={(e) => void next(e)} noValidate className="flex flex-col gap-3">
      {step === 0 ? (
        <>
          <Field id="name" label="שם מלא" error={errors.name}>
            <input
              className={cn(FIELD, errors.name && "border-attention")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              enterKeyHint="next"
              maxLength={80}
              {...bad("name")}
            />
          </Field>
          <Field id="phone" label="טלפון נייד" error={errors.phone}>
            <input
              className={cn(FIELD, "text-right tabular-nums", errors.phone && "border-attention")}
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              maxLength={40}
              {...bad("phone")}
            />
          </Field>
          <div role="group" aria-labelledby="join-jobs-label" aria-describedby={errors.jobs ? "join-jobs-error" : undefined}>
            <div id="join-jobs-label" className="text-sm font-medium">
              מה תרצו לעשות? <span className="font-normal text-muted-foreground">אפשר כמה</span>
            </div>
            <div className="divide-y divide-line">
              {JOIN_JOBS.map((j, i) => {
                const on = jobs.includes(j.key);
                return (
                  <button
                    key={j.key}
                    id={i === 0 ? field("jobs") : undefined}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setJobs((now) => (on ? now.filter((x) => x !== j.key) : [...now, j.key]))}
                    className="flex min-h-12 w-full items-center gap-3 text-start"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                        on ? "border-primary bg-primary text-primary-foreground" : errors.jobs ? "border-attention" : "border-sand",
                      )}
                    >
                      {on && <Check className="h-4 w-4" strokeWidth={3} />}
                    </span>
                    <span className={cn("min-w-0 flex-1 text-base", on && "font-medium text-primary")}>{j.label}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">{j.hint}</span>
                  </button>
                );
              })}
            </div>
            <ErrorLine id="jobs" text={errors.jobs} />
          </div>
        </>
      ) : (
        <>
          <p>בחרו קוד של 4 עד 8 ספרות. איתו תיכנסו אחרי שנאשר, אז לזכור אותו.</p>
          <Field id="pin" label="הקוד שלי" error={errors.pin}>
            <div className="relative">
              <PinInput value={pin} onChange={setPin} show={showPin} error={Boolean(errors.pin)} {...bad("pin")} />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                aria-label={showPin ? "להסתיר את הקוד" : "להראות את הקוד"}
                className="absolute end-0.5 top-0.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground"
              >
                {showPin ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </Field>
          <Field id="confirm" label="אותו קוד שוב" error={errors.confirm}>
            <PinInput value={confirm} onChange={setConfirm} show={showPin} error={Boolean(errors.confirm)} {...bad("confirm")} />
          </Field>
          {/* People don't see this field; a bot fills in every field it finds. */}
          <div aria-hidden="true" className="absolute h-0 w-0 overflow-hidden opacity-0">
            <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            בשליחה אתם מסכימים שנשמור את השם, הטלפון והעבודות שבחרתם, כדי לחזור אליכם ולסדר עבודה.{" "}
            <a href={PRIVACY_PATH} target="_blank" rel="noopener" className="font-medium text-foreground underline underline-offset-4">
              עוד על פרטיות
            </a>
          </p>
        </>
      )}

      {failed && (
        <p role="alert" className="text-attention-ink">
          {failed}
        </p>
      )}
      <div className="flex items-center gap-2">
        {step === 1 && (
          <button
            type="button"
            onClick={() => go(0, "name")}
            disabled={sending}
            aria-label="חזרה לפרטים"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-primary hover:bg-accent"
          >
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        <button type="submit" disabled={sending} className={MAIN}>
          {sending && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {step === 0 ? "להמשיך" : sending ? "שולח…" : "להירשם"}
        </button>
      </div>
    </form>
  );
}

function PinInput({
  value,
  onChange,
  show,
  error,
  ...rest
}: { value: string; onChange: (v: string) => void; show: boolean; error: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <input
      type={show ? "text" : "password"}
      inputMode="numeric"
      dir="ltr"
      autoComplete="new-password"
      value={value}
      onChange={(e) => onChange(cleanPin(e.target.value))}
      className={cn(FIELD, "px-12 text-center text-xl tracking-[0.3em]", error && "border-attention")}
      {...rest}
    />
  );
}

function Field({ id, label, error, children }: { id: JoinField; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={field(id)} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children}
      <ErrorLine id={id} text={error} />
    </div>
  );
}

function ErrorLine({ id, text }: { id: JoinField; text?: string }) {
  return text ? (
    <p id={`${field(id)}-error`} className="mt-1 text-sm text-attention-ink">
      {text}
    </p>
  ) : null;
}
