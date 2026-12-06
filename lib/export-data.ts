import { TIME_ZONE, type InstagramRecord } from "./instagram-data.ts";
import { taggedLocationPath } from "./tagged-location.ts";

export const exportColumns = [
  ["Loại bài", 14], ["Tài khoản", 26], ["Link hồ sơ", 48], ["Link bài", 48],
  ["Caption", 72], ["Ngày đăng (UTC+7)", 24], ["Followers", 16], ["Lượt tim", 14],
  ["Bình luận", 14], ["Chia sẻ", 14], ["Lượt xem Reel", 18], ["Ghi chú", 52],
  ["Vị trí trong Tagged", 22], ["Thứ tự Reel", 16],
] as const;

export type TaggedExportSource = { origin: string; account: string };

export function exportValues(row: InstagramRecord, transformDate: (value: string | null) => string | number | null = (value) => value) {
  return [
    row.kind === "reel" ? "Reel" : "Bài viết", row.username, row.profileUrl, row.url,
    row.caption, transformDate(postedDate(row.postedAt)), row.followers, row.likes, row.comments, row.shares, row.views, row.note,
    row.taggedPosition ?? null, row.reelOrder ?? null,
  ];
}

export function taggedPositionUrl(row: InstagramRecord, source?: TaggedExportSource) {
  return source && row.taggedPosition
    ? new URL(taggedLocationPath({ account: source.account, reel: row.id, position: row.taggedPosition }), source.origin).href
    : null;
}

const localDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function postedDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return value.length === 10 ? value : localDate.format(date);
}
