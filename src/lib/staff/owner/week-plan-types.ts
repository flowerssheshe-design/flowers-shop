// "ניהול השבוע" inside "שכר" (owner, 2026-12-28): who works this Friday, how
// many hours, and what it will cost. The contract between
// /api/staff/payroll/week and WeekPlanSection.

export type WeekPlanKind = "stall" | "supply" | "fold" | "courier";

/** One place to fill on Friday. */
export type WeekPlanSlot = {
  /**
   * Names the row for as long as it exists: "stall:<stall id>:<shift id>",
   * "supply:<shift id>", "fold:<shift id>" or "courier". An empty place already
   * has the id its shift will get, so the key stays when someone is chosen.
   * Never by position: removing one seller doesn't rename the other.
   */
  key: string;
  kind: WeekPlanKind;
  label: string;
  stallId: string | null;
  employeeId: string | null;
  /** "HH:MM"; null for the courier, who has no hours. */
  start: string | null;
  end: string | null;
  /** What this slot pays now, as saved. Not changed by a new rate until the owner asks for it (`reprice`). */
  amount: number;
};

/** What one person can do and what they get for it. */
export type WeekPlanPerson = {
  id: string;
  name: string;
  kinds: WeekPlanKind[];
  /** Seller pay: their own, or the job's; null = the owner has not set one. */
  seller: { type: "hourly" | "per_shift"; rate: number } | null;
  /** Courier pay for the Friday: their own, or the job's; null = none set. Only a starting amount: the slot's amount can be typed. */
  courier: number | null;
  /** Their pay for the pickup and for folding (null = none set). */
  supply: { type: "hourly" | "per_shift"; rate: number } | null;
  fold: { type: "hourly" | "per_shift"; rate: number } | null;
};

export type WeekPlan = {
  weekStart: string;
  weekEnd: string;
  friday: string;
  isCurrentWeek: boolean;
  /** A closed week is shown and never changed here. */
  closed: boolean;
  slots: WeekPlanSlot[];
  people: WeekPlanPerson[];
  /** Fixed weekly pay (the ops manager and the like), shown in the total. */
  fixed: { id: string; name: string; label: string; amount: number }[];
  /** Budget money that belongs to no slot on Friday; kept until it is taken off on purpose (`removeElsewhere`). */
  elsewhere: number;
  /** The same by person. */
  elsewherePeople?: { id: string; name: string; amount: number }[];
  /** The part of the budget nobody got yet. It counts as pay; the first change here brings the budget down to what was given. */
  unsplit?: number;
  /** After a save: how much of that disappeared with it. */
  unsplitRemoved?: number;
  /** People whose pay is marked ✗ for this week: their slots cost nothing (weekPlanTotal). */
  skipped?: string[];
  /** By stall: when its seller closed it on Friday ("HH:MM"). Hourly pay is a forecast until then. */
  closedAt?: Record<string, string>;
  /** Pay of this week that is not in weekPlanTotal: bonuses, pay per order, a pickup on another day. */
  notIncluded?: number;
};

/** Who, when and how much, of one row. */
export type WeekPlanValue = {
  employeeId: string | null;
  start: string | null;
  end: string | null;
  amount: number | null;
};

/** One changed row. */
export type WeekPlanSaveRow = WeekPlanValue & {
  key: string;
  /** What the screen showed before the change. If the saved row is neither this nor the new one, someone else changed it. */
  base: WeekPlanValue;
  /** The place was shown empty: don't add a second person if someone else filled it. */
  placeEmpty?: boolean;
  /** Undo: `amount` is what was saved before, also when a rate is set. */
  restore?: boolean;
};

/** PUT /api/staff/payroll/week: only the rows that changed. The others are never touched or repriced. */
export type WeekPlanSave = {
  week: string;
  /** `amount`: typed (the courier, or a seller with no pay set); null = by the person's pay. */
  slots: WeekPlanSaveRow[];
  /** "לעדכן סכומים": every seller by the pay that is set now. */
  reprice?: boolean;
  /** Take this budget money off people who have it without a slot. */
  removeElsewhere?: string[];
};

/** Answer 409: the good rows were saved, these were not. `plan` is the week as it is now. */
export type WeekPlanConflict = { error: string; plan?: WeekPlan; rejected?: { key: string; error: string }[] };
