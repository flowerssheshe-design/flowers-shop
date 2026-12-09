import type { SalesSummary } from "@/lib/staff/work/sales";

export type StallProduct = {
  id: string;
  title: string;
  image_url: string | null;
  price_standard: number;
  stock: number;
  initial_stock: number;
};

export type StallSale = {
  id: string;
  created_at: string;
  items: { productId: string; title: string; qty: number; price: number }[];
  total_amount: number;
  payment_method: "cash" | "bit" | "paybox" | null;
  status: string;
  sold_by: string | null;
};

export type Checklist = {
  kind: "open" | "close";
  checked_item_ids: string[];
  notes: string | null;
  created_at: string;
} | null;

export type PickupOrder = {
  id: string;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  items: { title: string; qty: number }[];
  total_amount: number;
  payment_method: string | null;
  notes: string | null;
  greeting_note: string | null;
  /** "approved" = waiting, "completed" = handed over. */
  status?: string;
};

export type StallData = {
  today: string;
  canChooseStall: boolean;
  /** Friday: sales are open. */
  canSell?: boolean;
  stalls: { id: string; name: string; location: string | null }[];
  bit: { number: string; qr_url: string; group_url?: string };
  stall: { id: string; name: string; location: string | null; is_open: boolean } | null;
  products?: StallProduct[];
  sales?: StallSale[];
  summary?: SalesSummary;
  writeoffs?: { id: string; product_id: string; title: string; qty: number; reason: string; created_at: string }[];
  equipment?: { id: string; name: string }[];
  checklists?: { open: Checklist; close: Checklist };
  pickupOrders?: PickupOrder[];
  /** Today's website orders from this stall (pickup or delivery), for the "new order" popup. */
  newOrders?: NewStallOrder[];
  /** The seller's counts today (migration 061). */
  counts?: { open: StallCount | null; close: StallCount | null };
  /** False before migration 061. */
  countsReady?: boolean;
  /** What the driver marked "הורדתי" here today. */
  dropped?: Record<string, number> | null;
  /** What the driver is to drop here (the split), before "הורדתי". */
  planned?: Record<string, number> | null;
  deliveryOrders?: DeliveryAtStall[];
  /** The other active stalls, for "העברתי לדוכן אחר". */
  otherStalls?: { id: string; name: string }[];
  /** What this stall gave to other stalls today. */
  given?: { id: string; to_stall_id: string; product_id: string; qty: number; created_at: string }[];
};

export type StallCount = { kind: "open" | "close"; counts: Record<string, number>; cash_counted: number | null; created_at: string };

export type DeliveryAtStall = PickupOrder & { with_courier: boolean; delivered: boolean };

export type NewStallOrder = {
  id: string;
  created_at: string;
  customer_name: string;
  items: { title: string; qty: number }[] | null;
  delivery: boolean;
  paid: boolean;
};
