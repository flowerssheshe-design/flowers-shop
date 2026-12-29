"use client";

import { ProductCard } from "@/components/ProductCard";
import type { Product } from "@/types";
import { cardState, type SiteWeek } from "@/lib/site-week";

type Props = {
  products: Product[];
  qtyById: Record<string, number>;
  onQtyChange: (id: string, qty: number) => void;
  qualifiesForMember: boolean;
  discountPercent?: number;
  stockById?: Record<string, number>;
  /** Nothing can be ordered right now (a different message from "sold out"). */
  orderingClosed?: boolean;
  /** The part of the week (null before it loads, or before the API has it). */
  site?: SiteWeek | null;
  cartFriday?: string | null;
  onAdd?: (id: string, movesToNextFriday: boolean) => void;
  onRequest?: (p: Product) => void;
  /** Friday: where each bouquet can be had right now. */
  availableNow?: Record<string, string[]>;
};

export function ProductGrid({
  products,
  qtyById,
  onQtyChange,
  qualifiesForMember,
  discountPercent = 0,
  stockById = {},
  orderingClosed = false,
  site = null,
  cartFriday = null,
  onAdd,
  onRequest,
  availableNow = {},
}: Props) {
  if (products.length === 0) {
    return (
      <div className="rounded-2xl border border-primary/10 bg-card p-10 text-center text-muted-foreground shadow-sm">
        <p className="text-lg">לא נמצאו מוצרים פעילים כרגע.</p>
        <p className="mt-1 text-sm">חזרו מאוחר יותר או צרו קשר בוואטסאפ.</p>
      </div>
    );
  }

  return (
    <>
    {/* Flex, not grid: a last row that isn't full (five bouquets) sits in the middle. */}
    <div className="flex flex-wrap justify-center gap-6 [&>*]:w-full sm:[&>*]:w-[calc((100%-1.5rem)/2)] lg:[&>*]:w-[calc((100%-3rem)/3)]">
      {products.map((p, i) => (
        <ProductCard
          key={p.id}
          product={p}
          qty={qtyById[p.id] ?? 0}
          onChange={(q) => onQtyChange(p.id, q)}
          qualifiesForMember={qualifiesForMember}
          discountPercent={discountPercent}
          stock={stockById[p.id] ?? 0}
          priority={i < 3}
          orderingClosed={orderingClosed}
          state={site && cartFriday ? cardState(site, cartFriday, stockById[p.id] ?? 0) : undefined}
          onAdd={onAdd ? (moves) => onAdd(p.id, moves) : undefined}
          onRequest={onRequest && site?.phase === "friday" ? () => onRequest(p) : undefined}
          requestLabel="לבקש בכל זאת"
          availableNow={availableNow[p.id]}
        />
      ))}
    </div>
    {/* Once for the whole shop, not on every card. */}
    <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-muted-foreground">התמונות להמחשה בלבד.</p>
    </>
  );
}