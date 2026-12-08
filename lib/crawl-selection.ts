import { isPostingDay } from "./posting-date.ts";

export type CrawlOffset = { mode: "tagged" | "reel"; position: number };
export type CrawlDateRange = { mode: "date"; from: string; to: string };
type CrawlDateSelection = CrawlDateRange & { checked?: ReadonlySet<string>; undated?: number };
export type CrawlSelection = CrawlOffset | CrawlDateSelection | { mode: "resume"; after: string; existing: ReadonlySet<string> };

export function parseCrawlDateRange(from: unknown, to: unknown): CrawlDateRange | null {
  if (!isPostingDay(from) || !isPostingDay(to) || from > to) return null;
  return { mode: "date", from, to };
}
