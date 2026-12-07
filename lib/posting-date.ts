import { TIME_ZONE } from "./instagram-data.ts";

const localDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});

export function isPostingDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function postingDay(value: string | null) {
  if (!value) return null;
  if (value.length === 10) return isPostingDay(value) ? value : null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? localDay.format(date) : null;
}
