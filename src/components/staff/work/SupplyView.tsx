"use client";

import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Btn, Quiet } from "@/components/staff/ui/kit";
import { useStaffData } from "@/lib/staff/work/client";
import { DriverView, type DriverData } from "./DriverView";

/** The driver's Friday (/staff/supply): loads the week's supply data, polled. */
export function SupplyView() {
  const { data, error, loading, reload } = useStaffData<DriverData>("/api/staff/supply", 20_000);
  if (loading && !data) return <StaffPageHeader title="נהג" refresh={false} />;
  if (error && !data)
    return (
      <>
        <StaffPageHeader title="נהג" refresh={false} />
        <Quiet>
          {error}
          <Btn tone="outline" small className="mx-auto mt-3" onClick={() => void reload()}>
            לנסות שוב
          </Btn>
        </Quiet>
      </>
    );
  if (!data) return null;
  return <DriverView data={data} reload={() => void reload(true)} />;
}
