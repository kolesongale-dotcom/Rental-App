"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The month grid's sideways scroller. On a narrow screen it opens at today instead of the 1st. */
export function ScrollToToday({ month, children }: { month: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const today = el.querySelector<HTMLElement>("[data-today]");
    const units = el.querySelector<HTMLElement>("[data-units]")?.offsetWidth ?? 0;
    // Leave a day of lead-in before today, clear of the pinned unit column.
    el.scrollLeft = today ? Math.max(0, today.offsetLeft - units - today.offsetWidth) : 0;
  }, [month]);
  return (
    <div ref={box} className="relative overflow-x-auto overscroll-x-contain">
      {children}
    </div>
  );
}
