// "רוצים לעבוד": the owner's decision about a sign-up. The rules only; the
// route gives the reads and writes (tested in applications.test.ts).

import type { WorkType } from "@/lib/staff/access";
import { cleanJobs } from "./join";

/** An employee that already has the phone of a sign-up. */
export type KnownEmployee = {
  id: string;
  full_name: string;
  is_active: boolean;
  role: string;
  roles?: string[] | null;
  work_types: string[] | null;
};

/** What the owner sees. Never the hash. */
export type ApplicationView = {
  id: string;
  full_name: string;
  phone: string;
  work_types: WorkType[];
  created_at: string;
  /** Someone in the team already has this phone. */
  known: { name: string; active: boolean; blocked: boolean } | null;
};

export type ApplicationsResponse = { ready: boolean; applications: ApplicationView[] };

/** "created" = a new worker; "added" = someone in the team got the jobs; "back" = an inactive worker is active again. */
export type ApproveResult = "created" | "added" | "back" | "already";

export type ApplicationRow = {
  id: string;
  full_name: string;
  phone: string;
  work_types: string[] | null;
  status: string;
  pin_hash?: string | null;
  created_at?: string;
};

/** Holds a responsibility (owner, ops manager, approves orders). */
const hasResponsibility = (e: KnownEmployee) => e.role !== "worker" || (e.roles ?? []).some((r) => r !== "worker");

/** An inactive manager never comes back from here: that would hand out a responsibility. */
const blocked = (e: KnownEmployee) => !e.is_active && hasResponsibility(e);

export function viewApplications(rows: ApplicationRow[], employees: (KnownEmployee & { phone: string | null })[]): ApplicationView[] {
  const byPhone = new Map(employees.filter((e) => e.phone).map((e) => [e.phone, e]));
  return rows.map((r) => {
    const e = byPhone.get(r.phone);
    return {
      id: String(r.id),
      full_name: r.full_name,
      phone: r.phone,
      work_types: cleanJobs(r.work_types),
      created_at: String(r.created_at ?? ""),
      known: e ? { name: e.full_name, active: e.is_active, blocked: blocked(e) } : null,
    };
  });
}

/** The reads and writes. Each one throws when it fails, unless it says otherwise. */
export type DecideIo = {
  application: (id: string) => Promise<ApplicationRow | null>;
  /** Also a deleted one: `deleted` says so. */
  employeeById: (id: string) => Promise<{ deleted: boolean } | null>;
  employeeByPhone: (phone: string) => Promise<KnownEmployee | null>;
  /** False when the id or the phone is already taken. */
  createWorker: (row: { id: string; full_name: string; phone: string; pin_hash: string; work_types: WorkType[] }) => Promise<boolean>;
  /** Jobs and being active only: never the code, the name or a role. */
  setJobs: (employeeId: string, workTypes: WorkType[]) => Promise<void>;
  /** The pay of their job, from the owner's own settings. Never throws. */
  givePay: (employeeId: string, workTypes: WorkType[]) => Promise<void>;
  /** Marks the sign-up and clears its hash. */
  approved: (id: string, employeeId: string) => Promise<void>;
  /** False when it was decided meanwhile. */
  declined: (id: string) => Promise<boolean>;
};

type Fail = { ok: false; status: 400 | 404 | 409; error: string };
const no = (status: Fail["status"], error: string): Fail => ({ ok: false, status, error });
const GONE = "ההרשמה הזאת לא נמצאה. רעננו את הדף.";

/**
 * Approves a sign-up. The new employee gets the sign-up's own id, so a double
 * tap, a retry after a failure in the middle, or two owners at once can never
 * make two: the second finds the first by its id and only finishes the work.
 */
export async function approveApplication(io: DecideIo, id: string, chosen?: unknown): Promise<{ ok: true; result: ApproveResult } | Fail> {
  const app = await io.application(id);
  if (!app) return no(404, GONE);
  if (app.status === "approved") return { ok: true, result: "already" };
  if (app.status !== "new") return no(409, "ההרשמה הזאת כבר נדחתה. אפשר לבקש להירשם שוב.");
  const jobs = cleanJobs(chosen === undefined ? app.work_types : chosen);
  if (jobs.length === 0) return no(400, "בחרו לפחות עבודה אחת");

  const finishOwn = async (made: { deleted: boolean }): Promise<{ ok: true; result: ApproveResult } | Fail> => {
    if (made.deleted) return no(409, "העובד הזה כבר נמחק מהצוות. אפשר לדחות את ההרשמה.");
    await io.givePay(app.id, jobs);
    await io.approved(app.id, app.id);
    return { ok: true, result: "created" };
  };

  // Made by an approval that did not get to its end.
  const made = await io.employeeById(app.id);
  if (made) return finishOwn(made);

  let known = await io.employeeByPhone(app.phone);
  if (!known) {
    if (!app.pin_hash) return no(409, "נרשמו פעמיים עם הטלפון הזה ועם קוד אחר. התקשרו לוודא מי זה, והוסיפו את העובד בעצמכם עם קוד חדש.");
    const created = await io.createWorker({ id: app.id, full_name: app.full_name, phone: app.phone, pin_hash: app.pin_hash, work_types: jobs });
    if (created) return finishOwn({ deleted: false });
    // Taken in this very moment: by the other tap (same id), or by someone added with this phone.
    const twin = await io.employeeById(app.id);
    if (twin) return finishOwn(twin);
    known = await io.employeeByPhone(app.phone);
    if (!known) return no(409, "עוד מישהו שינה את זה עכשיו. נסו שוב.");
  }

  // The phone belongs to someone in the team. Anyone could have typed it at /join, so
  // their code, name and responsibilities stay as they are; they only get the jobs.
  if (blocked(known)) return no(409, `${known.full_name} כבר רשום כמנהל לא פעיל. מחזירים אותו מכרטיס העובד.`);
  await io.setJobs(known.id, cleanJobs([...(known.work_types ?? []), ...jobs]));
  await io.approved(app.id, known.id);
  return { ok: true, result: known.is_active ? "added" : "back" };
}

export async function declineApplication(io: Pick<DecideIo, "application" | "declined">, id: string): Promise<{ ok: true } | Fail> {
  if (await io.declined(id)) return { ok: true };
  const app = await io.application(id);
  if (!app) return no(404, GONE);
  // A second tap.
  return app.status === "declined" ? { ok: true } : no(409, "ההרשמה הזאת כבר אושרה.");
}
