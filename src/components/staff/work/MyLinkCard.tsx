"use client";

// "הקישור שלי": a line of the personal area's surface, with the number and one button
// that sends the link in WhatsApp; the line opens to the rest of the numbers.

import * as React from "react";
import { Copy, MessageCircle } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { Chevron, PartLine } from "@/components/staff/owner/payroll/FlowParts";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Muted, ils } from "@/components/staff/ui/kit";
import { SITE_URL } from "@/lib/constants";
import { copyText } from "@/lib/copy-text";
import { linkShareText, linkUrl, type LinkTotals, type MyLinkResponse } from "@/lib/staff/marketing/link-stats";

const ordersText = (n: number) => (n === 1 ? "הזמנה אחת" : `${n} הזמנות`);

/** What the owner sees when looking as a worker. */
export const DEMO_LINK: MyLinkResponse = { isOwner: false, link: { slug: "noa" }, off: false, rate: 5, week: { orders: 0, earned: 0 }, all: { orders: 5, earned: 25 }, waiting: 3, coming: 3 };

/** What this week's orders through the link add to the pay: the ones on their way too. */
export const linkMoney = (d: MyLinkResponse | null | undefined) => (d ? Math.round((d.week.earned + d.coming * d.rate) * 100) / 100 : 0);

export function MyLinkCard({ data, demo = false }: { data: MyLinkResponse | null; demo?: boolean }) {
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  // An extra in the personal area: while loading, or if it fails, the page goes on without it.
  if (!data?.link) return null;

  const url = linkUrl(SITE_URL, data.link.slug);
  const { week, all, rate, coming } = data;
  // Money shows only for someone who is paid for orders, so nobody is promised what isn't set.
  const paid = rate > 0 || all.earned > 0;
  const money = (t: LinkTotals) => (paid ? `${ordersText(t.orders)} · ${ils(t.earned)}` : ordersText(t.orders));
  const orders = week.orders + coming;
  const now =
    orders > 0
      ? `${ordersText(orders)} השבוע${paid ? ` · יעבירו לך ${ils(linkMoney(data))}` : ""}`
      : rate > 0
        ? `עוד אין הזמנות השבוע · ${ils(rate)} על כל אחת`
        : "עוד אין הזמנות השבוע";

  async function copy() {
    const ok = await copyText(url);
    toast(ok ? { title: "הקישור הועתק", variant: "success" } : { title: "לא הצלחנו להעתיק", description: url, variant: "error" });
  }

  return (
    <div className="border-t border-line first:border-t-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          className="flex min-h-[54px] min-w-0 flex-1 items-center gap-2 text-start"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium leading-5">הקישור שלי</span>
            <span className="block text-[13px] leading-[18px] tabular-nums text-muted-foreground">{now}</span>
          </span>
          <Chevron open={open} />
        </button>
        <a
          href={demo ? undefined : `https://wa.me/?text=${encodeURIComponent(linkShareText(url))}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="לשלוח את הקישור שלי בוואטסאפ"
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary/90"
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
          לשלוח
        </a>
      </div>
      {open && (
        <div id={id} className="border-t border-line pb-2 pt-1">
          <div className="flex items-center justify-between gap-2">
            <bdi dir="ltr" className="min-w-0 truncate text-[15px]">
              {url.replace(/^https?:\/\//, "")}
            </bdi>
            <IconButton label="להעתיק" className="-me-2 hover:bg-accent" onClick={() => void copy()}>
              <Copy className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          </div>
          <PartLine name="מההתחלה" amount={money({ orders: all.orders + coming, earned: Math.round((all.earned + coming * rate) * 100) / 100 })} />
          <Muted className="pt-1">
            {rate > 0 ? `${ils(rate)} על כל הזמנה שהגיעה ללקוח, עם השכר במוצ״ש. הזמנה לטלפון שלך לא נספרת.` : "כאן רואים כמה הזמינו דרך הקישור."}
          </Muted>
        </div>
      )}
    </div>
  );
}
