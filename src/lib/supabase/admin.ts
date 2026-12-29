import "server-only";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from "@/lib/constants";

/**
 * While a page renders on the server, Next answers a repeated GET from memory
 * (dedupe-fetch), so a read after a write would still show the old rows: a
 * worker's page once made five links because it never saw the first. A request
 * with a signal is not deduplicated, so reads soon after any write carry one.
 */
const FRESH_MS = 10_000;
let lastWrite = 0;

export const noStoreFetch: typeof fetch = async (input, init) => {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") {
    const signal = init?.signal ?? (Date.now() - lastWrite < FRESH_MS ? new AbortController().signal : undefined);
    return fetch(input, { ...init, cache: "no-store", ...(signal ? { signal } : {}) });
  }
  lastWrite = Date.now();
  try {
    return await fetch(input, { ...init, cache: "no-store" });
  } finally {
    lastWrite = Date.now();
  }
};

export function createAdminClient() {
  return createAdmin(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: noStoreFetch,
    },
  });
}