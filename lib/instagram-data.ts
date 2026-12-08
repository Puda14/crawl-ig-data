export const INSTAGRAM = "https://www.instagram.com";
export const DEFAULT_ACCOUNT = "arencia_global";

export function normalizeAccount(value: unknown) {
  if (typeof value !== "string") return null;
  const account = value.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_][a-z0-9_.]{0,29}$/.test(account) ? account : null;
}

export function taggedUrl(account: string) {
  return `${INSTAGRAM}/${account}/tagged/`;
}
export const TIME_ZONE = "Asia/Bangkok";
export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 10_000;

export type MediaLink = {
  id: string;
  kind: "post" | "reel";
  url: string;
};

export type InstagramRecord = MediaLink & {
  taggedPosition?: number;
  reelOrder?: number;
  username: string | null;
  profileUrl: string | null;
  caption: string | null;
  postedAt: string | null;
  followers: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  note: string | null;
};

export type CrawlStatus =
  | "opening"
  | "discovering"
  | "collecting"
  | "stopping"
  | "complete"
  | "stopped"
  | "error";

export type CrawlJob = {
  id: string;
  status: CrawlStatus;
  account: string;
  limit: number | null;
  discovered: number;
  dateScan?: { from: string; to: string; checked: number; undated: number };
  retained?: number;
  records: InstagramRecord[];
  message: string;
};

export type InstagramLogin = {
  status: "idle" | "opening" | "waiting" | "stopping" | "saved" | "stopped" | "error";
  authentication: "checking" | "signed-in" | "signed-out" | "unknown";
  message: string;
};

export function isLoginActive(login: Pick<InstagramLogin, "status"> | null) {
  return login?.status === "opening" || login?.status === "waiting" || login?.status === "stopping";
}

export function isActive(status: CrawlStatus) {
  return status !== "complete" && status !== "stopped" && status !== "error";
}

export function hasReelDetails(record: InstagramRecord) {
  return [record.username, record.caption, record.postedAt, record.likes, record.comments, record.shares, record.views]
    .some((value) => value !== null);
}

export function readMediaLink(href: string): MediaLink | null {
  try {
    const url = new URL(href, INSTAGRAM);
    if (url.origin !== INSTAGRAM && url.origin !== "https://instagram.com") return null;
    const match = /^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)\/?$/.exec(url.pathname);
    if (!match) return null;
    const [, path, id] = match;
    if (path === "reels" && id === "audio") return null;
    return { id, kind: path === "p" ? "post" : "reel", url: `${INSTAGRAM}${url.pathname.replace(/\/$/, "")}/` };
  } catch {
    return null;
  }
}

const COUNT_SCALES: Record<string, number> = {
  k: 1e3, n: 1e3, nghìn: 1e3, ngàn: 1e3,
  m: 1e6, tr: 1e6, triệu: 1e6,
  b: 1e9, tỷ: 1e9,
};

export function parseCount(value: string | null | undefined): number | null {
  const match = value?.trim().match(/^([0-9][0-9.,\s]*?)\s*(k|n|nghìn|ngàn|m|tr|triệu|b|tỷ)?$/iu);
  if (!match) return null;

  const [, digits, suffix] = match;
  const scale = suffix ? COUNT_SCALES[suffix.toLowerCase()] : 1;
  const trimmed = digits.trim();
  const normalized = suffix
    ? trimmed.replace(/[.,](?=\d{1,3}$)/, ".")
    : /^\d+$|^\d{1,3}(?:[.,\s]\d{3})+$/.test(trimmed)
      ? trimmed.replace(/[.,\s]/g, "")
      : "";

  if (!normalized) return null;
  const count = Math.round(Number(normalized) * scale);
  return Number.isSafeInteger(count) ? count : null;
}
