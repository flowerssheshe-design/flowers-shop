"use client";

import { useEffect, useState } from "react";
import { askPushOnSignup } from "@/components/staff/marketing/PushPrompt";
import Link from "next/link";
import { Bell, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useSystemSettings } from "@/lib/useSystemSettings";
import { PrivacyNotice } from "@/components/legal/PrivacyNotice";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  reason?: string;
  initialMode?: Mode;
  /** From an order's own page: the name is known, and the order joins the account. */
  initialName?: string;
  orderToken?: string;
  onSuccess?: (mode: Mode) => void;
};

type Mode = "login" | "register";

export function LoginDialog({
  open,
  onOpenChange,
  reason,
  initialMode = "login",
  initialName = "",
  orderToken,
  onSuccess,
}: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState(initialName);
  // Never ticked for the customer: agreeing to advertisements is their own act
  // (סעיף 30א לחוק התקשורת), and signing up works without it.
  const [optIn, setOptIn] = useState(false);
  const settings = useSystemSettings();
  const threshold = Number(settings.club_discount_threshold ?? 0) || 0;
  const percent = Number(settings.member_discount_percent ?? 0) || 0;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      if (initialName) setFullName((v) => v || initialName);
      setError(null);
    }
  }, [open, initialMode, initialName]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    // Agreed to messages at sign-up: ask for browser notifications in the same click.
    let signedUp: (ok: boolean) => void = () => undefined;
    if (mode === "register" && optIn) {
      askPushOnSignup(new Promise<boolean>((resolve) => (signedUp = resolve)));
    }
    try {
      const url =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body: Record<string, unknown> = {
        email: email.trim(),
        password,
        ...(orderToken ? { order_token: orderToken } : {}),
      };
      if (mode === "register") {
        body.full_name = fullName.trim();
        body.notification_opt_in = optIn;
      }
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          (data as { error?: string }).error ?? "שגיאה באימות המשתמש",
        );
      }
      signedUp(true);
      onSuccess?.(mode);
      onOpenChange(false);
    } catch (e) {
      signedUp(false);
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0">
        <DialogHeader>
          <DialogTitle>התחברות / הרשמה</DialogTitle>
        </DialogHeader>

        <div className="p-4">
          {reason && (
            <p className="mb-3 rounded-md border border-primary/15 bg-cream/60 p-2.5 text-sm text-foreground/80">
              {reason}
            </p>
          )}

          <div className="mb-4 grid grid-cols-2 rounded-full border border-primary/15 bg-muted/50 p-1 text-sm">
            <button
              type="button"
              aria-pressed={mode === "login"}
              onClick={() => setMode("login")}
              className={cn(
                "min-h-11 rounded-full px-3 transition",
                mode === "login"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-foreground/70",
              )}
            >
              התחברות
            </button>
            <button
              type="button"
              aria-pressed={mode === "register"}
              onClick={() => setMode("register")}
              className={cn(
                "min-h-11 rounded-full px-3 transition",
                mode === "register"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-foreground/70",
              )}
            >
              הרשמה
            </button>
          </div>

          <form onSubmit={submit} className="space-y-3">
            {mode === "register" && (
              <div className="space-y-1.5">
                <Label htmlFor="reg-name">שם מלא</Label>
                <Input
                  id="reg-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="ישראל ישראלי"
                  autoComplete="name"
                  required
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="auth-email">אימייל</Label>
              <Input
                id="auth-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auth-pass">סיסמה</Label>
              <Input
                id="auth-pass"
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="לפחות 6 תווים"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={6}
                required
              />
            </div>

            {mode === "login" && (
              <div className="text-center">
                <Link
                  href="/forgot-password"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline"
                >
                  שכחתי סיסמה?
                </Link>
              </div>
            )}

            {mode === "register" && (
              <label
                htmlFor="opt-in"
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-primary/15 bg-cream/40 p-3 text-sm"
              >
                <Checkbox
                  id="opt-in"
                  checked={optIn}
                  onCheckedChange={(v) => setOptIn(Boolean(v))}
                  className="mt-0.5"
                />
                <span className="flex-1 leading-snug">
                  <span className="flex items-center gap-1 font-medium">
                    <Bell className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    אני רוצה לקבל פרסומות מ&quot;לתת מהלב&quot; (לא חובה)
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    תזכורות להזמין, זרים חדשים ומבצעים, בוואטסאפ ובהתראות לטלפון. אפשר להפסיק בכל רגע בפרטי החשבון או
                    בתשובה &quot;הסר&quot;.
                  </span>
                </span>
              </label>
            )}

            {error && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full rounded-full"
              disabled={submitting}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : mode === "login" ? (
                "התחבר"
              ) : (
                "צור חשבון"
              )}
            </Button>

            {mode === "login" ? (
              <p className="text-center text-sm text-muted-foreground">
                אין לכם חשבון? עברו להרשמה וקבלו מעקב הזמנות
                {threshold > 0 && percent > 0 ? ` והנחת קונה קבוע אחרי ${threshold} הזמנות` : ""}.
              </p>
            ) : (
              <PrivacyNotice use="signup" />
            )}
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}