/** "Dec 8, 2:30 PM", in the company's time zone (D-084). */
export const noticeTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
