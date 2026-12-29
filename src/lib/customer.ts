import type { SessionUser } from "@/types";

/** /api/account/me's answer. */
export type Customer = {
  user: SessionUser | null;
  qualifies: boolean;
  discountPercent: number;
  completedCount: number;
};

export const GUEST: Customer = { user: null, qualifies: false, discountPercent: 0, completedCount: 0 };

/** Sent on the window after signing out, so the page forgets the customer. */
export const SIGNED_OUT_EVENT = "customer-signed-out";
