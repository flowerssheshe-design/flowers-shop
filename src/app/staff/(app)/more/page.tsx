import { GROUP_LABELS, GROUP_ORDER, menuSections } from "@/lib/staff/access";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { tabsFor } from "@/lib/staff/shell";
import { MoreView } from "@/components/staff/owner2/MoreView";

export const dynamic = "force-dynamic";

/** The owner's "עוד" tab: every page that has no tab of its own, by topic, and "לעבוד כמו". */
export default async function MorePage() {
  const { employee } = await requireStaffPage("more");
  const inTabs = new Set(tabsFor(employee).map((t) => t.href));
  const items = menuSections(employee)
    // The week's summary is a part of "השבוע" (owner, 2026-12-30).
    .filter((s) => !inTabs.has(s.href) && s.key !== "summary")
    .map((s) => ({ key: s.key, href: s.href, label: s.label, group: s.group }));
  return <MoreView items={items} groups={GROUP_ORDER.map((g) => ({ key: g, label: GROUP_LABELS[g] }))} />;
}
