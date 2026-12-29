import "server-only";

/**
 * Sends a staff page's data with the page itself instead of a client fetch
 * after hydration (one slow round trip less per page).
 *
 * The page calls the very same GET handler the client would call, in this
 * process (no HTTP): same guard, same queries, same caches, same error
 * handling. The session read is shared with the page (React cache), and the
 * handlers' own writes (budget carry, supplier auto-mark) run exactly once per
 * page view, as they did when the client fetched them; the client then skips
 * its first fetch for that URL.
 *
 * A failed or refused load is simply left out: the client fetches it as before.
 */
type Handler = (req: Request) => Promise<Response>;
type RouteModule = { GET: Handler };

const ROUTES: Record<string, () => Promise<RouteModule>> = {
  "/api/staff/schedule": () => import("@/app/api/staff/schedule/route") as Promise<RouteModule>,
  "/api/staff/schedule/pay": () => import("@/app/api/staff/schedule/pay/route") as Promise<RouteModule>,
  "/api/staff/orders": () => import("@/app/api/staff/orders/route") as Promise<RouteModule>,
  "/api/staff/stock-requests": () => import("@/app/api/staff/stock-requests/route") as Promise<RouteModule>,
  "/api/staff/closing": () => import("@/app/api/staff/closing/route") as Promise<RouteModule>,
  "/api/staff/closing/friday": () => import("@/app/api/staff/closing/friday/route") as Promise<RouteModule>,
  "/api/staff/supply": () => import("@/app/api/staff/supply/route") as Promise<RouteModule>,
  "/api/staff/money": () => import("@/app/api/staff/money/route") as Promise<RouteModule>,
  "/api/staff/team": () => import("@/app/api/staff/team/route") as Promise<RouteModule>,
  "/api/staff/supplier": () => import("@/app/api/staff/supplier/route") as Promise<RouteModule>,
  "/api/staff/supplier/weeks": () => import("@/app/api/staff/supplier/weeks/route") as Promise<RouteModule>,
  "/api/staff/inventory/split": () => import("@/app/api/staff/inventory/split/route") as Promise<RouteModule>,
  "/api/staff/stall": () => import("@/app/api/staff/stall/route") as Promise<RouteModule>,
  "/api/staff/deliveries": () => import("@/app/api/staff/deliveries/route") as Promise<RouteModule>,
  "/api/staff/me/summary": () => import("@/app/api/staff/me/summary/route") as Promise<RouteModule>,
  "/api/staff/me/friday": () => import("@/app/api/staff/me/friday/route") as Promise<RouteModule>,
  "/api/staff/me/link": () => import("@/app/api/staff/me/link/route") as Promise<RouteModule>,
  "/api/staff/orders/regulars": () => import("@/app/api/staff/orders/regulars/route") as Promise<RouteModule>,
  "/api/staff/tasks": () => import("@/app/api/staff/tasks/route") as Promise<RouteModule>,
  "/api/staff/week-tasks": () => import("@/app/api/staff/week-tasks/route") as Promise<RouteModule>,
  "/api/staff/requests": () => import("@/app/api/staff/requests/route") as Promise<RouteModule>,
  "/api/staff/summary": () => import("@/app/api/staff/summary/route") as Promise<RouteModule>,
  "/api/staff/payroll/week": () => import("@/app/api/staff/payroll/week/route") as Promise<RouteModule>,
  "/api/staff/work-requests": () => import("@/app/api/staff/work-requests/route") as Promise<RouteModule>,
  "/api/staff/applications": () => import("@/app/api/staff/applications/route") as Promise<RouteModule>,
  "/api/staff/stalls": () => import("@/app/api/staff/stalls/route") as Promise<RouteModule>,
};

export type Preloaded = Record<string, unknown>;

/** When the server loaded it: a page kept in the browser shows it at once, then fetches again. */
export const PRELOADED_AT = "__at";

/** Loads all the URLs together. Keys are the exact URLs the client views ask for. */
export async function preload(urls: string[]): Promise<Preloaded> {
  const out: Preloaded = { [PRELOADED_AT]: Date.now() };
  await Promise.all(
    urls.map(async (url) => {
      const route = ROUTES[url.split("?")[0]];
      if (!route) return;
      try {
        const res = await (await route()).GET(new Request(new URL(url, "http://staff.local")));
        if (res.ok) out[url] = await res.json();
      } catch (e) {
        console.error("staff preload", url, e);
      }
    }),
  );
  return out;
}
