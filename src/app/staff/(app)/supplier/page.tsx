import { requireStaffPage } from "@/lib/staff/page-guard";
import { SupplierDesk } from "@/components/staff/owner2/SupplierDesk";
import { Preload } from "@/components/staff/Preload";
import { preload } from "@/lib/staff/preload-server";

export const dynamic = "force-dynamic";

/** "הזמנה מהספק": the owners' only (owner's decision 2026-12-08). */
export default async function SupplierPage() {
  await requireStaffPage("supplier");
  const data = await preload(["/api/staff/supplier", "/api/staff/supplier/weeks?week=current"]);
  return (
    <Preload data={data}>
      <SupplierDesk />
    </Preload>
  );
}
