import { setTimeout as delay } from "node:timers/promises";
import type { Page, Response } from "playwright";
import {
  INSTAGRAM,
  taggedUrl,
  parseCount,
  readMediaLink,
  type InstagramRecord,
  type MediaLink,
} from "./instagram-data.ts";
import type { CrawlDateRange, CrawlOffset, CrawlSelection } from "./crawl-selection.ts";
import { postingDay } from "./posting-date.ts";
import type { TaggedLocation } from "./tagged-location.ts";
import type { TaggedCheckpoint } from "./tagged-checkpoint.ts";

const GRID_LINKS = "main a[href*='/p/'], main a[href*='/reel/'], main a[href*='/reels/'], main a[href*='/tv/']";
const REEL_BADGE = /^(?:clip|reels?|video reel|thước phim)$/i;
const LOGIN_FORM = "input[name='username'], input[name='password']";
const GATE_PATH = /^\/(?:accounts\/(?:login|onetap|two_factor)|challenge|checkpoint)(?:\/|$)/;
const USERNAME = /^[a-z0-9_.]{1,30}$/i;
const PROFILE_PATH = /^\/([a-z0-9_.]{1,30})\/$/i;
const RESERVED = new Set(["accounts", "about", "direct", "explore", "legal", "p", "reel", "reels", "stories", "tv"]);
const CAPTION_MORE = /^(?:…?\s*more|see more|xem thêm)$/i;
const VIEW_LABELS = "views?|plays?|lượt xem|lượt phát";
const VIEW_ICON = /^(?:view count icon|play count icon|lượt xem|lượt phát)$/i;
const TAGGED_LOAD_WAITS = [1_300, 2_600, 5_200];

type Callbacks = {
  signal: AbortSignal;
  discovering: () => void;
  found: (count: number) => void;
  seeking?: (current: number, target: number, mode: CrawlOffset["mode"], totals: { reels: number; tagged: number }) => void;
  dateChecked?: (known: boolean, id: string) => void;
  checkpoint?: (point: TaggedCheckpoint) => void | Promise<void>;
  record: (record: InstagramRecord) => void;
};

class InstagramAccessError extends Error {}
export class InstagramLoginRequired extends InstagramAccessError {}

async function open(page: Page, url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
  const status = response?.status();
  if (status === 429) {
    throw new InstagramAccessError("Instagram đang giới hạn truy cập. Vui lòng thử lại sau.");
  }
  if (status === 403) {
    throw new InstagramAccessError("Instagram đã từ chối truy cập trang. Vui lòng kiểm tra phiên đăng nhập.");
  }
  return status !== undefined && status >= 400 ? status : null;
}

async function isLoginPage(page: Page) {
  return GATE_PATH.test(new URL(page.url()).pathname) || await page.locator(LOGIN_FORM).first().isVisible();
}

async function requireAccess(page: Page) {
  if (await isLoginPage(page)) {
    throw new InstagramLoginRequired("Phiên Instagram cần xác thực. Chọn Đăng nhập Instagram rồi bắt đầu thu thập lại.");
  }
}

export async function instagramSessionExpiry(page: Page) {
  const cookie = (await page.context().cookies(INSTAGRAM)).find(({ name, value }) => name === "sessionid" && Boolean(value));
  if (!cookie) return null;
  return cookie.expires < 0 ? Number.POSITIVE_INFINITY : cookie.expires * 1000;
}

export async function verifyInstagramSession(page: Page, signal: AbortSignal) {
  if (await instagramSessionExpiry(page) === null) return null;

  const settings = new URL("/accounts/edit/", INSTAGRAM);
  const status = await open(page, settings.href, signal);
  if (status === 401 || await isLoginPage(page)) return null;
  if (status || !matchesPage(new URL(page.url()), settings)) {
    throw new InstagramAccessError("Chưa xác minh được phiên đăng nhập Instagram.");
  }
  return instagramSessionExpiry(page);
}

export async function waitForInstagramSession(page: Page, signal: AbortSignal, waiting: () => void | Promise<void>) {
  const activeSession = async () => new URL(page.url()).origin === INSTAGRAM && !await isLoginPage(page)
    ? instagramSessionExpiry(page) : null;
  const openLogin = async (path: string) => {
    const status = await open(page, `${INSTAGRAM}${path}`, signal);
    if (status) throw new InstagramAccessError(`Instagram trả về lỗi HTTP ${status} khi mở trang đăng nhập.`);
  };

  const knownExpiry = await verifyInstagramSession(page, signal);
  if (knownExpiry !== null) return knownExpiry;
  await openLogin("/accounts/login/?next=%2F");
  const initialExpiry = await activeSession();
  if (initialExpiry !== null) return initialExpiry;
  await waiting();

  const expiresAt = Date.now() + 5 * 60_000;
  while (Date.now() < expiresAt) {
    signal.throwIfAborted();
    if (page.isClosed()) throw new InstagramAccessError("Cửa sổ Chrome đã đóng trước khi xác nhận phiên đăng nhập.");
    const expiry = await activeSession();
    if (expiry !== null) return expiry;
    await delay(500, undefined, { signal });
  }
  throw new InstagramAccessError("Đã hết thời gian chờ đăng nhập. Hãy mở lại cửa sổ đăng nhập khi sẵn sàng.");
}

async function openTagged(page: Page, account: string, signal: AbortSignal) {
  const source = new URL(taggedUrl(account));
  const status = await open(page, source.href, signal);
  await requireAccess(page);
  if (status) throw new InstagramAccessError(`Instagram trả về lỗi HTTP ${status} khi mở tab Tagged.`);
  requireTaggedTab(page, source);
}

function matchesPage(current: URL, expected: URL) {
  const pathname = (url: URL) => url.pathname.replace(/\/$/, "").toLowerCase();
  return current.origin === expected.origin && pathname(current) === pathname(expected);
}

function requireTaggedTab(page: Page, source: URL) {
  if (!matchesPage(new URL(page.url()), source)) {
    throw new InstagramAccessError("Instagram đã chuyển khỏi tab Được gắn thẻ. Hãy kiểm tra quyền truy cập tab này.");
  }
}

async function dismissConsent(page: Page) {
  const decline = page.getByRole("button", {
    name: /^(?:Decline optional cookies|Allow only essential cookies|Từ chối cookie không bắt buộc)$/i,
  }).first();
  if (await decline.isVisible()) await decline.click({ timeout: 2_000 }).catch(() => {});
}

async function taggedGridReader(page: Page) {
  return page.evaluateHandle(({ selector, badge }) => {
    const checked = new WeakMap<Element, string>();
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const element = target instanceof Element ? target : target.parentElement;
        const link = element?.closest("a");
        if (link) checked.delete(link);
      }
    });
    observer.observe(document.querySelector("main") ?? document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["href", "aria-label", "role", "hidden"],
    });

    return {
      read() {
        const links = document.querySelectorAll(selector);
        const cards = [];
        for (const link of links) {
          const href = link.getAttribute("href") ?? "";
          if (checked.get(link) === href || !link.getClientRects().length) continue;
          checked.set(link, href);
          const labels = [link.getAttribute("aria-label"), ...Array.from(
            link.querySelectorAll("svg[aria-label], svg title, [role='img'][aria-label]"),
            (icon) => icon.getAttribute("aria-label") ?? icon.textContent,
          )];
          cards.push({ href, hasReelBadge: labels.some((label) => badge.test(label?.trim() ?? "")) });
        }
        let lastHref: string | undefined;
        for (let index = links.length - 1; index >= 0; index--) {
          if (!links[index].getClientRects().length) continue;
          lastHref = links[index].getAttribute("href") ?? undefined;
          break;
        }
        return { cards, lastHref };
      },
      close: () => observer.disconnect(),
    };
  }, { selector: GRID_LINKS, badge: REEL_BADGE });
}

async function scrollGrid(page: Page, lastHref: string | undefined, timeout: number, signal: AbortSignal) {
  signal.throwIfAborted();
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  const until = Date.now() + timeout;
  do {
    const changed = await page.evaluate(({ selector, previous }) => {
      const links = document.querySelectorAll(selector);
      for (let index = links.length - 1; index >= 0; index--) {
        if (!links[index].getClientRects().length) continue;
        return links[index].getAttribute("href") !== previous;
      }
      return previous !== undefined;
    }, { selector: GRID_LINKS, previous: lastHref });
    if (changed) return;
    await delay(100, undefined, { signal });
  } while (Date.now() < until);
}

type TaggedReel = MediaLink & { taggedPosition: number; reelOrder: number };
export type TaggedScan = {
  positions: Map<string, number>;
  reels: Map<string, TaggedReel>;
  documentTime?: number;
  deepest?: TaggedCheckpoint;
};

export async function isTaggedScanOpen(page: Page, account: string, scan: TaggedScan) {
  if (scan.documentTime === undefined || page.isClosed() || !matchesPage(new URL(page.url()), new URL(taggedUrl(account)))) return false;
  return await page.evaluate(() => performance.timeOrigin).catch(() => undefined) === scan.documentTime;
}

async function* scanTaggedGrid(page: Page, account: string, signal: AbortSignal, positions = new Map<string, number>()) {
  const source = new URL(taggedUrl(account));
  await dismissConsent(page);
  await page.locator(GRID_LINKS).first().waitFor({ timeout: 10_000 }).catch(() => {});
  const loader = page.locator("main [role='progressbar']").first();
  const loadError = page.getByText(/^(?:Failed to Load|Không tải được|Không thể tải)\.?$/i).filter({ visible: true }).first();
  let rateLimited = false;
  const observeResponse = (response: Response) => {
    if (response.status() === 429 && response.url().startsWith(`${source.origin}/`) &&
      ["fetch", "xhr"].includes(response.request().resourceType())) rateLimited = true;
  };
  const reader = await taggedGridReader(page);
  page.on("response", observeResponse);
  try {
    for (let unchanged = 0; unchanged < TAGGED_LOAD_WAITS.length;) {
      signal.throwIfAborted();
      await requireAccess(page);
      requireTaggedTab(page, source);
      const { cards, lastHref } = await reader.evaluate((grid) => grid.read());
      const previous = positions.size;
      const media = cards.flatMap(({ href, hasReelBadge }) => {
        const post = readMediaLink(href);
        if (!post) return [];
        const position = positions.get(post.id) ?? positions.size + 1;
        positions.set(post.id, position);
        return [{ href, hasReelBadge, post, position }];
      });
      if (positions.size > previous) rateLimited = false;
      yield media;
      signal.throwIfAborted();
      unchanged = positions.size === previous ? unchanged + 1 : 0;
      if (unchanged && rateLimited) {
        throw new InstagramAccessError("Instagram đang giới hạn tải thêm bài (HTTP 429). Hãy giữ tab Tagged mở và thử lại sau.");
      }
      if (unchanged && await loadError.isVisible()) {
        throw new InstagramAccessError("Instagram báo Failed to Load khi tải thêm bài Tagged. Hãy giữ tab mở và bấm Retry trên Instagram trước khi tiếp tục.");
      }
      if (unchanged < TAGGED_LOAD_WAITS.length) {
        const lastWait = unchanged === TAGGED_LOAD_WAITS.length - 1;
        const timeout = lastWait && await loader.isVisible() ? 20_000 : TAGGED_LOAD_WAITS[unchanged];
        await scrollGrid(page, lastHref, timeout, signal);
      }
    }
  } finally {
    page.off("response", observeResponse);
    await reader.evaluate((grid) => grid.close()).catch(() => {});
    await reader.dispose().catch(() => {});
  }

  if (await loader.isVisible()) {
    throw new InstagramAccessError("Instagram vẫn báo đang tải và chưa trả thêm bài Tagged.");
  }
  if (!positions.size && !await page.getByText(/^(?:No (?:tagged posts|posts|photos)|Chưa có bài viết|Không có bài viết được gắn thẻ)/i).first().isVisible()) {
    throw new InstagramAccessError("Không tìm thấy lưới bài Tagged. Hãy kiểm tra trang trong Instagram rồi thử lại.");
  }
}

async function* discoverTaggedReels(
  page: Page, account: string, limit: number | null, selection: CrawlSelection, callbacks: Callbacks, scan: TaggedScan,
) {
  const { signal } = callbacks;
  let emitted = 0;
  const resumePosition = () => selection.mode === "resume" ? scan.positions.get(selection.after) : undefined;
  function select(reels: Iterable<TaggedReel>) {
    if (!emitted && (selection.mode === "reel" || selection.mode === "tagged") && selection.position > 1 && scan.positions.size) {
      const current = selection.mode === "reel" ? scan.reels.size : scan.positions.size;
      callbacks.seeking?.(current, selection.position, selection.mode, { reels: scan.reels.size, tagged: scan.positions.size });
    }
    const after = resumePosition();
    const batch: TaggedReel[] = [];
    for (const reel of reels) {
      const eligible = selection.mode === "resume"
        ? after !== undefined && reel.taggedPosition > after && !selection.existing.has(reel.id)
        : selection.mode === "date" ? !selection.checked?.has(reel.id)
          : (selection.mode === "tagged" ? reel.taggedPosition : reel.reelOrder) >= selection.position;
      if (!eligible) continue;
      batch.push(reel);
      emitted++;
      if (emitted === limit) break;
    }
    return batch;
  }

  const known = select(scan.reels.values());
  if (known.length) yield known;
  if (emitted === limit) return;

  for await (const cards of scanTaggedGrid(page, account, signal, scan.positions)) {
    const candidates = new Map<string, MediaLink & { taggedPosition: number }>();
    for (const { post, hasReelBadge, position } of cards) {
      if (scan.reels.has(post.id)) continue;
      const directReel = /\/reels?\/[^/]+\/$/.test(new URL(post.url).pathname);
      if (directReel || (hasReelBadge && !candidates.has(post.id))) {
        candidates.set(post.id, { ...post, kind: "reel", taggedPosition: position });
      }
    }

    const added: TaggedReel[] = [];
    const previous = scan.deepest;
    for (const reel of candidates.values()) {
      const item = { ...reel, reelOrder: scan.reels.size + 1 };
      scan.reels.set(item.id, item);
      added.push(item);
      if (!scan.deepest || item.taggedPosition > scan.deepest.taggedPosition) {
        scan.deepest = { account, reel: item.id, url: item.url, reelOrder: item.reelOrder,
          taggedPosition: item.taggedPosition, savedAt: new Date().toISOString() };
      }
    }
    if (scan.deepest && scan.deepest !== previous) await callbacks.checkpoint?.(scan.deepest);
    const batch = select(added);
    if (batch.length) yield batch;
    if (emitted === limit) return;
  }
  if (selection.mode === "resume" && resumePosition() === undefined) {
    throw new InstagramAccessError("Không còn thấy Reel cuối trong Tagged. Hãy chọn vị trí hoặc thứ tự để bắt đầu.");
  }
}

export async function locateTaggedReel(page: Page, location: TaggedLocation, signal: AbortSignal) {
  await openTagged(page, location.account, signal);
  for await (const cards of scanTaggedGrid(page, location.account, signal)) {
    const match = cards.find(({ post }) => post.id === location.reel);
    if (!match) continue;

    const highlighted = await page.locator(GRID_LINKS).evaluateAll((links, href) => {
      const tile = links.find((link) => link.getAttribute("href") === href && link.getClientRects().length > 0);
      if (!(tile instanceof HTMLElement)) return false;
      tile.scrollIntoView({ block: "center", behavior: "instant" });
      tile.style.outline = "4px solid #7c3aed";
      tile.style.outlineOffset = "-4px";
      tile.dataset.igTaggedHighlight = "";
      return true;
    }, match.href);
    if (highlighted) return;
  }
  throw new InstagramAccessError("Không tìm thấy Reel này trong tab Được gắn thẻ hiện tại.");
}

function readUsername(...candidates: (string | undefined | null)[]) {
  return candidates
    .map((candidate) => candidate?.trim().replace(/^@/, ""))
    .find((candidate) => candidate && USERNAME.test(candidate) && !RESERVED.has(candidate.toLowerCase())) ?? null;
}

const COUNT = "([0-9][0-9.,\\s]*(?:[kmbn]|tr|triệu|nghìn|ngàn|tỷ)?)";

function metric(labels: string, texts: string[]) {
  const pattern = new RegExp(`^${COUNT}\\s*(?:${labels})(?=$|[\\s,])|^(?:${labels})\\s*[:꞉]?\\s*${COUNT}$`, "iu");
  for (const text of texts) {
    for (const part of text.split(/,\s+(?=\d)/)) {
      const match = pattern.exec(part.trim().replace(/^(?:view all|xem tất cả)\s+/i, ""));
      const count = parseCount(match?.[1] ?? match?.[2]);
      if (count !== null) return count;
    }
  }
  return null;
}

async function readPost(page: Page, link: TaggedReel, signal: AbortSignal): Promise<InstagramRecord> {
  const status = await open(page, link.url, signal);
  await requireAccess(page);
  const record: InstagramRecord = {
    ...link, username: null, profileUrl: null, caption: null, postedAt: null,
    followers: null, likes: null, comments: null, shares: null, views: null, note: null,
  };
  if (status) return { ...record, note: `Bài viết trả về HTTP ${status}.` };
  if (readMediaLink(page.url())?.id !== link.id) return { ...record, note: "Instagram đã chuyển khỏi liên kết Reel." };

  await page.locator("main article, main time[datetime], main video, main h1[dir='auto']").first()
    .waitFor({ timeout: 7_000 }).catch(() => {});
  await requireAccess(page);

  const article = page.locator("main article, [role='dialog'] article").first();
  const scope = await article.isVisible() ? article : page.locator("main").first();
  const more = scope.getByRole("button", { name: CAPTION_MORE }).first();
  if (await more.isVisible()) await more.click({ timeout: 1_500 }).catch(() => {});

  const post = await page.evaluate((id) => {
    const root = document.querySelector("main article, [role='dialog'] article") ?? document.querySelector("main");
    const meta = (name: string) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content");
    const text = (element: Element | null | undefined) => element instanceof HTMLElement ? element.innerText.trim() : "";
    const header = root?.querySelector("header") ?? (root?.matches("article") ? null : root);
    const authorLinks = Array.from(header?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []);
    const author = authorLinks.find((link) => {
      const handle = /^\/([\w.]+)\/$/.exec(link.pathname)?.[1];
      return link.origin === location.origin && handle && text(link).replace(/^@/, "").toLowerCase() === handle.toLowerCase();
    });
    const captions = Array.from(root?.querySelectorAll("h1[dir='auto']") ?? []).filter((element) => element.getClientRects().length > 0);
    const times = Array.from(root?.querySelectorAll("time[datetime]") ?? []);
    const postTime = times.find((time) => {
      const anchor = time.closest<HTMLAnchorElement>("a[href]");
      const media = /\/(?:p|reels?|tv)\/([\w-]+)\/?$/.exec(anchor?.pathname ?? "");
      return anchor?.origin === location.origin && media?.[1] === id;
    }) ?? (times.length === 1 && !/\/c\//.test(times[0].closest("a")?.pathname ?? "") ? times[0] : null);
    const sections = Array.from(root?.querySelectorAll("section") ?? []);
    const metrics = sections.flatMap((section) =>
      Array.from(section.querySelectorAll("[aria-label], a, button, span[dir='auto']"))
        .filter((element) => element.getClientRects().length > 0)
        .flatMap((element) => [element.getAttribute("aria-label") ?? "", text(element)])
        .filter(Boolean),
    );

    const adjacentMetric = (action: RegExp) => {
      const icons = Array.from(root?.querySelectorAll("[aria-label]") ?? []);
      for (const icon of icons) {
        if (!icon.getClientRects().length || !action.test(icon.getAttribute("aria-label") ?? "")) continue;
        const control = icon.closest("button, [role='button']");
        if (!control) continue;
        const ownText = text(control);
        const next = control.nextElementSibling;
        const siblingText = next && !next.matches("button, [role='button']") ? text(next) : "";
        const count = [ownText, siblingText].find((value) => /^[0-9][0-9.,\s]*(?:[kmbn]|tr|triệu|nghìn|ngàn|tỷ)?$/iu.test(value));
        if (count) return count;
      }
      return "";
    };

    return {
      authorPath: author?.pathname,
      description: meta("og:description") ?? meta("description") ?? "",
      title: meta("og:title") ?? "",
      caption: text(captions[0]),
      time: postTime?.getAttribute("datetime"),
      metrics,
      likeCount: adjacentMetric(/^(?:like|unlike|thích|bỏ thích)$/i),
      commentCount: adjacentMetric(/^(?:comment|bình luận)$/i),
      shareCount: adjacentMetric(/^(?:share|chia sẻ)$/i),
    };
  }, link.id);

  const snippet = /^([^\n]{0,180}?)\s+-\s+([\w.]+)\s+on\s+([^:\n]+):\s*["“]([\s\S]*)["”]\.?\s*$/i.exec(post.description);
  const titleCaption = /\bon Instagram:\s*["“]([\s\S]*)["”]\.?\s*$/i.exec(post.title)?.[1];
  const username = readUsername(
    snippet?.[2],
    PROFILE_PATH.exec(post.authorPath ?? "")?.[1],
    /\(@([\w.]+)\)/.exec(post.title)?.[1],
  );
  const timestamp = post.time ? Date.parse(post.time) : Number.NaN;
  const metadataDate = snippet?.[3] ? Date.parse(`${snippet[3]} UTC`) : Number.NaN;
  const postedAt = Number.isFinite(timestamp) ? new Date(timestamp).toISOString()
    : Number.isFinite(metadataDate) ? new Date(metadataDate).toISOString().slice(0, 10) : null;
  const context = [snippet?.[1] ?? post.description, ...post.metrics];
  const shareLabels = "shares?|lượt chia sẻ|chia sẻ";
  return {
    ...record,
    username,
    profileUrl: username ? `${INSTAGRAM}/${username}/` : null,
    caption: post.caption || snippet?.[4] || titleCaption || null,
    postedAt,
    likes: metric("likes?|lượt thích", context) ?? parseCount(post.likeCount),
    comments: metric("comments?|bình luận", context) ?? parseCount(post.commentCount),
    shares: metric(shareLabels, context) ?? parseCount(post.shareCount),
    views: metric(VIEW_LABELS, context),
    note: !username && !post.caption && !titleCaption && !postedAt ? "Không đọc được nội dung bài viết." : null,
  };
}

async function readFollowers(page: Page) {
  const texts = await page.evaluate(() => {
    const main = document.querySelector("main");
    const header = main?.querySelector("header") ?? main;
    const links = Array.from(header?.querySelectorAll("a[href*='/followers']") ?? []);
    return {
      exact: links.flatMap((link) => Array.from(link.querySelectorAll("[title]"), (item) => item.getAttribute("title")))
        .concat(links.map((link) => link.getAttribute("title"))),
      visible: links.map((link) => (link as HTMLElement).innerText || ""),
      description: document.querySelector("meta[property='og:description'], meta[name='description']")?.getAttribute("content") ?? "",
    };
  });
  return texts.exact.map(parseCount).find((value) => value !== null)
    ?? metric("followers?|người theo dõi", [...texts.visible, texts.description]);
}

async function readAuthorReelViews(page: Page, profileUrl: string, id: string, views: Map<string, number>, signal: AbortSignal) {
  const grid = new URL("reels/", profileUrl);
  const status = await open(page, grid.href, signal);
  await requireAccess(page);
  if (status || !matchesPage(new URL(page.url()), grid)) return;
  await page.locator(GRID_LINKS).first().waitFor({ timeout: 5_000 }).catch(() => {});

  const seen = new Set<string>();
  for (let scrolls = 0, unchanged = 0; scrolls < 12 && unchanged < 3; scrolls++) {
    signal.throwIfAborted();
    await requireAccess(page);
    if (!matchesPage(new URL(page.url()), grid)) return;

    const cards = await page.locator(GRID_LINKS).evaluateAll((links, viewIcon) =>
      links.filter((link) => link.getClientRects().length > 0).map((link) => {
        const labels = Array.from(link.querySelectorAll("[aria-label], [title]"), (element) =>
          element.getAttribute("aria-label") ?? element.getAttribute("title") ?? "",
        );
        const icon = Array.from(link.querySelectorAll("[aria-label]")).find((element) =>
          viewIcon.test(element.getAttribute("aria-label") ?? ""),
        );
        const nearby = [];
        for (let group = icon?.parentElement, depth = 0; group && group !== link && depth < 3; group = group.parentElement, depth++) {
          if (group.innerText) nearby.push(group.innerText);
        }
        return { href: link.getAttribute("href") ?? "", labels: [link.getAttribute("aria-label") ?? "", ...labels], nearby };
      }), VIEW_ICON);
    const previous = seen.size;
    for (const card of cards) {
      const reel = readMediaLink(card.href);
      if (!reel) continue;
      seen.add(reel.id);
      const count = metric(VIEW_LABELS, card.labels) ?? card.nearby.map(parseCount).find((value) => value !== null);
      if (count !== undefined) views.set(reel.id, count);
    }
    if (seen.has(id)) return;
    unchanged = seen.size === previous ? unchanged + 1 : 0;
    if (unchanged < 3) await scrollGrid(page, cards.at(-1)?.href, 1_300, signal);
  }
}

function emptyRecord(post: TaggedReel): InstagramRecord {
  return {
    ...post, username: null, profileUrl: null, caption: null, postedAt: null,
    followers: null, likes: null, comments: null, shares: null, views: null,
    note: "Không thể mở bài viết trong phiên này.",
  };
}

type DetailCache = {
  followers: Map<string, number | null>;
  views: Map<string, number>;
};

async function collectReelDetails(
  page: Page, account: string, reels: TaggedReel[], callbacks: Callbacks, cache: DetailCache, dateRange?: CrawlDateRange,
) {
  const { followers, views } = cache;
  const { signal } = callbacks;

  for (const post of reels) {
    signal.throwIfAborted();
    let row: InstagramRecord;
    try {
      row = await readPost(page, post, signal);
    } catch (error) {
      if (signal.aborted || error instanceof InstagramAccessError || page.isClosed()) throw error;
      row = emptyRecord(post);
    }

    if (dateRange) {
      const day = postingDay(row.postedAt);
      if (!day || day < dateRange.from || day > dateRange.to) {
        callbacks.dateChecked?.(day !== null, row.id);
        continue;
      }
    }

    try {
      if (row.profileUrl) {
        if (!followers.has(row.profileUrl)) {
          const status = await open(page, row.profileUrl, signal);
          await requireAccess(page);
          if (!status && matchesPage(new URL(page.url()), new URL(row.profileUrl))) {
            await page.locator("main header, main a[href*='/followers']").first()
              .waitFor({ timeout: 7_000 }).catch(() => {});
            followers.set(row.profileUrl, await readFollowers(page));
          }
        }
        row.followers = followers.get(row.profileUrl) ?? null;
        if (row.views === null && row.username?.toLowerCase() !== account.toLowerCase()) {
          if (!views.has(row.id)) await readAuthorReelViews(page, row.profileUrl, row.id, views, signal);
          row.views = views.get(row.id) ?? null;
        }
      }
    } catch (error) {
      if (signal.aborted || error instanceof InstagramAccessError || page.isClosed()) {
        callbacks.record(row);
        throw error;
      }
      row.note = "Không thể đọc đủ dữ liệu từ trang người đăng.";
    }
    callbacks.record(row);
    if (dateRange) callbacks.dateChecked?.(true, row.id);
  }
}

export async function crawlTagged(
  page: Page, account: string, limit: number | null, callbacks: Callbacks,
  selection: CrawlSelection = { mode: "reel", position: 1 },
  scan: TaggedScan = { positions: new Map(), reels: new Map() },
) {
  const { signal } = callbacks;
  const dateRange = selection.mode === "date" ? selection : undefined;
  const maxReels = dateRange ? null : limit;
  const startsFresh = selection.mode === "date" ? selection.checked === undefined
    : selection.mode !== "resume" && selection.position === 1;
  if (startsFresh || !await isTaggedScanOpen(page, account, scan)) {
    scan.positions.clear();
    scan.reels.clear();
    scan.deepest = undefined;
    scan.documentTime = undefined;
    await openTagged(page, account, signal);
    scan.documentTime = await page.evaluate(() => performance.timeOrigin);
  } else {
    await requireAccess(page);
  }
  callbacks.discovering();
  const cache: DetailCache = { followers: new Map(), views: new Map() };
  let discovered = 0;
  let detailPage: Page | undefined;
  const closeDetails = () => { void detailPage?.close().catch(() => {}); };
  signal.addEventListener("abort", closeDetails, { once: true });
  try {
    for await (const reels of discoverTaggedReels(page, account, maxReels, selection, callbacks, scan)) {
      signal.throwIfAborted();
      discovered += reels.length;
      callbacks.found(discovered);
      if (!detailPage) {
        detailPage = await page.context().newPage();
        signal.throwIfAborted();
        await page.bringToFront();
      }
      await collectReelDetails(detailPage, account, reels, callbacks, cache, dateRange);
      if (discovered !== maxReels) callbacks.discovering();
    }
  } finally {
    signal.removeEventListener("abort", closeDetails);
    await detailPage?.close().catch(() => {});
  }
}
