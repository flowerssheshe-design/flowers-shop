"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader, type ShellEmployee } from "@/components/staff/StaffShell";
import { T } from "@/lib/staff/labels";
import { cn } from "@/lib/utils";
import { OPS } from "@/lib/staff/ops/labels";
import { opsFetch } from "@/lib/staff/ops/client";
import type { EquipmentItem, Stall, StallWithToday } from "@/lib/staff/ops/types";
import { Box, Muted, Quiet } from "@/components/staff/ui/kit";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Collapsible, ConfirmDialog, ErrorBlock, Field, FormError, FormSheet, useOpsData } from "./common";

type StallsResponse = { today: string; stalls: StallWithToday[]; equipment: EquipmentItem[] };

/**
 * "דוכנים › ניהול" (owner, 2026-12-10): only the stalls themselves. Add, edit,
 * pickup / delivery point, and the equipment list. Friday's staffing, split,
 * budget and supply live in the ops manager's screens and the schedule.
 */
export function StallsView({ tabs }: { me?: ShellEmployee; tabs?: React.ReactNode }) {
  const { data, error, loading, reload, setData } = useOpsData<StallsResponse>("/api/staff/stalls", (u) => opsFetch(u));
  const [editing, setEditing] = React.useState<StallWithToday | "new" | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const { toast } = useToast();
  const [pickupBusy, setPickupBusy] = React.useState<string | null>(null);

  async function toggleFlag(s: StallWithToday, field: "is_pickup_point" | "is_delivery_point", on: boolean) {
    const flip = (v: boolean) => setData((d) => (d ? { ...d, stalls: d.stalls.map((x) => (x.id === s.id ? { ...x, [field]: v } : x)) } : d));
    // The switch moves right away; it goes back only if the save fails.
    flip(on);
    setPickupBusy(s.id);
    try {
      await opsFetch(`/api/staff/stalls/${s.id}`, { method: "PATCH", body: { [field]: on } });
      const what = field === "is_pickup_point" ? "נקודת איסוף" : "נקודת משלוחים";
      toast({ title: on ? `${s.name}: ${what}` : `${s.name}: כבר לא ${what}`, variant: "success" });
    } catch (e) {
      flip(!on);
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setPickupBusy(null);
    }
  }

  return (
    <>
      <StaffPageHeader title={tabs ? "דוכנים" : T.stalls} />
      {/* Icons rather than text buttons (owner, 2026-12-10): add sits next to the tabs. */}
      <div className="flex items-start justify-between gap-2 lg:max-w-3xl">
        {tabs ?? <span />}
        <IconButton label={OPS.addStall} onClick={() => setEditing("new")} className="bg-[#1E2934] text-white">
          <Plus className="h-5 w-5" aria-hidden="true" />
        </IconButton>
      </div>
      <div className="flex flex-col gap-2.5 lg:max-w-3xl">
        {loading && !data ? (
          <Quiet>טוען…</Quiet>
        ) : error && !data ? (
          <ErrorBlock message={error} onRetry={reload} />
        ) : (
          <>
            <Box className="py-1">
              {data!.stalls.length === 0 && <Muted className="py-2">{OPS.noStalls}</Muted>}
              {data!.stalls.map((s) => {
                const isOpen = open === s.id;
                const tags = s.is_active ? [s.is_pickup_point ? "איסוף" : null, s.is_delivery_point ? "משלוחים" : null].filter(Boolean).join(" · ") : OPS.inactive;
                return (
                  <div key={s.id} className="border-b border-black/5 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : s.id)}
                      aria-expanded={isOpen}
                      className="flex min-h-12 w-full items-center justify-between gap-2 py-2.5 text-start"
                    >
                      <span className={cn("font-medium", !s.is_active && "text-muted-foreground")}>{s.name}</span>
                      <span className="flex items-center gap-2 text-sm text-muted-foreground">
                        {tags}
                        <span aria-hidden="true" className={cn("transition-transform", isOpen && "rotate-180")}>
                          ⌄
                        </span>
                      </span>
                    </button>
                    {isOpen && (
                      <div className="flex flex-col gap-1 pb-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <Muted>{s.location ?? ""}</Muted>
                          <IconButton label={OPS.editStall} onClick={() => setEditing(s)} className="text-muted-foreground hover:bg-black/5">
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        </div>
                        {(
                          [
                            ["is_pickup_point", "נקודת איסוף"],
                            ["is_delivery_point", "נקודת משלוחים"],
                          ] as const
                        ).map(([field, label]) => (
                          <label key={field} className="flex min-h-11 cursor-pointer items-center justify-between gap-2 border-t border-black/5">
                            <span>{label}</span>
                            <Switch
                              checked={s[field] === true}
                              disabled={pickupBusy === s.id || !s.is_active}
                              onCheckedChange={(v) => toggleFlag(s, field, v)}
                              aria-label={`${s.name} ${label}`}
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </Box>
            <EquipmentEditor
              items={data!.equipment}
              onChange={(equipment) => setData((d) => (d ? { ...d, equipment } : d))}
            />
          </>
        )}
      </div>

      {editing && (
        <StallForm
          key={editing === "new" ? "new" : editing.id}
          stall={editing === "new" ? null : editing}
          nextSort={(data?.stalls.reduce((m, s) => Math.max(m, s.sort_order), 0) ?? 0) + 1}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast({ title: T.saved, variant: "success" });
            void reload();
          }}
        />
      )}
    </>
  );
}

function StallForm({
  stall,
  nextSort,
  onClose,
  onSaved,
}: {
  stall: Stall | null;
  nextSort: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = stall === null;
  const [name, setName] = React.useState(stall?.name ?? "");
  const [location, setLocation] = React.useState(stall?.location ?? "");
  const [active, setActive] = React.useState(stall?.is_active ?? true);
  const [sort, setSort] = React.useState(String(stall?.sort_order ?? nextSort));
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (name.trim().length < 2) return setErr("כתבו שם לדוכן");
    const sortNum = Number(sort);
    if (!Number.isInteger(sortNum) || sortNum < 0) return setErr("הסדר צריך להיות מספר שלם 0 ומעלה.");
    setBusy(true);
    try {
      await opsFetch(isNew ? "/api/staff/stalls" : `/api/staff/stalls/${stall!.id}`, {
        method: isNew ? "POST" : "PATCH",
        body: { name: name.trim(), location: location.trim() || null, is_active: active, sort_order: sortNum },
      });
      onSaved();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setErr(null);
    try {
      await opsFetch(`/api/staff/stalls/${stall!.id}`, { method: "DELETE" });
      setConfirmDelete(false);
      onSaved();
    } catch (e2) {
      setConfirmDelete(false);
      setErr(e2 instanceof Error ? e2.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <FormSheet
        open
        onOpenChange={(o) => !o && !busy && onClose()}
        title={isNew ? OPS.addStall : OPS.editStall}
        footer={
          <>
            <Button variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={busy}>
              {T.cancel}
            </Button>
            <Button className="h-11 sm:h-10" type="submit" form="stall-form" disabled={busy}>
              {busy ? T.saving : T.save}
            </Button>
          </>
        }
      >
        <form id="stall-form" onSubmit={submit} className="space-y-4">
          <Field label={OPS.stallName} htmlFor="stall-name">
            <Input id="stall-name" className="h-11 md:h-10" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={OPS.location} htmlFor="stall-location">
            <Input
              id="stall-location"
              className="h-11 md:h-10"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="כתובת, או תיאור: כניסה לירוחם, בכיכר"
            />
          </Field>
          <Field label={OPS.sortOrder} htmlFor="stall-sort" hint="מספר קטן מופיע ראשון.">
            <Input
              id="stall-sort"
              className="h-11 md:h-10"
              type="number"
              inputMode="numeric"
              min={0}
              dir="ltr"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            />
          </Field>
          <label className="flex min-h-11 items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
            <span>
              {OPS.active}
              <span className="block text-xs text-muted-foreground">דוכן לא פעיל לא מופיע בשיבוץ ובמכירה.</span>
            </span>
            <Switch checked={active} onCheckedChange={setActive} />
          </label>
          <FormError message={err} />
          {!isNew && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 w-full text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              מחיקת הדוכן
            </Button>
          )}
        </form>
      </FormSheet>
      <ConfirmDialog
        open={confirmDelete}
        title={OPS.deleteStallConfirm}
        description="אם כבר היו בדוכן משמרות או מכירות, אי אפשר למחוק אותו. אפשר להפוך אותו ללא פעיל."
        confirmLabel={T.delete}
        busy={busy}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

function EquipmentEditor({ items, onChange }: { items: EquipmentItem[]; onChange: (items: EquipmentItem[]) => void }) {
  const [newName, setNewName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [editId, setEditId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState("");
  const { toast } = useToast();

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    void run(async () => {
      const res = await opsFetch<{ item: EquipmentItem }>("/api/staff/stalls/equipment", {
        method: "POST",
        body: { name: newName.trim() },
      });
      onChange([...items, res.item]);
      setNewName("");
    });
  };

  const patch = (item: EquipmentItem, body: Partial<Pick<EquipmentItem, "name" | "is_active">>) =>
    run(async () => {
      const res = await opsFetch<{ item: EquipmentItem }>(`/api/staff/stalls/equipment/${item.id}`, { method: "PATCH", body });
      onChange(items.map((x) => (x.id === item.id ? res.item : x)));
      setEditId(null);
    });

  const move = (index: number, dir: -1 | 1) =>
    run(async () => {
      const order = items.map((x) => x.id);
      const j = index + dir;
      if (j < 0 || j >= order.length) return;
      [order[index], order[j]] = [order[j], order[index]];
      const res = await opsFetch<{ equipment: EquipmentItem[] }>("/api/staff/stalls/equipment", {
        method: "PUT",
        body: { order },
      });
      onChange(res.equipment);
    });

  return (
    <Collapsible id="stall-equipment" title={OPS.equipment} summary={`${items.length} פריטים ברשימה`}>
      <p className="mb-3 text-sm text-muted-foreground">{OPS.equipmentHint}</p>

      {items.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground">אין פריטים ברשימה.</p>
      ) : (
        <ul className="divide-y">
          {items.map((item, i) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 py-2">
              {editId === item.id ? (
                <form
                  className="flex flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editName.trim()) void patch(item, { name: editName.trim() });
                  }}
                >
                  <Input
                    className="h-11 md:h-10"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    autoFocus
                    aria-label={OPS.itemName}
                  />
                  <Button type="submit" size="icon" disabled={busy} aria-label={T.save}>
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditId(null)}>
                    {T.cancel}
                  </Button>
                </form>
              ) : (
                <>
                  <span className={cn("min-w-0 flex-1 truncate", !item.is_active && "text-muted-foreground line-through")}>
                    {item.name}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="הזזה למעלה">
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busy || i === items.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label="הזזה למטה"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      onClick={() => {
                        setEditId(item.id);
                        setEditName(item.name);
                      }}
                      aria-label={`${T.edit} ${item.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Switch
                      checked={item.is_active}
                      disabled={busy}
                      onCheckedChange={(v) => patch(item, { is_active: v })}
                      aria-label={`${OPS.active}: ${item.name}`}
                    />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="mt-3 flex gap-2">
        <Input
          className="h-11 md:h-10"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={OPS.itemName}
          aria-label={OPS.itemName}
        />
        <Button type="submit" className="h-11 shrink-0 md:h-10" disabled={busy || !newName.trim()}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {OPS.addItem}
        </Button>
      </form>
    </Collapsible>
  );
}
