import { GROUP_LABELS, GROUP_ORDER, menuSections } from "@/lib/staff/access";
import { requireStaffPage } from "@/lib/staff/page-guard";
import { tabsFor } from "@/lib/staff/shell";
import { MoreView } from "@/components/staff/owner2/MoreView";

export const dynamic = "force-dynamic";

/** The owner's "עוד" tab: every page that has no tab of its own, by topic, and "לעבוד כמו". */
export default async function MorePage() {
  const { employee } = await requireStaffPage("more");
  const inTabs = new Set(tabsFor(employee).map((t) => t.href));
  const items: { key: string; href: string; label: string; group: string }[] = menuSections(employee)
    .filter((s) => !inTabs.has(s.href))
    .map((s) => ({ key: s.key, href: s.href, label: s.label, group: s.group }));
  // The full week dashboard (the old home page) stays one tap away.
  items.unshift({ key: "dashboard-full", href: "/staff?full=1", label: "השבוע עכשיו, כל הפירוט", group: "overview" });
  return <MoreView items={items} groups={GROUP_ORDER.map((g) => ({ key: g, label: GROUP_LABELS[g] }))} />;
}
