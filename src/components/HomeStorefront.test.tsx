import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HomeStorefront } from "./HomeStorefront";
import { SIGNED_OUT_EVENT } from "@/lib/customer";

vi.mock("@/components/Storefront", () => ({
  Storefront: (p: { products: { price_standard: number }[]; user: { fullName: string } | null; discountPercent: number }) => (
    <p>{p.user ? `${p.user.fullName} ${p.discountPercent}` : "אורח"}{p.products.map((x) => ` ₪${x.price_standard}`)}</p>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows the page as a guest, then the customer, and forgets them on sign-out", async () => {
  const me = { user: { id: "u", fullName: "לקוחה" }, qualifies: true, discountPercent: 10, completedCount: 3 };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(me))));
  const first = render(<HomeStorefront products={[]} stock={null} />);
  expect(screen.getByText("אורח")).toBeInTheDocument();
  expect(await screen.findByText("לקוחה 10")).toBeInTheDocument();

  act(() => void window.dispatchEvent(new Event(SIGNED_OUT_EVENT)));
  expect(screen.getByText("אורח")).toBeInTheDocument();

  first.unmount();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
  render(<HomeStorefront products={[]} stock={null} />);
  expect(screen.getByText("אורח")).toBeInTheDocument();
});

it("replaces an old price on the ready page with the price of right now", async () => {
  const flower = (price_standard: number) => ({ id: "p", title: "זר", price_standard }) as never;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/products" ? new Response(JSON.stringify({ products: [flower(77)] })) : new Response("", { status: 500 }),
    ),
  );
  render(<HomeStorefront products={[flower(60)]} stock={null} />);
  expect(screen.getByText("אורח ₪60")).toBeInTheDocument();
  expect(await screen.findByText("אורח ₪77")).toBeInTheDocument();
});
