"use client";

import { useEffect, useState } from "react";

/** The time now, moving on its own (closing times, countdowns). */
export function useNow(everyMs = 20_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = window.setInterval(tick, everyMs);
    // Back from the pocket: right away, not at the next tick.
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [everyMs]);
  return now;
}
