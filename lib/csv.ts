import { exportColumns, exportValues, taggedPositionUrl, type TaggedExportSource } from "./export-data.ts";
import type { InstagramRecord } from "./instagram-data.ts";

function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildCsv(records: InstagramRecord[], source: TaggedExportSource) {
  const header = [...exportColumns.map(([name]) => name), "Link vị trí trong Tagged"];
  const rows = records.map((record) => [...exportValues(record), taggedPositionUrl(record, source)]);
  return "\uFEFF" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
