import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { PUBLIC_PRODUCT_COLUMNS } from "@/lib/public-product";
import type { Product } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  if (!SUPABASE_CONFIGURED) {
    return NextResponse.json({ products: [] });
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
if (error) {
      return NextResponse.json(
        { error: "שגיאה בטעינת מוצרים" },
        { status: 500 },
      );
    }
    return NextResponse.json({ products: ((data as unknown as Product[]) ?? []).filter((p) => p.show_on_site !== false) });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "שגיאת שרת" }, { status: 500 });
  }
}
