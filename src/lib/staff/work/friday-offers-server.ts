import "server-only";
import { readPayDefaults } from "@/app/api/staff/payroll/shared";
import { courierPayFor, sellerPayFor } from "@/lib/staff/pay-defaults";
import { loadPayContext } from "@/lib/staff/owner/data";
import { ratePay } from "@/lib/staff/owner/week-plan";
import type { PayEmployee } from "@/lib/staff/payroll";
import type { WorkType } from "@/lib/staff/access";
import type { createAdminClient } from "@/lib/supabase/admin";
import { addDays } from "@/lib/staff/week";
import { offersFor, withPay, type MyRates } from "./friday-offers";
import { weekOfFriday, type MyFriday } from "./friday-requests";

type Admin = ReturnType<typeof createAdminClient>;

/** How far back to look for a job's usual hours. */
const BACK_DAYS = 42;

/** Adds the hours and this person's own pay to their Fridays. Nobody else's pay is read into the answer. */
export async function addOffers(admin: Admin, meId: string, jobs: WorkType[], fridays: MyFriday[]): Promise<MyFriday[]> {
  const dates = fridays.map((f) => f.date).sort();
  const weeks = dates.map(weekOfFriday);
  const [employee, defaults, ctx, shifts, saved] = await Promise.all([
    admin.from("employees").select("*").eq("id", meId).single(),
    readPayDefaults(admin),
    loadPayContext(admin, { employeeId: meId, strict: true }),
    admin.from("shifts").select("work_date, shift_type, start_time, end_time").gte("work_date", addDays(dates[0], -BACK_DAYS)).lte("work_date", dates[dates.length - 1]),
    admin.from("weekly_pay_allocations").select("week_start, amount").eq("employee_id", meId).in("week_start", weeks),
  ]);
  const error = employee.error ?? shifts.error ?? saved.error;
  if (error) throw error;
  const me = employee.data as unknown as PayEmployee;
  const courier = courierPayFor(defaults, meId);
  type Shift = { work_date: string; shift_type: string; start_time: string; end_time: string };
  // Only Fridays: another day's shift says nothing about these hours.
  const past = ((shifts.data ?? []) as Shift[])
    .map((s) => ({ ...s, work_date: String(s.work_date).slice(0, 10) }))
    .filter((s) => new Date(`${s.work_date}T12:00:00Z`).getUTCDay() === 5);
  return fridays.map((f) => {
    const weekStart = weekOfFriday(f.date);
    const rates: MyRates = {
      stall: sellerPayFor(defaults, meId),
      courier: courier === null ? null : { type: "per_shift", rate: courier },
      supply: ratePay({ ctx, weekStart }, me, "supply"),
      fold: ratePay({ ctx, weekStart }, me, "fold"),
    };
    const mine = ((saved.data ?? []) as { week_start: string; amount: number | string }[])
      .filter((a) => String(a.week_start).slice(0, 10) === weekStart)
      .reduce((n, a) => n + (Number(a.amount) || 0), 0);
    return { ...f, offers: offersFor(jobs, rates, past, f.date), placements: withPay(f.placements, rates, mine) };
  });
}
