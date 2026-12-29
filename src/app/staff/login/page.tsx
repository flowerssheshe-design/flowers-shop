"use client";

import { useRef, useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { homeHref, type StaffIdentity } from "@/lib/staff/access";
import { T } from "@/lib/staff/labels";

export default function StaffLoginPage() {
  const phoneRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    // What is really in the fields: a phone that fills them in by itself may do it before the page is ready.
    const typedPhone = (phoneRef.current?.value ?? phone).trim();
    const typedPin = (pinRef.current?.value ?? pin).trim();
    if (!typedPhone || !typedPin) {
      setError("הזינו טלפון וקוד");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: typedPhone, pin: typedPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "הכניסה נכשלה");
        setSubmitting(false);
        return;
      }
      const employee = data.employee as StaffIdentity;
      // A full load: nothing kept from before the login can send them back here. The button
      // stays on "נכנס…" until the next page is up, so nobody has to press again.
      window.location.replace(homeHref(employee));
    } catch {
      setError(T.networkError);
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-xl border bg-card p-6 shadow-sm"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold">כניסת צוות</h1>
          <p className="text-sm text-muted-foreground">טלפון וקוד אישי</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="phone">טלפון</Label>
          <Input
            id="phone"
            ref={phoneRef}
            type="tel"
            inputMode="tel"
            autoComplete="username"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="050-1234567"
            dir="ltr"
            autoFocus
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="pin">קוד אישי</Label>
          <Input
            id="pin"
            ref={pinRef}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
            dir="ltr"
            className="text-center text-lg tracking-widest"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              נכנס…
            </>
          ) : (
            "כניסה"
          )}
        </Button>
      </form>
    </main>
  );
}
