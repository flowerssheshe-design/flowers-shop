import type { DeliveryType, PaymentMethod } from "@/types";

export const ORDER_STATE_KEY = "flowerswab_order_state";

export type OrderState = {
  qty: Record<string, number>;
  /** The Friday the cart is for (null = the default one). */
  friday?: string | null;
  checkout: {
    name: string;
    phone: string;
    address: string;
    notes: string;
    greetingNote?: string;
    deliveryType: DeliveryType;
    paymentMethod: PaymentMethod | "";
  };
  /** The order form was open: open it again after the login. */
  resume?: boolean;
  savedAt: number;
};

export function saveOrderState(state: Omit<OrderState, "savedAt">): void {
  try {
    sessionStorage.setItem(
      ORDER_STATE_KEY,
      JSON.stringify({ ...state, savedAt: Date.now() }),
    );
  } catch {
    // storage unavailable — silently ignore
  }
}

export function restoreOrderState(): OrderState | null {
  try {
    const raw = sessionStorage.getItem(ORDER_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OrderState;
  } catch {
    return null;
  }
}

export function clearOrderState(): void {
  try {
    sessionStorage.removeItem(ORDER_STATE_KEY);
  } catch {
    // ignore
  }
}
