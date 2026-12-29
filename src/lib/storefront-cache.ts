import "server-only";
import { revalidatePath } from "next/cache";

/**
 * The home page is kept ready (see app/page.tsx). Call this after changing what
 * it shows (a bouquet or its price), so the next visitor gets it with the page.
 */
export function refreshStorefront(): void {
  try {
    revalidatePath("/");
  } catch (e) {
    // Outside a Next request (tests): nothing to refresh.
    if (process.env.NODE_ENV !== "test") console.error("refreshStorefront:", e);
  }
}
