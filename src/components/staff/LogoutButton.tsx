"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { T } from "@/lib/staff/labels";

/** Log out of the staff area (lives in "my area" now that there is no side menu). */
export function LogoutButton() {
  const router = useRouter();
  async function logout() {
    await fetch("/api/staff/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "staff" }),
    }).catch(() => {});
    router.replace("/staff/login");
    router.refresh();
  }
  return (
    <button
      type="button"
      onClick={logout}
      className="mt-8 inline-flex h-11 items-center gap-2 rounded-md border bg-card px-4 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {T.logout}
    </button>
  );
}
