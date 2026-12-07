/** Company-time helpers. Pure. */
export function hourIn(timeZone: string, now: Date = new Date()) {
  const h = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(h) % 24;
}

/** Morning 05:00–11:59, afternoon 12:00–16:59, evening otherwise. */
export function greetingFor(hour: number) {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}
