import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { opsFetch } from "@/lib/staff/ops/client";
import type { StaffOrder } from "@/lib/staff/ops/types";
import { ToastProvider } from "@/components/ui/toaster";
import { NewOrder } from "./NewOrder";
import { OrderEdit } from "./OrderEdit";

vi.mock("@/lib/staff/ops/client", async (load) => ({ ...(await load<object>()), opsFetch: vi.fn() }));
afterEach(cleanup);

const stalls = [{ id: "s", name: "דוכן פינתי", is_pickup_point: true, is_delivery_point: true }];
let sent: Record<string, unknown>[];
const saved = vi.fn();

describe("NewOrder", () => {
  beforeEach(() => {
    sent = [];
    saved.mockClear();
    vi.mocked(opsFetch).mockImplementation((async (url: string, init?: { body?: Record<string, unknown> }) => {
      if (init?.body) return sent.push(init.body), {};
      if (url.includes("for=")) return { discountPercent: 10 };
      return { customers: [{ name: "גל", phone: "0501111111", address: null, user_id: "u", orders: 4 }], products: [{ id: "r", title: "ורדים", price: 50 }], memberPercent: 10 };
    }) as never);
    render(<ToastProvider><NewOrder stalls={stalls} weekStart="2026-12-27" onBack={() => {}} onSaved={saved} /></ToastProvider>);
  });
  const create = () => screen.getByRole("button", { name: /ליצור הזמנה/ }) as HTMLButtonElement;

  it("a searched number becomes a new customer, and says what is missing", async () => {
    await screen.findByText("ורדים");
    fireEvent.change(screen.getByLabelText("חיפוש לקוח"), { target: { value: "0529999999" } });
    fireEvent.click(screen.getByRole("button", { name: /לקוח חדש/ }));
    expect((screen.getByLabelText("טלפון") as HTMLInputElement).value).toBe("0529999999");
    expect(create().disabled).toBe(true);
    expect(screen.getByText("עוד חסר: שם, זר")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("שם"), { target: { value: "נועה" } });
    fireEvent.click(screen.getByRole("button", { name: "עוד" }));
    fireEvent.click(create());
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({ customer_name: "נועה", customer_phone: "0529999999", fulfillment: "pickup", pickup_stall_id: "s", discount_percent: null, items: [{ productId: "r", qty: 1, price: null }] });
  });

  it("a regular customer gets their discount, and delivery needs an address", async () => {
    fireEvent.click(await screen.findByRole("button", { name: /גל/ }));
    fireEvent.click(await screen.findByRole("button", { name: "עוד" }));
    await waitFor(() => expect(create().textContent).toContain("45"));
    fireEvent.click(screen.getByRole("tab", { name: "משלוח" }));
    expect(create().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("כתובת"), { target: { value: "הרצל 5, ירוחם" } });
    fireEvent.click(create());
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]).toMatchObject({ user_id: "u", discount_percent: 10, fulfillment: "delivery", pickup_stall_id: null, delivery_address: "הרצל 5, ירוחם" });
  });
});

describe("OrderEdit for the orders manager", () => {
  const o = { id: "x", status: "approved", order_type: "live", customer_name: "רות", customer_phone: "0501234567", items: [{ productId: "r", title: "ורדים", qty: 1, price: 50 }], total_amount: 50, delivery_fee: 0, fulfillment_type: "pickup", delivery_type: "pickup", payment_method: "bit", pickup_stall_id: "s" } as unknown as StaffOrder;

  it("no price or payment to change, and a finished order is only read", () => {
    const { rerender } = render(<OrderEdit order={o} stalls={stalls} onPatch={() => {}} owner={false} />);
    expect(screen.queryByLabelText("מחיר ההזמנה")).toBeNull();
    expect(screen.queryByRole("tab", { name: "מזומן" })).toBeNull();
    expect(screen.getByRole("button", { name: "הוספת זר להזמנה" })).toBeTruthy();
    rerender(<OrderEdit order={{ ...o, status: "completed" } as StaffOrder} stalls={stalls} onPatch={() => {}} owner={false} />);
    expect(screen.queryByRole("button", { name: "הוספת זר להזמנה" })).toBeNull();
    expect((screen.getByLabelText("שם") as HTMLInputElement).readOnly).toBe(true);
  });
});
