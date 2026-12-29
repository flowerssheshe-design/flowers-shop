import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff/guard";
import { addDays } from "@/lib/staff/week";
import {
  computeEarningsByWeek,
  employeeForWeek,
  isOwnerEmployee,
  shiftHours,
  weeklyResponsibilityPay,
  orderPayRate,
  type PayEmployee,
  type PayShift,
} from "@/lib/staff/payroll";
import { dateSpanRange, monthSpan, weekStartsInSpan } from "@/lib/staff/work/ranges";
import { readPayout } from "@/lib/staff/payout";
import { sundayOf } from "@/lib/staff/pay-context";
import type { FridayPay } from "@/components/staff/work/MyPayCard";
import { jsonError, workContext } from "@/lib/staff/work/server";
import { loadPlacements } from "@/lib/staff/work/friday-requests-server";
import { loadPayContext } from "@/lib/staff/owner/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type ShiftRow = PayShift & {
  id: string;
  work_date: string;
  shift_type: string;
  stall_id: string | null;
  notes: string | null;
  stalls: { name: string } | null;
};

type MeRow = {
  id: string;
  role: string;
  roles?: string[] | null;
  pay_type: string | null;
  pay_rate: number | string | null;
  responsibility_pay?: number | string | null;
  order_pay?: number | string | null;
  fold_pay_type?: string | null;
  fold_pay_rate?: number | string | null;
  is_active?: boolean | null;
  deleted_at?: string | null;
  payout_method?: string | null;
  payout_note?: string | null;
};

/** Newer columns (037 roles/deleted_at, 038 responsibility_pay) are dropped when missing. */
const ME_SELECTS = [
  "id, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay, order_pay, fold_pay_type, fold_pay_rate, payout_method, payout_note",
  "id, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay, order_pay, fold_pay_type, fold_pay_rate",
  "id, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay, order_pay",
  "id, role, roles, pay_type, pay_rate, is_active, deleted_at, responsibility_pay",
  "id, role, roles, pay_type, pay_rate, is_active, deleted_at",
  "id, role, pay_type, pay_rate",
];

async function loadMe(
  admin: Awaited<ReturnType<typeof workContext>>["admin"],
  id: string,
): Promise<{ data: MeRow | null; error: unknown }> {
  let lastError: unknown = null;
  for (const columns of ME_SELECTS) {
    const { data, error } = await admin.from("employees").select(columns).eq("id", id).single();
    if (!error) return { data: data as unknown as MeRow, error: null };
    lastError = error;
  }
  return { data: null, error: lastError };
}

/** "My area": my shifts this week and next, my hours and (for paid staff) my earnings. */
export async function GET() {
  const guard = await requireStaff("me");
  if (!guard.ok) return guard.response;
  const me = guard.session.employee;

  try {
    const { admin, week, today } = await workContext();
    const month = monthSpan(today);
    const nextWeekEnd = addDays(week.weekStart, 13);
    // One query covers this week, next week and the whole month.
    // The week to be paid for is the calendar one: after Friday's closing the
    // business week is already the next, but the money comes on Saturday night.
    const payWeek = sundayOf(today);
    const from = [month.first, week.weekStart, payWeek].sort()[0];
    const to = month.last > nextWeekEnd ? month.last : nextWeekEnd;

    const fridays = [addDays(week.weekStart, 5), addDays(week.weekStart, 12)];
    const [empRes, shiftsRes, placements] = await Promise.all([
      loadMe(admin, me.id),
      admin
        .from("shifts")
        .select("id, employee_id, work_date, start_time, end_time, shift_type, stall_id, notes, stalls(name)")
        .eq("employee_id", me.id)
        .gte("work_date", from)
        .lte("work_date", to)
        .order("work_date", { ascending: true })
        .order("start_time", { ascending: true }),
      // The courier of the week has no shift, and still works on Friday.
      loadPlacements(admin, Array.from(new Set([addDays(payWeek, 5), ...fridays])), me.id).catch((e) => (console.error("me/summary courier:", e), null)),
    ]);
    if (empRes.error || !empRes.data) return jsonError("לא הצלחנו לטעון את הפרטים שלך", 500);
    if (shiftsRes.error) return jsonError("לא הצלחנו לטעון את המשמרות", 500);

    const row = empRes.data;
    const employee: PayEmployee = {
      id: String(row.id),
      role: String(row.role),
      roles: Array.isArray(row.roles) ? row.roles : null,
      pay_type: (row.pay_type ?? null) as PayEmployee["pay_type"],
      pay_rate: row.pay_rate === null || row.pay_rate === undefined ? null : Number(row.pay_rate),
      responsibility_pay: row.responsibility_pay ?? null,
      order_pay: row.order_pay ?? null,
      fold_pay_type: (row.fold_pay_type ?? null) as PayEmployee["fold_pay_type"],
      fold_pay_rate: row.fold_pay_rate ?? null,
      is_active: row.is_active ?? null,
      deleted_at: row.deleted_at ?? null,
    };
    const shifts = (shiftsRes.data ?? []) as unknown as ShiftRow[];
    const inSpan = (first: string, last: string) =>
      shifts.filter((s) => s.work_date >= first && s.work_date <= last);

    const toView = (s: ShiftRow) => ({
      id: s.id,
      work_date: s.work_date,
      start_time: s.start_time.slice(0, 5),
      end_time: s.end_time.slice(0, 5),
      shift_type: s.shift_type,
      stall_name: s.stalls?.name ?? null,
      notes: s.notes,
      hours: shiftHours(s),
    });

    const courierOn = (friday: string) =>
      (placements?.get(friday)?.get(me.id) ?? []).some((p) => p.kind === "courier")
        ? [{ id: `courier-${friday}`, work_date: friday, start_time: "", end_time: "", shift_type: "courier", stall_name: null, notes: null, hours: 0 }]
        : [];

    const weekShifts = inSpan(week.weekStart, week.weekEnd);
    const nextShifts = inSpan(addDays(week.weekStart, 7), nextWeekEnd);
    const monthShifts = inSpan(month.first, month.last);

    const isOwner = isOwnerEmployee(employee);
    let earnings: { week: ReturnType<typeof computeEarningsByWeek>; month: ReturnType<typeof computeEarningsByWeek> } | null =
      null;
    // The pay settings of this week (pay changes never rewrite earlier weeks).
    let payNow: PayEmployee = employee;
    let friday: FridayPay | null = null;

    if (!isOwner) {
      const weekRange = dateSpanRange(week.weekStart, week.weekEnd);
      const monthRange = dateSpanRange(month.first, month.last);
      const countDelivered = async (r: { from: string; to: string }) => {
        const { count, error } = await admin
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("delivered_by", me.id)
          .eq("status", "completed")
          .eq("delivery_type", "delivery")
          .gte("delivered_at", r.from)
          .lt("delivered_at", r.to);
        if (error) throw error;
        return count ?? 0;
      };
      const [weekDeliveries, monthDeliveries, allocRes, payContext] = await Promise.all([
        countDelivered(weekRange),
        countDelivered(monthRange),
        // What the shift manager gave me from the weekly budget. A week counts in
        // the month its Sunday falls in.
        admin
          .from("weekly_pay_allocations")
          .select("week_start, amount")
          .eq("employee_id", me.id)
          .gte("week_start", from)
          .lte("week_start", month.last > week.weekStart ? month.last : week.weekStart),
        // My pay history and one-off payments.
        loadPayContext(admin, { employeeId: me.id }),
      ]);
      const allocations = (allocRes.error ? [] : allocRes.data ?? []) as { week_start: string; amount: number | string }[];
      const allocByWeek = new Map<string, number>();
      for (const a of allocations) {
        allocByWeek.set(a.week_start, (allocByWeek.get(a.week_start) ?? 0) + (Number(a.amount) || 0));
      }
      // Each week is paid with the setting that applied in it. The budget share,
      // responsibility pay and one-off payments count once per business week; the
      // month counts the weeks whose Sunday falls in it.
      const monthWeeks = weekStartsInSpan(week.weekStart, month.first, month.last);
      earnings = {
        week: computeEarningsByWeek(employee, weekShifts, weekDeliveries, {
          weeks: [week.weekStart],
          allocations: allocByWeek,
          ctx: payContext,
        }),
        month: computeEarningsByWeek(employee, monthShifts, monthDeliveries, {
          weeks: monthWeeks,
          allocations: allocByWeek,
          ctx: payContext,
        }),
      };
      payNow = employeeForWeek(employee, payContext, week.weekStart);
      // What this Friday is worth, by the plan. Orders of my link are added on the screen (/me/link).
      const mineNow = inSpan(payWeek, addDays(payWeek, 6));
      const e = computeEarningsByWeek(employee, mineNow, 0, { weeks: [payWeek], allocations: allocByWeek, ctx: payContext });
      friday = {
        weekStart: payWeek,
        work: Math.round((e.amount - e.fromOrders - e.fromResponsibility - e.fromEntries) * 100) / 100,
        responsibility: e.fromResponsibility,
        extras: e.fromEntries,
        hasShift: mineNow.length > 0 || (placements?.get(addDays(payWeek, 5))?.get(me.id) ?? []).length > 0,
        paid: 0,
      };
    } else {
      // Owners see hours only.
      const hoursOf = (list: ShiftRow[]) => list.reduce((sum, s) => sum + shiftHours(s), 0);
      return NextResponse.json({
        isOwner,
        today,
        week: { start: week.weekStart, end: week.weekEnd },
        month,
        pay: null,
        earnings: null,
        hours: {
          week: Math.round(hoursOf(weekShifts) * 100) / 100,
          month: Math.round(hoursOf(monthShifts) * 100) / 100,
        },
        shifts: { thisWeek: [...weekShifts.map(toView), ...courierOn(fridays[0])], nextWeek: [...nextShifts.map(toView), ...courierOn(fridays[1])] },
      });
    }

    // What was really paid to me this calendar month ("שולם" on the pay page). Null before migration 046.
    const monthRange = dateSpanRange(month.first, month.last);
    const paidRes = await admin
      .from("payroll_payments")
      .select("id, week_start, amount, paid_at")
      .eq("employee_id", me.id)
      .gte("paid_at", monthRange.from)
      .lt("paid_at", monthRange.to)
      .order("paid_at", { ascending: false });
    const paidList = paidRes.error
      ? null
      : (paidRes.data ?? []).map((p) => ({
          id: String(p.id),
          week_start: String(p.week_start).slice(0, 10),
          amount: Number(p.amount) || 0,
          paid_at: String(p.paid_at),
        }));
    const paidThisMonth = paidList
      ? { total: Math.round(paidList.reduce((s, p) => s + p.amount, 0) * 100) / 100, payments: paidList }
      : null;

    if (friday) friday.paid = (paidList ?? []).filter((p) => p.week_start === payWeek).reduce((a, p) => a + p.amount, 0);

    // My own link to share (an order manager gets one by itself; migration 060).
    const linkRes = await admin
      .from("tracking_links")
      .select("slug")
      .eq("employee_id", me.id)
      .eq("is_active", true)
      .order("created_at")
      .limit(1);
    const myLink = !linkRes.error && linkRes.data?.[0] ? { slug: String(linkRes.data[0].slug) } : null;

    return NextResponse.json({
      isOwner,
      today,
      week: { start: week.weekStart, end: week.weekEnd },
      month,
      paidThisMonth,
      friday,
      // Null before migration 066.
      payout: row.payout_method === undefined ? null : readPayout(row),
      myLink,
      pay: {
        pay_type: payNow.pay_type,
        pay_rate: payNow.pay_rate === null || payNow.pay_rate === undefined ? null : Number(payNow.pay_rate),
        responsibility_pay: weeklyResponsibilityPay(payNow) || null,
        order_pay: orderPayRate(payNow) || null,
      },
      earnings,
      hours: { week: earnings.week.hours, month: earnings.month.hours },
      shifts: { thisWeek: [...weekShifts.map(toView), ...courierOn(fridays[0])], nextWeek: [...nextShifts.map(toView), ...courierOn(fridays[1])] },
    });
  } catch (e) {
    console.error("staff/me/summary failed:", e);
    return jsonError("שגיאת שרת. נסו שוב.", 500);
  }
}
