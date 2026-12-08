import { chromium, type BrowserContext, type Page } from "playwright";
import { type CrawlJob, type InstagramLogin, type InstagramRecord, hasReelDetails, isActive, isLoginActive } from "./instagram-data.ts";
import type { CrawlSelection } from "./crawl-selection.ts";
import type { TaggedLocation, TaggedLocationJob } from "./tagged-location.ts";
import { crawlTagged, locateTaggedReel, InstagramLoginRequired, instagramSessionExpiry, isTaggedScanOpen, verifyInstagramSession, waitForInstagramSession, type TaggedScan } from "./instagram.ts";
import type { TaggedCheckpoint, TaggedCheckpointSnapshot } from "./tagged-checkpoint.ts";
import { readTaggedCheckpoints, saveTaggedCheckpoint } from "./tagged-checkpoint-store.ts";

type RunningJob = { job: CrawlJob; controller: AbortController; checkedDates?: Set<string> };
type LoginOperation = Omit<InstagramLogin, "authentication">;
type RunningLocation = {
  job: TaggedLocationJob;
  location: TaggedLocation;
  controller: AbortController;
  done?: Promise<void>;
  page?: Page;
};
type CrawlTab = { page: Page; scan: TaggedScan };
type CrawlBrowser = { context: BrowserContext; tabs: Map<string, CrawlTab> };

const state = globalThis as typeof globalThis & {
  instagramTaggedJob?: RunningJob;
  instagramLogin?: { login: LoginOperation; controller: AbortController };
  instagramSessionExpiry?: number | null;
  instagramSessionChecked?: boolean;
  instagramSessionChecking?: boolean;
  instagramTaggedLocation?: RunningLocation;
  instagramCrawlBrowser?: CrawlBrowser;
  instagramUnwrittenCheckpoints?: Map<string, TaggedCheckpoint>;
};

export async function currentTaggedCheckpoints(): Promise<TaggedCheckpointSnapshot> {
  const saved = await readTaggedCheckpoints();
  const tabs = state.instagramCrawlBrowser?.tabs ?? [];
  const live = await Promise.all(Array.from(tabs, async ([account, { page, scan }]) => {
    if (!scan.reels.size || !await isTaggedScanOpen(page, account, scan)) return null;
    return { account, reelOrder: scan.reels.size, taggedPosition: scan.positions.size };
  }));
  return { saved, live: live.filter((point) => point !== null), writeFailed: Boolean(state.instagramUnwrittenCheckpoints?.size) };
}

export function currentJob() {
  return state.instagramTaggedJob?.job ?? null;
}

function loginSnapshot(): InstagramLogin {
  const operation = state.instagramLogin?.login;
  const expiry = state.instagramSessionExpiry;
  const authentication = state.instagramSessionChecking ? "checking"
    : expiry === undefined ? "unknown"
    : expiry !== null && expiry > Date.now() ? "signed-in" : "signed-out";
  const message = {
    checking: "Đang kiểm tra phiên Chrome đã lưu.",
    "signed-in": "Bạn có thể bắt đầu thu thập.",
    "signed-out": "Đăng nhập trong Chrome để lưu phiên trên máy.",
    unknown: "Chưa xác minh được phiên. Bạn có thể mở Instagram để kiểm tra.",
  }[authentication];
  return {
    status: operation?.status ?? "idle",
    authentication,
    message: operation && (operation.status !== "saved" || authentication === "signed-in") ? operation.message : message,
  };
}

export function currentLogin() {
  if (!state.instagramSessionChecked && !browserBusy()) {
    state.instagramSessionChecked = true;
    state.instagramSessionChecking = true;
    void checkSavedSession();
  }
  return loginSnapshot();
}

function crawlOrLoginBusy() {
  const job = currentJob();
  return state.instagramSessionChecking || isLoginActive(state.instagramLogin?.login ?? null) || (job && isActive(job.status));
}

function browserBusy() {
  const status = state.instagramTaggedLocation?.job.status;
  return crawlOrLoginBusy() || status === "searching" || status === "found" || status === "closing";
}

export function currentTaggedLocation(id: string) {
  const current = state.instagramTaggedLocation;
  return current?.job.id === id ? current.job : null;
}

export function startTaggedLocation(location: TaggedLocation) {
  if (crawlOrLoginBusy()) return null;
  const previous = state.instagramTaggedLocation;
  if (previous && previous.location.account === location.account && previous.location.reel === location.reel &&
    (previous.job.status === "searching" || previous.job.status === "found")) {
    void previous.page?.bringToFront().catch(() => {});
    return previous.job;
  }

  previous?.controller.abort();
  const current: RunningLocation = {
    job: { id: crypto.randomUUID(), status: "searching", message: "Đang mở tab Được gắn thẻ và tìm Reel trong lưới." },
    location,
    controller: new AbortController(),
  };
  state.instagramTaggedLocation = current;
  current.done = runTaggedLocation(current, previous?.done);
  return current.job;
}

export function stopTaggedLocation(id: string) {
  const current = state.instagramTaggedLocation;
  if (current?.job.id !== id) return null;
  if (current.job.status === "searching" || current.job.status === "found") {
    Object.assign(current.job, { status: "closing", message: "Đang đóng cửa sổ Chrome." });
    current.controller.abort();
  }
  return current.job;
}

export function startLogin() {
  if (browserBusy()) return null;
  const login: LoginOperation = { status: "opening", message: "Đang mở trang đăng nhập Instagram trong Chrome." };
  const controller = new AbortController();
  state.instagramLogin = { login, controller };
  void runLogin(login, controller.signal);
  return loginSnapshot();
}

export function stopLogin() {
  const current = state.instagramLogin;
  if (current && isLoginActive(current.login)) {
    Object.assign(current.login, { status: "stopping", message: "Đang đóng cửa sổ đăng nhập." });
    current.controller.abort();
  }
  return loginSnapshot();
}

export function startJob(account: string, limit: number | null, selection: CrawlSelection, previous: InstagramRecord[] = []) {
  if (browserBusy()) return null;

  const checkedDates = selection.mode === "date" ? new Set(selection.checked) : undefined;
  const job: CrawlJob = {
    id: crypto.randomUUID(),
    status: "opening",
    account,
    limit,
    discovered: checkedDates?.size ?? 0,
    ...(selection.mode === "date" ? { dateScan: { from: selection.from, to: selection.to,
      checked: checkedDates?.size ?? 0, undated: selection.undated ?? 0 } } : {}),
    retained: previous.length,
    records: [...previous],
    message: "Đang mở Chrome và kết nối tới Instagram.",
  };
  const controller = new AbortController();
  state.instagramTaggedJob = { job, controller, checkedDates };
  void runJob(job, selection, controller.signal, checkedDates);
  return job;
}

export function resumeDateJob(account: string, jobId: unknown) {
  const previous = state.instagramTaggedJob;
  const date = previous?.job.dateScan;
  if (!previous || !date || !previous.checkedDates || previous.job.id !== jobId || previous.job.account !== account ||
    (previous.job.status !== "stopped" && previous.job.status !== "error")) return null;
  return startJob(account, null, { mode: "date", from: date.from, to: date.to,
    checked: previous.checkedDates, undated: date.undated }, previous.job.records);
}

export function stopJob() {
  const current = state.instagramTaggedJob;
  if (current && isActive(current.job.status)) {
    current.job.status = "stopping";
    current.job.message = "Đang dừng và giữ kết quả đã thu thập.";
    current.controller.abort();
  }
  return current?.job ?? null;
}

function jobError(error: unknown) {
  if (!(error instanceof Error)) return "Phiên thu thập gặp lỗi.";
  if (error.name === "TimeoutError") return "Trang Instagram tải quá lâu. Vui lòng thử lại.";
  if (/executable doesn't exist|Chromium distribution .* is not found|Failed to launch/i.test(error.message)) {
    return "Không mở được Chrome. Hãy kiểm tra Google Chrome đã được cài trên máy.";
  }
  if (/ProcessSingleton|profile.*in use/i.test(error.message)) {
    return "Cửa sổ dùng phiên Instagram đang mở. Hãy đóng cửa sổ đó rồi thử lại.";
  }
  if (/Target page, context or browser has been closed/i.test(error.message)) return "Cửa sổ Chrome đã đóng.";
  if (/net::ERR_/i.test(error.message)) return "Không kết nối được Instagram. Hãy kiểm tra kết nối mạng rồi thử lại.";
  return error.message;
}

function launchInstagramBrowser(headless: boolean) {
  const browserPath = process.env.REELBEACON_BROWSER;
  return chromium.launchPersistentContext(process.env.REELBEACON_PROFILE ?? ".instagram-session", {
    ...(browserPath ? { executablePath: browserPath } : { channel: "chrome" }),
    headless,
    locale: "en-US",
    timeout: 15_000,
    viewport: { width: 1366, height: 850 },
  });
}

async function crawlTab(account: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let browser = state.instagramCrawlBrowser;
  if (!browser) {
    const context = await launchInstagramBrowser(false);
    const opened: CrawlBrowser = { context, tabs: new Map() };
    state.instagramCrawlBrowser = opened;
    context.once("close", () => {
      if (state.instagramCrawlBrowser === opened) state.instagramCrawlBrowser = undefined;
    });
    browser = opened;
  }
  signal.throwIfAborted();
  const current = browser.tabs.get(account);
  if (current && !current.page.isClosed()) return current;
  const claimed = new Set(Array.from(browser.tabs.values(), ({ page }) => page));
  const page = browser.context.pages().find((tab) => tab.url() === "about:blank" && !claimed.has(tab)) ?? await browser.context.newPage();
  const tab: CrawlTab = { page, scan: { positions: new Map(), reels: new Map() } };
  browser.tabs.set(account, tab);
  const tabs = browser.tabs;
  page.once("close", () => { if (tabs.get(account) === tab) tabs.delete(account); });
  return tab;
}

async function persistCheckpoint(point: TaggedCheckpoint) {
  const unwritten = (state.instagramUnwrittenCheckpoints ??= new Map());
  const pending = unwritten.get(point.account);
  const deepest = pending && pending.taggedPosition > point.taggedPosition ? pending : point;
  try {
    await saveTaggedCheckpoint(deepest);
    unwritten.delete(point.account);
  } catch (error) {
    if (!pending) console.error("Could not save Tagged checkpoint", error);
    unwritten.set(point.account, deepest);
  }
}

async function withInstagramBrowser(signal: AbortSignal, work: (page: Page) => Promise<void>, headless = false) {
  let closeBrowser: (() => Promise<void>) | undefined;
  const onAbort = () => { void closeBrowser?.().catch(() => {}); };

  try {
    const held = state.instagramCrawlBrowser?.context;
    const context = held ?? await launchInstagramBrowser(headless);
    let closing: Promise<void> | undefined;
    if (!held) closeBrowser = () => closing ??= context.close();
    signal.addEventListener("abort", onAbort, { once: true });
    signal.throwIfAborted();
    const page = (held ? undefined : context.pages()[0]) ?? await context.newPage();
    if (held) closeBrowser = () => closing ??= page.close().catch(() => {});
    signal.throwIfAborted();
    await work(page);
  } finally {
    signal.removeEventListener("abort", onAbort);
    await closeBrowser?.();
  }
}

async function runTaggedLocation(current: RunningLocation, previous?: Promise<void>) {
  const { job, location, controller } = current;
  const { signal } = controller;
  try {
    await previous;
    signal.throwIfAborted();
    await withInstagramBrowser(signal, async (page) => {
      current.page = page;
      await locateTaggedReel(page, location, signal);
      await page.bringToFront();
      Object.assign(job, { status: "found", message: "Đã cuộn tới Reel và đánh dấu bằng viền tím trong Chrome." });
      if (!page.isClosed() && !signal.aborted) await page.waitForEvent("close", { timeout: 0 });
    });
    Object.assign(job, { status: "closed", message: "Đã đóng cửa sổ Chrome." });
  } catch (error) {
    if (error instanceof InstagramLoginRequired) {
      state.instagramSessionExpiry = null;
      state.instagramSessionChecked = true;
    }
    Object.assign(job, signal.aborted || current.page?.isClosed() && job.status === "found"
      ? { status: "closed", message: "Đã đóng cửa sổ Chrome." }
      : { status: "error", message: jobError(error) });
  } finally {
    current.page = undefined;
  }
}

async function checkSavedSession() {
  const signal = AbortSignal.timeout(25_000);
  try {
    await withInstagramBrowser(signal, async (page) => {
      state.instagramSessionExpiry = await verifyInstagramSession(page, signal);
    }, true);
  } catch {
    state.instagramSessionExpiry = undefined;
  } finally {
    state.instagramSessionChecking = false;
  }
}

async function runLogin(login: LoginOperation, signal: AbortSignal) {
  try {
    await withInstagramBrowser(signal, async (page) => {
      state.instagramSessionExpiry = await waitForInstagramSession(page, signal, () => {
        state.instagramSessionExpiry = null;
        Object.assign(login, { status: "waiting", message: "Đăng nhập trong Chrome và hoàn tất xác thực nếu Instagram yêu cầu." });
      });
      state.instagramSessionChecked = true;
    });
    signal.throwIfAborted();
    Object.assign(login, { status: "saved", message: "Đã lưu phiên Instagram trên máy. Bạn có thể bắt đầu thu thập." });
  } catch (error) {
    Object.assign(login, signal.aborted
      ? { status: "stopped", message: "Đã hủy lần đăng nhập này." }
      : { status: "error", message: jobError(error) });
  }
}

async function runJob(job: CrawlJob, selection: CrawlSelection, signal: AbortSignal, checkedDates?: Set<string>) {
  const dateScan = job.dateScan;
  const alreadyChecked = job.discovered;
  const recordIndexes = dateScan ? new Map(job.records.map(({ id }, index) => [id, index])) : undefined;
  const setStatus = (status: CrawlJob["status"], message: string) => {
    if (!signal.aborted) Object.assign(job, { status, message });
  };
  let errorMessage: string | undefined;
  let scanSummary: string | undefined;
  try {
    const { page, scan } = await crawlTab(job.account, signal);
    await page.bringToFront();
    await crawlTagged(page, job.account, job.limit, {
      signal,
      checkpoint: persistCheckpoint,
      discovering: () => setStatus("discovering", job.discovered
        ? `Đã tìm thấy ${job.discovered} Reel. Đang cuộn để tìm thêm.`
        : "Đang tìm Reel trong tab Được gắn thẻ."),
      seeking: (current, target, mode, totals) => {
        const kind = mode === "reel" ? "Reel" : "ô Tagged";
        const checkpoint = `${kind} #${target.toLocaleString("vi-VN")}`;
        setStatus("discovering", `Đang tìm từ ${checkpoint}. Đã quét ${current.toLocaleString("vi-VN")} ${kind}.`);
        if (current < target) {
          scanSummary = `Đã quét ${totals.reels.toLocaleString("vi-VN")} Reel trong ${totals.tagged.toLocaleString("vi-VN")} ô Tagged, chưa tới ${checkpoint}.`;
        } else {
          scanSummary = `Đã quét tới ${checkpoint} nhưng chưa thấy Reel phù hợp từ vị trí đó.`;
        }
      },
      found: (count) => {
        job.discovered = alreadyChecked + count;
        setStatus("collecting", dateScan
          ? "Đang kiểm tra ngày đăng và thu thập các Reel trong khoảng ngày đã chọn."
          : `Đang đọc chi tiết các Reel vừa tìm thấy. Tổng đã tìm: ${count}.`);
      },
      dateChecked: (known, id) => {
        if (!dateScan || !checkedDates || checkedDates.has(id)) return;
        checkedDates.add(id);
        dateScan.checked = checkedDates.size;
        if (!known) dateScan.undated += 1;
      },
      record: (record) => {
        const index = recordIndexes?.get(record.id) ?? job.records.length;
        job.records[index] = record;
        recordIndexes?.set(record.id, index);
      },
    }, selection, scan);
    state.instagramSessionExpiry = await instagramSessionExpiry(page);
    state.instagramSessionChecked = true;
  } catch (error) {
    if (error instanceof InstagramLoginRequired) {
      state.instagramSessionExpiry = null;
      state.instagramSessionChecked = true;
    }
    errorMessage = jobError(error);
  } finally {
    const unsaved = state.instagramUnwrittenCheckpoints?.get(job.account);
    if (unsaved) await persistCheckpoint(unsaved);
    if (signal.aborted) {
      Object.assign(job, { status: "stopped", message: "Đã dừng thu thập. Bạn vẫn có thể tải kết quả hiện có." });
    } else if (errorMessage) {
      setStatus("error", scanSummary && !job.discovered ? `${errorMessage} ${scanSummary}` : errorMessage);
    } else if (dateScan) {
      setStatus("complete", `Đã kiểm tra ${dateScan.checked} Reel và thu thập ${job.records.length} Reel trong khoảng ngày đã chọn.`);
    } else {
      const readable = job.records.slice(job.retained ?? 0).filter(hasReelDetails).length;
      if (!job.discovered) {
        setStatus("complete", scanSummary ?? "Không tìm thấy Reel từ điểm bắt đầu đã chọn.");
      } else if (!readable) {
        setStatus("error", `Tìm được ${job.discovered} link Tagged nhưng chưa đọc được chi tiết Reel nào.`);
      } else {
        setStatus("complete", `Đã đọc chi tiết ${readable} / ${job.discovered} Reel.`);
      }
    }
  }
}
