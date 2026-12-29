"use client";

// The regulars' discount (owner, 2026-12-28), said where well-made shops say it:
// one line under the shop's title, one line by the cart's total, and the real
// invitation once, when a guest sends the order.

import { Fragment, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LoginDialog } from "@/components/LoginDialog";
import { useSystemSettings } from "@/lib/useSystemSettings";

export function useMemberOffer() {
  const s = useSystemSettings();
  const percent = Number(s.member_discount_percent ?? 0) || 0;
  const after = Number(s.club_discount_threshold ?? 0) || 0;
  return percent > 0 && after > 0 ? { percent, after } : null;
}

/** By the cart's total: what the customer has, or what is still ahead. */
export function MemberLine({ guest, discountPercent, completed }: { guest: boolean; discountPercent: number; completed: number }) {
  const offer = useMemberOffer();
  if (discountPercent > 0) return <p className="text-sm text-primary">כולל {discountPercent}% הנחת לקוח קבוע</p>;
  if (!offer) return null;
  const left = Math.max(1, offer.after - completed);
  return (
    <p className="text-sm text-muted-foreground">
      {guest
        ? `${offer.percent}% הנחה קבועה אחרי ${offer.after} הזמנות. מצטרפים בשליחת ההזמנה.`
        : `${left === 1 ? "עוד הזמנה אחת" : `עוד ${left} הזמנות`} ויש לכם ${offer.percent}% הנחה קבועה`}
    </p>
  );
}

/** The last part of the line under the shop's title: a guest can tap it to join, a customer sees where they stand. */
export function MemberHeadline({ guest, onJoin, discountPercent, completed }: { guest: boolean; onJoin: () => void; discountPercent: number; completed: number }) {
  const offer = useMemberOffer();
  if (discountPercent > 0) return <span className="whitespace-nowrap font-medium text-primary">· {discountPercent}% הנחה שלכם</span>;
  if (!offer) return null;
  if (!guest) {
    const left = Math.max(1, offer.after - completed);
    return (
      <span className="whitespace-nowrap font-medium text-primary">
        · {offer.percent}% הנחה {left === 1 ? "אחרי עוד הזמנה" : `אחרי עוד ${left} הזמנות`}
      </span>
    );
  }
  return (
    <span className="whitespace-nowrap">
      ·{" "}
      <button
        type="button"
        onClick={onJoin}
        className="-my-3 min-h-11 font-medium text-primary underline decoration-gold decoration-2 underline-offset-4"
      >
        <bdi>{offer.percent}%</bdi> הנחה ללקוחות קבועים
      </button>
    </span>
  );
}

/**
 * The invitation itself. It opens when a guest presses "send" and before the order
 * goes out (owner, 2026-12-29), and again only from the quiet line on the order's page.
 */
export function MemberDialog({ open, onOpenChange, onChoose, onSkip }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onChoose: (mode: "login" | "register") => void;
  /** Before the order: sends it without an account. */
  onSkip?: () => void;
}) {
  const offer = useMemberOffer();
  if (!offer) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="inset-auto left-1/2 top-1/2 h-auto w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-3xl border-0 text-center data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:![--tw-enter-translate-x:-50%] data-[state=open]:![--tw-enter-translate-y:-50%] data-[state=closed]:![--tw-exit-translate-x:-50%] data-[state=closed]:![--tw-exit-translate-y:-50%] [&>button:last-child]:text-primary-foreground [&>button:last-child]:opacity-90 [&>button:last-child]:hover:bg-white/10"
      >
        <div className="bg-primary px-6 pb-6 pt-8 text-primary-foreground">
          <DialogTitle className="brand-serif font-bold">
            <span className="block text-6xl leading-none text-gold">
              <bdi>{offer.percent}%</bdi>
            </span>
            <span className="mt-2 block text-2xl">הנחה קבועה</span>
          </DialogTitle>
          <p className="mt-1 text-sm text-primary-foreground/85">{offer.after > 1 ? `אחרי ${offer.after} הזמנות עם חשבון` : "עם חשבון, כבר מההזמנה הבאה"}</p>
        </div>
        <div className="px-5 pb-5 pt-5">
          {offer.after > 1 && offer.after <= 6 && (
            <div className="mb-5 flex items-start justify-center" role="img" aria-label={`ההזמנה הזאת היא 1 מתוך ${offer.after}`}>
              {Array.from({ length: offer.after }, (_, i) => (
                <Fragment key={i}>
                  {i > 0 && <span className="mt-4 h-px w-8 shrink bg-primary/25" />}
                  <span className="flex w-12 shrink-0 flex-col items-center gap-1">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-sm tabular-nums ${
                        i === 0 ? "bg-primary text-primary-foreground" : "border border-primary/25 text-muted-foreground"
                      }`}
                    >
                      {i === 0 ? <Check className="h-4 w-4" /> : i + 1}
                    </span>
                    {i === 0 && <span className="whitespace-nowrap text-xs font-medium text-primary">ההזמנה הזאת</span>}
                  </span>
                </Fragment>
              ))}
            </div>
          )}
          <Button className="h-12 w-full rounded-full text-base" onClick={() => onChoose("register")}>
            לפתוח חשבון
          </Button>
          <div className={`mt-2.5 grid gap-2.5 ${onSkip ? "grid-cols-2" : ""}`}>
            <Button variant="outline" className="h-12 rounded-full px-2" onClick={() => onChoose("login")}>
              יש לי חשבון
            </Button>
            {onSkip && (
              <Button variant="outline" className="h-12 rounded-full px-2" onClick={onSkip}>
                לשלוח בלי חשבון
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** On the order's page: one quiet line for whoever ordered without an account. */
export function MemberAfterOrder({ token, name }: { token: string; name: string }) {
  const offer = useMemberOffer();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<"login" | "register" | null>(null);
  const [joined, setJoined] = useState(false);

  if (!offer) return null;
  if (joined) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-2 text-sm font-medium text-primary">
        <Check className="h-4 w-4" aria-hidden="true" />
        ההזמנה נשמרה בחשבון שלכם
      </p>
    );
  }
  const go = (mode: "login" | "register") => {
    setOpen(false);
    setForm(mode);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-cream/70 px-5 text-start text-sm print:hidden"
      >
        <span className="font-medium text-primary">{offer.percent}% הנחה קבועה</span>
        <span className="text-primary underline underline-offset-4">להצטרף</span>
      </button>

      <MemberDialog open={open} onOpenChange={setOpen} onChoose={go} />

      <LoginDialog
        open={form !== null}
        onOpenChange={(v) => !v && setForm(null)}
        initialMode={form ?? "register"}
        initialName={name}
        orderToken={token}
        onSuccess={() => setJoined(true)}
      />
    </>
  );
}
