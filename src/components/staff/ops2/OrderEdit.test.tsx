import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { opsFetch } from "@/lib/staff/ops/client";
import type { StaffOrder } from "@/lib/staff/ops/types";
import { OrderEdit } from "./OrderEdit";

vi.mock("@/lib/staff/ops/client", async (load) => ({ ...(await load<object>()), opsFetch: vi.fn() }));
afterEach(cleanup);

const base = {
  id: "x", status: "approved", order_type: "live", customer_name: "רות", customer_phone: "0501234567", items: [{ productId: "r", title: "ורדים", qty: 1, price: 50 }],
  total_amount: 40, delivery_fee: 0, delivery_type: "pickup", fulfillment_type: "pickup", delivery_address: null, payment_method: "bit", pickup_stall_id: "s", notes: null, greeting_note: null,
} as unknown as StaffOrder;
const stalls = [{ id: "s", name: "מרכז", is_pickup_point: true, is_delivery_point: true }];
let sent: Record<string, unknown>[];
let fail: string | null;

function Page({ start = base }: { start?: StaffOrder }) {
  const [o, setO] = React.useState(start);
  return <OrderEdit order={o} stalls={stalls} onPatch={setO} />;
}

describe("OrderEdit", () => {
  beforeEach(() => {
    sent = [];
    fail = null;
    let row: Record<string, unknown> = { ...base };
    vi.mocked(opsFetch).mockImplementation((async (_url: string, init?: { body?: Record<string, unknown> }) => {
      if (!init?.body) return { products: [{ id: "r", title: "ורדים", price: 50 }, { id: "h", title: "חמניות", price: 60 }] };
      sent.push(init.body);
      if (fail) throw new Error(fail);
      const b = { ...init.body };
      if (b.items) {
        const price: Record<string, number> = { r: 50, h: 60 };
        b.items = (b.items as { productId: string; qty: number }[]).map((i) => ({ ...i, title: i.productId === "r" ? "ורדים" : "חמניות", price: price[i.productId] }));
        b.total_amount ??= (b.items as { qty: number; price: number }[]).reduce((a, i) => a + i.qty * i.price, 0);
      }
      if (b.fulfillment) b.fulfillment_type = b.delivery_type = b.fulfillment;
      row = { ...row, ...b };
      return { order: row };
    }) as never);
  });

  it("adds a bouquet, and undo returns the price that was set by hand", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "הוספת זר להזמנה" }));
    fireEvent.click(await screen.findByRole("button", { name: /חמניות/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ביטול" }));
    await waitFor(() => expect(sent.length).toBe(2));
    expect(sent[0]).toEqual({ items: [{ productId: "r", qty: 1 }, { productId: "h", qty: 1 }] });
    expect(sent[1]).toEqual({ items: [{ productId: "r", qty: 1 }], total_amount: 40 });
  });

  it("the last bouquet can't be taken off", () => {
    render(<Page />);
    expect((screen.getByRole("button", { name: "פחות" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a name saves on leaving the field; an empty one says so and isn't sent", async () => {
    render(<Page />);
    const name = screen.getByRole("textbox", { name: "שם" });
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.blur(name);
    await screen.findByText("כתבו שם");
    expect(sent).toEqual([]);
    fireEvent.change(name, { target: { value: "רותי" } });
    fireEvent.blur(name);
    await waitFor(() => expect(sent).toEqual([{ customer_name: "רותי" }]));
  });

  it("a delivery waits for the address, then saves both together", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("tab", { name: "משלוח" }));
    expect(sent).toEqual([]);
    const address = screen.getByRole("textbox", { name: "כתובת למשלוח" });
    fireEvent.change(address, { target: { value: "הרצל 1" } });
    fireEvent.blur(address);
    await waitFor(() => expect(sent).toEqual([{ fulfillment: "delivery", pickup_stall_id: "s", delivery_address: "הרצל 1" }]));
  });

  it("a refused change says why", async () => {
    fail = "ורדים אזל";
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "עוד" }));
    await screen.findByText("ורדים אזל");
  });

  it("a cancelled order: bouquets and price are only read", () => {
    render(<Page start={{ ...base, status: "cancelled" }} />);
    expect(screen.queryByRole("button", { name: "עוד" })).toBeNull();
    expect(screen.getByText(/קודם משחזרים/)).toBeTruthy();
  });
});
