"use client";

// An order written by hand: who, which bouquets, how. One search finds a past
// customer or starts a new one, and the total waits by the button.

import * as React from "react";
import { Plus, Search, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Btn, Chip, Muted, Segmented, Stepper, ils } from "@/components/staff/ui/kit";
import { orderableFridays } from "@/lib/staff/order-week";
import { opsFetch } from "@/lib/staff/ops/client";
import { formatPhone } from "@/lib/shop";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";
import { PlacePicker } from "./OrderEdit";

type StallOpt = { id: string; name: string; is_pickup_point: boolean; is_delivery_point: boolean };
type Product = { id: string; title: string; price: number };
type Customer = { name: string; phone: string; address: string | null; user_id: string | null; orders: number };
type Found = { customers: Customer[]; products: Product[]; memberPercent?: number };

const INPUT = "min-h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground";
const LINE = "border-b border-line";
const HEAD = "mb-1 font-sans text-sm text-muted-foreground";
/** Past customers shown before searching. */
const SHOWN = 4;
const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};

export function NewOrder({ stalls, weekStart, onBack, onSaved }: { stalls: StallOpt[]; weekStart: string; onBack: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const fridays = React.useMemo(() => orderableFridays(weekStart, true), [weekStart]);
  const pickups = stalls.filter((s) => s.is_pickup_point);
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<Customer[] | null>(null);
  const [products, setProducts] = React.useState<Product[] | null>(null);
  const [loadError, setLoadError] = React.useState(false);
  const [again, setAgain] = React.useState(0);
  const [who, setWho] = React.useState<Customer | null>(null);
  /** Writing someone who isn't in the list. */
  const [fresh, setFresh] = React.useState(false);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [friday, setFriday] = React.useState(fridays[0]);
  // With one pickup stall there is nothing to choose.
  const [how, setHow] = React.useState<string>(pickups.length === 1 ? pickups[0].id : "");
  const [address, setAddress] = React.useState("");
  const [pay, setPay] = React.useState<"bit" | "paybox" | "cash">("bit");
  const [saving, setSaving] = React.useState(false);
  // Price: today's price, a regular customer's discount, or the manager's own price per bouquet.
  const [priceMode, setPriceMode] = React.useState<"regular" | "member" | "own">("regular");
  const [memberPercent, setMemberPercent] = React.useState(0);
  const [accountPercent, setAccountPercent] = React.useState<number | null>(null);
  const [own, setOwn] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      () => {
        opsFetch<Found>(`/api/staff/orders/manual?q=${encodeURIComponent(q)}`)
          .then((r) => {
            if (!live) return;
            setFound(r.customers);
            if (r.memberPercent != null) setMemberPercent(r.memberPercent);
            setProducts((p) => (p?.length ? p : r.products));
            setLoadError(false);
          })
          .catch(() => live && setLoadError(true));
      },
      q ? 300 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, again]);

  // A chosen customer with an account: the discount the website gives them sets the price.
  React.useEffect(() => {
    setAccountPercent(null);
    setPriceMode((m) => (m === "member" ? "regular" : m));
    if (!who?.user_id) return;
    let live = true;
    opsFetch<{ discountPercent: number }>(`/api/staff/orders/manual?for=${encodeURIComponent(who.user_id)}`)
      .then((r) => {
        if (!live) return;
        setAccountPercent(r.discountPercent);
        if (r.discountPercent > 0) setPriceMode((m) => (m === "own" ? m : "member"));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [who]);

  const discount = accountPercent && accountPercent > 0 ? accountPercent : memberPercent;
  const percent = priceMode === "member" ? discount : 0;
  const ownPrice = (id: string) => {
    const n = Number(own[id]);
    return priceMode === "own" && own[id] !== undefined && own[id] !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const priceOf = (p: Product) => ownPrice(p.id) ?? (percent ? Math.round((p.price * (100 - percent)) / 100) : p.price);
  const list = products ?? [];
  const picked = list.filter((p) => (qty[p.id] ?? 0) > 0);
  const total = picked.reduce((a, p) => a + priceOf(p) * (qty[p.id] ?? 0), 0);
  const custName = who ? who.name : fresh ? name.trim() : "";
  const custPhone = who ? who.phone : fresh ? phone.trim() : "";
  const delivery = how === "delivery";
  const missing = [
    !who && !fresh && "לקוח",
    fresh && custName.length < 2 && "שם",
    fresh && custPhone.replace(/\D/g, "").length < 9 && "טלפון",
    picked.length === 0 && "זר",
    !how && "איסוף או משלוח",
    delivery && address.trim().length < 3 && "כתובת",
  ].filter(Boolean) as string[];

  function choose(c: Customer) {
    setWho(c);
    setFresh(false);
    if (c.address) setAddress(c.address);
  }
  /** What was searched is already half of the new customer. */
  function startFresh() {
    const text = q.trim();
    if (/^[\d\s+-]+$/.test(text)) setPhone(text);
    else setName(text);
    setFresh(true);
  }

  async function save() {
    setSaving(true);
    try {
      await opsFetch("/api/staff/orders/manual", {
        method: "POST",
        body: {
          customer_name: custName,
          customer_phone: custPhone,
          user_id: who?.user_id ?? null,
          items: picked.map((p) => ({ productId: p.id, qty: qty[p.id], price: ownPrice(p.id) })),
          discount_percent: percent || null,
          for_friday: friday,
          fulfillment: delivery ? "delivery" : "pickup",
          pickup_stall_id: delivery ? null : how,
          delivery_address: delivery ? address.trim() : null,
          payment_method: pay,
        },
      });
      toast({ title: "ההזמנה נוצרה", variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StaffPageHeader title="הזמנה חדשה" onBack={onBack} refresh={false} />
      <form
        className="flex flex-col gap-7 lg:max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (missing.length === 0 && !saving) void save();
        }}
      >
        <section>
          {who ? (
            <div className={cn(LINE, "flex min-h-14 items-center justify-between gap-3")}>
              <span className="min-w-0">
                <span className="block truncate font-medium">{who.name}</span>
                <span className="block text-sm text-muted-foreground">
                  <bdi className="tabular-nums">{formatPhone(who.phone)}</bdi>
                  {accountPercent ? ` · ${accountPercent}% הנחה קבועה` : ""}
                </span>
              </span>
              <IconButton label="לבחור לקוח אחר" className="hover:bg-accent" onClick={() => setWho(null)}>
                <X className="size-5" aria-hidden="true" />
              </IconButton>
            </div>
          ) : fresh ? (
            <>
              <div className={cn(LINE, "flex items-center gap-3")}>
                <label htmlFor="new-name" className="w-14 shrink-0 text-sm text-muted-foreground">
                  שם
                </label>
                <input id="new-name" autoFocus={!name} className={INPUT} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
                <IconButton label="לבחור לקוח מהרשימה" className="hover:bg-accent" onClick={() => setFresh(false)}>
                  <X className="size-5" aria-hidden="true" />
                </IconButton>
              </div>
              <div className={cn(LINE, "flex items-center gap-3")}>
                <label htmlFor="new-phone" className="w-14 shrink-0 text-sm text-muted-foreground">
                  טלפון
                </label>
                <input id="new-phone" autoFocus={!!name && !phone} className={cn(INPUT, "text-right tabular-nums")} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" autoComplete="off" />
              </div>
            </>
          ) : (
            <>
              <label className="flex items-center gap-2.5 rounded-full border border-line bg-white px-4">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder="למי? שם או טלפון" aria-label="חיפוש לקוח" autoComplete="off" />
              </label>
              <div className="mt-1">
                {(q ? found ?? [] : (found ?? []).slice(0, SHOWN)).map((c) => (
                  <button key={c.phone} type="button" onClick={() => choose(c)} className={cn(LINE, "flex min-h-[52px] w-full items-center justify-between gap-3 text-start")}>
                    <span className="min-w-0 truncate">{c.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">
                      <bdi className="tabular-nums">{formatPhone(c.phone)}</bdi>
                    </span>
                  </button>
                ))}
                <button type="button" onClick={startFresh} className="flex min-h-[52px] w-full items-center gap-2 text-start">
                  <Plus className="size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{q.trim() ? `לקוח חדש: ${q.trim()}` : "לקוח חדש"}</span>
                </button>
              </div>
            </>
          )}
        </section>

        <section>
          <h2 className={HEAD}>זרים</h2>
          {loadError && !products ? (
            <button type="button" onClick={() => setAgain((n) => n + 1)} className="min-h-11 text-sm text-attention-ink underline underline-offset-2">
              הזרים לא נטענו. לנסות שוב
            </button>
          ) : !products ? (
            <Muted>{T.loading}</Muted>
          ) : (
            list.map((p) => {
              const n = qty[p.id] ?? 0;
              return (
                <div key={p.id} className={cn(LINE, "flex min-h-14 items-center justify-between gap-2 py-1")}>
                  <span className="min-w-0">
                    <span className={cn("block break-words", n > 0 && "font-medium")}>{p.title}</span>
                    {priceMode === "own" && n > 0 ? (
                      <label className="mt-0.5 inline-flex items-center gap-1 text-sm text-muted-foreground" dir="ltr">
                        ₪
                        <input
                          className="h-11 w-16 border-b border-input bg-transparent text-base text-foreground outline-none focus:border-primary"
                          value={own[p.id] ?? ""}
                          onChange={(e) => setOwn((x) => ({ ...x, [p.id]: e.target.value.replace(/[^\d.]/g, "") }))}
                          placeholder={String(p.price)}
                          inputMode="decimal"
                          aria-label={`מחיר ל${p.title}`}
                        />
                      </label>
                    ) : (
                      <span className="block text-sm text-muted-foreground">
                        {priceOf(p) !== p.price && <s className="me-1">{ils(p.price)}</s>}
                        {ils(priceOf(p))}
                      </span>
                    )}
                  </span>
                  <Stepper label={p.title} value={n} max={100} onChange={(v) => setQty((x) => ({ ...x, [p.id]: v }))} />
                </div>
              );
            })
          )}
          {picked.length > 0 && (
            <div className="mt-3">
              <Segmented
                label="מחיר"
                value={priceMode}
                onChange={setPriceMode}
                options={[
                  { key: "regular", label: "מחיר רגיל" },
                  ...(discount > 0 ? [{ key: "member" as const, label: `${discount}% הנחה` }] : []),
                  { key: "own", label: "מחיר אחר" },
                ]}
              />
            </div>
          )}
        </section>

        <section>
          <h2 className={cn(HEAD, "mb-1.5")}>איך מקבלים{fridays.length === 1 && ` · שישי ${short(fridays[0])}`}</h2>
          {fridays.length > 1 && (
            <div className="mb-1 flex flex-wrap gap-1.5">
              {fridays.map((f) => (
                <Chip key={f} on={friday === f} onClick={() => setFriday(f)}>
                  שישי {short(f)}
                </Chip>
              ))}
            </div>
          )}
          <PlacePicker value={how} stalls={pickups} onChange={setHow} />
          {delivery && (
            <div className={cn(LINE, "mt-1 flex items-center gap-3")}>
              <label htmlFor="new-address" className="w-14 shrink-0 text-sm text-muted-foreground">
                כתובת
              </label>
              <input id="new-address" className={INPUT} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="רחוב, מספר ועיר" autoComplete="off" />
            </div>
          )}
        </section>

        <section>
          <h2 className={cn(HEAD, "mb-1.5")}>תשלום</h2>
          <Segmented
            label="אמצעי תשלום"
            value={pay}
            onChange={setPay}
            options={[
              { key: "bit", label: "ביט" },
              { key: "paybox", label: "פייבוקס" },
              { key: "cash", label: "מזומן" },
            ]}
          />
        </section>

        <div>
          <Btn type="submit" disabled={saving || missing.length > 0}>
            {saving ? "יוצר…" : total > 0 ? `ליצור הזמנה · ${ils(total)}${delivery ? " + משלוח" : ""}` : "ליצור הזמנה"}
          </Btn>
          {missing.length > 0 && <Muted className="mt-2 text-center">עוד חסר: {missing.join(", ")}</Muted>}
        </div>
      </form>
    </>
  );
}
