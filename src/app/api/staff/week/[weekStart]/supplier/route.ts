import { weekRoute } from "@/lib/staff/owner/week-route";
import { SupplierLineSchema, deleteSupplierLine, listWeekSupplier, saveSupplierLine } from "@/lib/staff/owner/week-edit-parts";
import { badRequest } from "@/lib/staff/owner/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { weekStart: string } };

export async function GET(req: Request, { params }: Ctx) {
  return weekRoute(req, params.weekStart, "week supplier", null, () => listWeekSupplier(params.weekStart));
}

/** Adds or changes one line (how many came, free, price). */
export async function PUT(req: Request, { params }: Ctx) {
  return weekRoute(req, params.weekStart, "week supplier PUT", SupplierLineSchema, (v) => saveSupplierLine(params.weekStart, v));
}

/** ?product_id=… removes that line. */
export async function DELETE(req: Request, { params }: Ctx) {
  const productId = new URL(req.url).searchParams.get("product_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return badRequest("זר לא תקין");
  return weekRoute(req, params.weekStart, "week supplier DELETE", null, () => deleteSupplierLine(params.weekStart, productId));
}
