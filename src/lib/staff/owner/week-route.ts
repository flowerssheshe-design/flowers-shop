import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { requireStaff } from "@/lib/staff/guard";
import { badRequest, notConfigured, readJson, serverError } from "./api";
import { WeekActionError } from "./week-close";

type Session = { employee: { id: string } };

/**
 * Shared shell of the week edit page routes (/api/staff/week/[weekStart]/**):
 * owners only ("money"), a valid week, an optional zod body, and Hebrew
 * errors for the person on the screen (WeekActionError → 409).
 */
export async function weekRoute<S extends z.ZodTypeAny | null>(
  req: Request,
  weekStart: string,
  where: string,
  schema: S,
  run: (body: S extends z.ZodTypeAny ? z.infer<S> : null, session: Session) => Promise<unknown>,
): Promise<NextResponse> {
  const guard = await requireStaff("money");
  if (!guard.ok) return guard.response;
  const nc = notConfigured();
  if (nc) return nc;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return badRequest("שבוע לא תקין");
  let body: unknown = null;
  if (schema) {
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return badRequest(parsed.error.issues[0]?.message ?? "נתונים לא תקינים");
    body = parsed.data;
  }
  try {
    const out = await run(body as S extends z.ZodTypeAny ? z.infer<S> : null, guard.session as Session);
    return NextResponse.json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof WeekActionError) return NextResponse.json({ error: e.message }, { status: 409 });
    return serverError(where, e);
  }
}
