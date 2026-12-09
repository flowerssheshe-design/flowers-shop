"use client";

// Puts the staff colors (.staff-theme in globals.css) on <html> while a staff
// page is open, so the page background, dialogs and toasts (rendered outside
// the page) get them too. Taken off again when leaving for the storefront.

import { useEffect } from "react";

export function StaffTheme() {
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("staff-theme");
    return () => html.classList.remove("staff-theme");
  }, []);
  return null;
}
