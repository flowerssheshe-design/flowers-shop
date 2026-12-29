"use client";

import { NotificationToggle } from "@/components/staff/marketing/PushPrompt";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  Save,
  Sparkles,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SiteHeader } from "@/components/SiteHeader";
import { formatILS } from "@/lib/utils";
import { type Order, type SessionUser } from "@/types";
import { SiteFooter } from "@/components/SiteFooter";
import { useSystemSettings } from "@/lib/useSystemSettings";
import { CANCEL_PATH, formatPhone } from "@/lib/shop";

type Props = {
  user: SessionUser;
  orders: Order[];
  completedCount: number;
  qualifies: boolean;
  threshold: number;
};

const STATUS_LABEL: Record<Order["status"], string> = {
  pending_payment: "ממתינה",
  approved: "אושרה",
  completed: "הושלמה",
  cancelled: "בוטלה",
  archived: "בארכיון",
};

const STATUS_COLOR: Record<Order["status"], string> = {
  pending_payment: "bg-warning-soft text-warning-ink border-warning/40",
  approved: "bg-success-soft text-success border-success/30",
  completed: "bg-primary text-primary-foreground border-primary",
  cancelled: "bg-attention-soft text-attention-ink border-attention/30",
  archived: "bg-muted text-muted-foreground border-border",
};

export function ProfileView({
  user,
  orders,
  completedCount,
  qualifies,
  threshold,
}: Props) {
  const router = useRouter();
  const phoneToCancel = formatPhone(useSystemSettings().business_phone);
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(user.fullName ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [address, setAddress] = useState(user.address ?? "");
  const [optIn, setOptIn] = useState(user.notification_opt_in === true);
  const [optInSaving, setOptInSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelingOrderId, setCancelingOrderId] = useState<string | null>(null);

  const remaining = Math.max(0, threshold - completedCount);

  async function cancelOrder(order: Order) {
    if (
      !confirm(
        `לבטל את ההזמנה מתאריך ${new Date(order.created_at).toLocaleDateString("he-IL")}?`,
      )
    ) {
      return;
    }
    setCancelingOrderId(order.id);
    setError(null);
    try {
      const res = await fetch(`/api/account/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "ביטול נכשל");
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setCancelingOrderId(null);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim(),
          address: address.trim(),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          (data as { error?: string }).error ?? "שמירה נכשלה",
        );
      }
      setEditing(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setSaving(false);
    }
  }

  async function toggleOptIn(next: boolean) {
    setOptInSaving(true);
    setError(null);
    const prev = optIn;
    setOptIn(next);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notification_opt_in: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          (data as { error?: string }).error ?? "שמירה נכשלה",
        );
      }
    } catch (e) {
      setOptIn(prev);
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setOptInSaving(false);
    }
  }

  return (
    <>
      <SiteHeader cartCount={0} onCartClick={() => router.push("/#store")} user={user} />
      <main id="main" className="min-h-[60vh] bg-background pb-10">

      <div className="container max-w-3xl space-y-6 py-8">
        <header className="text-center">
          <h1 className="brand-serif text-3xl font-bold text-primary sm:text-4xl">
            פרטי החשבון
          </h1>
          <div className="divider-gold mx-auto mt-2 h-px w-32" />
        </header>

        {/* Discount status card */}
        <section
          className={`rounded-2xl border p-4 shadow-sm ${
            qualifies
              ? "border-gold/40 bg-gold/10"
              : "border-primary/15 bg-card"
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                qualifies
                  ? "bg-gold text-gold-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h2 className="font-semibold">
                {qualifies
                  ? "הנחת קונה קבוע מופעלת!"
                  : `נותרו עוד ${remaining} הזמנות לקבלת הנחת קונה קבוע`}
              </h2>
              <p className="mt-1 text-sm text-foreground/80">
                {qualifies
                  ? completedCount >= threshold
                    ? `ביצעתם ${threshold} הזמנות או יותר — מחיר לקוח קבוע מופעל אוטומטית בקופה.`
                    : "מחיר לקוח קבוע מופעל אוטומטית בקופה."
                  : `ביצעתם ${completedCount} הזמנות עד כה. השלימו עוד ${remaining} כדי לקבל את ההנחה.`}
              </p>
            </div>
          </div>
        </section>

        {/* Personal info */}
        <section className="rounded-2xl border border-primary/15 bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="brand-serif text-xl font-bold text-primary">
              פרטים אישיים
            </h2>
            {!editing ? (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => setEditing(true)}
              >
                <Pencil className="h-3.5 w-3.5" />
                עריכה
              </Button>
            ) : null}
          </div>

          {!editing ? (
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <Field label="שם מלא" value={user.fullName || "—"} />
              <Field
                label="טלפון"
                value={formatPhone(user.phone) || "—"}
                dir="ltr"
              />
              <Field
                label="כתובת למשלוח"
                value={user.address || "—"}
                className="sm:col-span-2"
              />
              {user.email ? (
                <Field
                  label="אימייל"
                  value={user.email}
                  dir="ltr"
                  className="sm:col-span-2"
                />
              ) : null}
            </dl>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="p-name">שם מלא</Label>
                  <Input
                    id="p-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-phone">טלפון</Label>
                  <Input
                    id="p-phone"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    dir="ltr"
                    className="text-end"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-addr">כתובת למשלוח</Label>
                <Input
                  id="p-addr"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="רחוב, מספר בית, קומה"
                />
              </div>

              {error && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditing(false);
                    setFullName(user.fullName ?? "");
                    setPhone(user.phone ?? "");
                    setAddress(user.address ?? "");
                  }}
                  disabled={saving}
                >
                  <X className="h-3.5 w-3.5" />
                  ביטול
                </Button>
                <Button
                  size="sm"
                  className="rounded-full"
                  onClick={save}
                  disabled={saving}
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  שמור
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* Notification preferences */}
        <section className="rounded-2xl border border-primary/15 bg-card p-5 shadow-sm">
          <h2 className="brand-serif mb-3 flex items-center gap-2 text-xl font-bold text-primary">
            <Bell className="h-5 w-5" />
            העדפות הודעות
          </h2>
          <label
            htmlFor="opt-in"
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-primary/15 bg-cream/40 p-3"
          >
            <Switch
              id="opt-in"
              checked={optIn}
              onCheckedChange={toggleOptIn}
              disabled={optInSaving}
              className="mt-0.5"
            />
            <span className="flex-1 text-sm">
              <span className="block font-medium">
                אני רוצה לקבל פרסומות
              </span>
              <span className="block text-sm text-muted-foreground">
                תזכורות להזמין, זרים חדשים ומבצעים, בוואטסאפ ובהתראות. כיבוי מפסיק את שניהם, בכל המכשירים של החשבון.
              </span>
            </span>
            {optInSaving && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            )}
          </label>
          {/* Browser notifications on this device: turn on / off. */}
          <div className="mt-3 rounded-xl border border-primary/15 bg-cream/40 p-3">
            <NotificationToggle />
          </div>
        </section>

        {/* Order history */}
        <section className="rounded-2xl border border-primary/15 bg-card p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="brand-serif text-xl font-bold text-primary">
              היסטוריית הזמנות
            </h2>
            <span className="text-sm text-muted-foreground">
              {orders.length} הזמנות
            </span>
          </div>

          {orders.length === 0 ? (
            <p className="rounded-xl border border-dashed border-primary/20 bg-cream/40 p-6 text-center text-sm text-muted-foreground">
              עדיין לא ביצעתם הזמנות.{" "}
              <Link
                href="/#store"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                לחנות
              </Link>
            </p>
          ) : (
            <ul className="divide-y divide-primary/10">
              {orders.map((o) => {
                const items = Array.isArray(o.items) ? o.items : [];
                const date = new Date(o.created_at).toLocaleDateString("he-IL");
                return (
                  <li key={o.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm tabular-nums text-muted-foreground">{date}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_COLOR[o.status]}`}
                      >
                        {o.status === "completed" ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : null}
                        {STATUS_LABEL[o.status]}
                      </span>
                    </div>
                    <div className="mt-2 flex items-start justify-between gap-3">
                      <ul className="min-w-0 space-y-0.5 font-medium">
                        {items.map((it, idx) => (
                          <li key={`${o.id}-${idx}`}>
                            {it.title} <span className="font-normal text-muted-foreground">×{it.qty}</span>
                          </li>
                        ))}
                      </ul>
                      <span className="shrink-0 text-lg font-bold tabular-nums text-primary">{formatILS(o.total_amount)}</span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                      {o.delivery_type === "delivery" ? (
                        <>
                          <Truck className="h-3.5 w-3.5" aria-hidden="true" /> משלוח
                        </>
                      ) : (
                        "איסוף עצמי"
                      )}
                      {o.payment_method && (
                        <span>· {o.payment_method === "bit" ? "ביט" : o.payment_method === "paybox" ? "PayBox" : "מזומן"}</span>
                      )}
                      {o.is_member && <span className="text-gold-foreground">· מחיר לקוח קבוע</span>}
                    </p>
                    {o.notes && <p className="mt-1 break-words text-sm text-muted-foreground">הערות: {o.notes}</p>}
                    {o.status === "approved" ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-muted-foreground">רוצים לשנות או לבטל?</span>
                        <a
                          href={`tel:${phoneToCancel.replace(/\D/g, "")}`}
                          aria-label={`להתקשר אלינו: ${phoneToCancel}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/25 px-4 font-medium text-primary hover:bg-primary/5"
                        >
                          <Phone className="h-4 w-4" aria-hidden="true" />
                          להתקשר
                        </a>
                        <Link
                          href={CANCEL_PATH}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/25 px-4 font-medium text-primary hover:bg-primary/5"
                        >
                          <MessageCircle className="h-4 w-4" aria-hidden="true" />
                          לשלוח הודעה
                        </Link>
                      </div>
                    ) : o.status === "pending_payment" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2 rounded-full"
                        onClick={() => cancelOrder(o)}
                        disabled={cancelingOrderId === o.id}
                        aria-label={`ביטול ההזמנה מתאריך ${date}`}
                      >
                        {cancelingOrderId === o.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                        )}
                        ביטול ההזמנה
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      </main>
      <SiteFooter />
    </>
  );
}

function Field({
  label,
  value,
  dir,
  className,
}: {
  label: string;
  value: string;
  dir?: "ltr" | "rtl";
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-sm text-muted-foreground">
        {label}
      </dt>
      <dd
        className="mt-0.5 break-words text-base font-medium text-foreground"
      >
        <bdi dir={dir}>{value}</bdi>
      </dd>
    </div>
  );
}