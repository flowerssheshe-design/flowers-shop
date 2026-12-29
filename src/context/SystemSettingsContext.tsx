"use client";

import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from "react";
import { usePathname } from "next/navigation";
import { SystemSettings, DEFAULTS } from "@/lib/useSystemSettings.types";

interface SystemSettingsContextType {
  settings: SystemSettings;
  refresh: () => Promise<void>;
  /** Asks for the settings. On staff pages they load only once a screen asks. */
  want: () => void;
}

export const SystemSettingsContext = createContext<SystemSettingsContextType | undefined>(undefined);

export const SETTINGS_UPDATED_EVENT = "system-settings:updated";
export const SETTINGS_REFRESH_STORAGE_KEY = "system-settings:refresh";

export function broadcastSystemSettingsUpdate() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SETTINGS_UPDATED_EVENT));
  localStorage.setItem(SETTINGS_REFRESH_STORAGE_KEY, Date.now().toString());
}

/** Staff pages use few of the site settings: no fetch there until a screen asks for them. */
function isStaffPath(pathname: string | null): boolean {
  return !!pathname && (pathname === "/staff" || pathname.startsWith("/staff/"));
}

export function SystemSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SystemSettings>(DEFAULTS);
  const [isLoading, setIsLoading] = useState(true);
  const staff = isStaffPath(usePathname());
  const [asked, setAsked] = useState(false);
  const active = !staff || asked;
  const activeRef = useRef(active);
  activeRef.current = active;
  const want = useCallback(() => setAsked(true), []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data?.settings) {
          const s = data.settings as Record<string, unknown>;
          setSettings({
            delivery_fee: readValue(s.delivery_fee, DEFAULTS.delivery_fee),
            club_discount_threshold: readValue(s.club_discount_threshold, DEFAULTS.club_discount_threshold),
            member_discount_percent: readValue(s.member_discount_percent, DEFAULTS.member_discount_percent),
            bit_number: readValue(s.bit_number, DEFAULTS.bit_number),
            paybox_number: readValue(s.paybox_number, DEFAULTS.paybox_number),
            whatsapp_number: readValue(s.whatsapp_number, DEFAULTS.whatsapp_number),
            business_phone: readValue(s.business_phone, DEFAULTS.business_phone),
            contact_phone: readValue(s.contact_phone, DEFAULTS.contact_phone),
            business_email: readValue(s.business_email, DEFAULTS.business_email),
            pickup_address: readValue(s.pickup_address, DEFAULTS.pickup_address),
            pickup_instructions: readValue(s.pickup_instructions, DEFAULTS.pickup_instructions),
            pickup_hours: readValue(s.pickup_hours, DEFAULTS.pickup_hours),
            business_hours: readValue(s.business_hours, DEFAULTS.business_hours),
            preorder_deadline: readValue(s.preorder_deadline, DEFAULTS.preorder_deadline),
            same_day_deadline: readValue(s.same_day_deadline, DEFAULTS.same_day_deadline),
            announcement_banner_text: readValue(s.announcement_banner_text, DEFAULTS.announcement_banner_text),
            is_stall_open: readBool(s.is_stall_open, DEFAULTS.is_stall_open),
            friday_delivery: readBool(s.friday_delivery, DEFAULTS.friday_delivery),
            friday_pickup: readBool(s.friday_pickup, DEFAULTS.friday_pickup),
            order_approval_phone: readValue(s.order_approval_phone, DEFAULTS.order_approval_phone),
            bit_group_url: readValue(s.bit_group_url, DEFAULTS.bit_group_url),
            business_legal_name: readValue(s.business_legal_name, DEFAULTS.business_legal_name),
            business_id_number: readValue(s.business_id_number, DEFAULTS.business_id_number),
            supplier_order_day: Number(readValue(s.supplier_order_day, DEFAULTS.supplier_order_day)),
            supplier_order_time: readValue(s.supplier_order_time, DEFAULTS.supplier_order_time),
            week_close_day: Number(readValue(s.week_close_day, DEFAULTS.week_close_day)),
            week_close_time: readValue(s.week_close_time, DEFAULTS.week_close_time),
            stall_bit_number: readValue(s.stall_bit_number, DEFAULTS.stall_bit_number),
            stall_bit_qr_url: readValue(s.stall_bit_qr_url, DEFAULTS.stall_bit_qr_url),
            stall_hours: readValue(s.stall_hours, DEFAULTS.stall_hours),
          });
        }
      }
    } catch {
      /* keep defaults */
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!activeRef.current) return;
    setIsLoading(true);
    await fetchSettings();
  }, [fetchSettings]);

  const loaded = useRef(false);
  useEffect(() => {
    if (!active || loaded.current) return;
    loaded.current = true;
    fetchSettings();
  }, [active, fetchSettings]);

  useEffect(() => {
    function handleCustomEvent() {
      refresh();
    }

    function handleStorageEvent(e: StorageEvent) {
      if (e.key === SETTINGS_REFRESH_STORAGE_KEY && e.newValue) {
        refresh();
      }
    }

    window.addEventListener(SETTINGS_UPDATED_EVENT, handleCustomEvent);
    window.addEventListener("storage", handleStorageEvent);

    return () => {
      window.removeEventListener(SETTINGS_UPDATED_EVENT, handleCustomEvent);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, [refresh]);

  return (
    <SystemSettingsContext.Provider value={{ settings, refresh, want }}>
      {children}
    </SystemSettingsContext.Provider>
  );
}

export function useSystemSettingsContext() {
  const context = useContext(SystemSettingsContext);
  if (!context) {
    return undefined;
  }
  return context;
}

function readValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object" && value !== null && "value" in (value as any)) {
    return readValue((value as any).value, fallback);
  }
  return (value as T) ?? fallback;
}

function readBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return fallback;
}