import type { InstagramRecord } from "./instagram-data.ts";
import { isPostingDay, postingDay } from "./posting-date.ts";

export const filterMetrics = [
  ["likes", "Lượt tim"],
  ["views", "Lượt xem"],
  ["followers", "Followers"],
  ["comments", "Bình luận"],
  ["shares", "Chia sẻ"],
] as const;

type Metric = (typeof filterMetrics)[number][0];
export type ResultFilterValues = Partial<Record<"q" | "dateFrom" | "dateTo" | `${Metric}${"Gt" | "Lt"}`, string>>;
type Criteria = {
  query: string;
  dateFrom: string;
  dateTo: string;
  bounds: Array<{ metric: Metric; gt: number | null; lt: number | null }>;
};

export function resultFilterParams(values: ResultFilterValues) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value.trim()) params.set(key, value.trim());
  }
  return params;
}

function bound(value: string | null) {
  if (!value?.trim()) return null;
  const number = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isSafeInteger(number) ? number : Number.NaN;
}

export function parseResultFilters(params: URLSearchParams): Criteria | null {
  const query = params.get("q")?.trim().toLocaleLowerCase("vi") ?? "";
  const dateFrom = params.get("dateFrom") ?? "";
  const dateTo = params.get("dateTo") ?? "";
  if ((dateFrom && !isPostingDay(dateFrom)) || (dateTo && !isPostingDay(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)) return null;

  const bounds = [];
  for (const [metric] of filterMetrics) {
    const gt = bound(params.get(`${metric}Gt`));
    const lt = bound(params.get(`${metric}Lt`));
    if (Number.isNaN(gt) || Number.isNaN(lt)) return null;
    if (gt !== null || lt !== null) bounds.push({ metric, gt, lt });
  }
  return { query, dateFrom, dateTo, bounds };
}

export function filterRecords(records: InstagramRecord[], { query, dateFrom, dateTo, bounds }: Criteria) {
  return records.filter((record) => {
    if (query && ![record.username, record.caption, record.url, record.profileUrl]
      .some((value) => value?.toLocaleLowerCase("vi").includes(query))) return false;

    for (const { metric, gt, lt } of bounds) {
      const value = record[metric];
      if (value === null || (gt !== null && value <= gt) || (lt !== null && value >= lt)) return false;
    }

    if (dateFrom || dateTo) {
      const day = postingDay(record.postedAt);
      if (!day || (dateFrom && day < dateFrom) || (dateTo && day > dateTo)) return false;
    }
    return true;
  });
}
