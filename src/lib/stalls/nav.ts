// "נווט" to a stall (owner, 2026-12-10): easy for the driver and the pickup customer.
// By the written address for now; a map point may come later.

export type NavTarget = { name: string; location?: string | null };

/** A Waze link that opens the app on phones (and the website elsewhere), or null with no address. */
export function wazeUrl(t: NavTarget): string | null {
  const q = (t.location ?? "").trim();
  if (!q) return null;
  return `https://waze.com/ul?q=${encodeURIComponent(q)}&navigate=yes`;
}
