"use client";

import { useRouter } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { LoginDialog } from "@/components/LoginDialog";
import { useState, useRef } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { useSystemSettings } from "@/lib/useSystemSettings";

export function LoginPageView() {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const loggedInRef = useRef(false);
  const threshold = Number(useSystemSettings().club_discount_threshold ?? 0) || 0;

  return (
    <>
      <SiteHeader cartCount={0} onCartClick={() => router.push("/#store")} user={null} />
      <main id="main" className="min-h-[60vh] bg-background">
      <section className="container max-w-xl py-12 text-center">
        <h1 className="brand-serif text-3xl font-bold text-primary sm:text-4xl">
          התחברות / הרשמה
        </h1>
        <div className="divider-gold mx-auto mt-2 h-px w-24" />
        <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
          נרשמים עם שם, אימייל וסיסמה, ומקבלים גישה לפרטי החשבון ולהיסטוריית ההזמנות
          {threshold > 0 ? `, והנחת קונה קבוע אחרי ${threshold} הזמנות` : ""}.
        </p>
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-12 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow hover:bg-primary/90"
          >
            פתח טופס התחברות
          </button>
        </div>
      </section>

      <LoginDialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v && !loggedInRef.current) {
            router.push("/");
          }
        }}
        onSuccess={() => {
          loggedInRef.current = true;
          window.location.href = "/profile";
        }}
      />
      </main>
      <SiteFooter />
    </>
  );
}