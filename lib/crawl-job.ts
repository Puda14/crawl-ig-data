import { chromium, type Page } from "playwright";
import { type CrawlJob, type InstagramLogin, type InstagramRecord, hasReelDetails, isActive, isLoginActive } from "./instagram-data.ts";
import type { CrawlSelection } from "./crawl-selection.ts";
import type { TaggedLocation, TaggedLocationJob } from "./tagged-location.ts";
import { crawlTagged, locateTaggedReel, InstagramLoginRequired, instagramSessionExpiry, verifyInstagramSession, waitForInstagramSession } from "./instagram.ts";

type RunningJob = { job: CrawlJob; controller: AbortController };
type LoginOperation = Omit<InstagramLogin, "authentication">;
type RunningLocation = {
  job: TaggedLocationJob;
  location: TaggedLocation;
  controller: AbortController;
  done?: Promise<void>;
  page?: Page;
};

const state = globalThis as typeof globalThis & {
  instagramTaggedJob?: RunningJob;
  instagramLogin?: { login: LoginOperation; controller: AbortController };
  instagramSessionExpiry?: number | null;
  instagramSessionChecked?: boolean;
  instagramSessionChecking?: boolean;
  instagramTaggedLocation?: RunningLocation;
};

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

  const job: CrawlJob = {
    id: crypto.randomUUID(),
    status: "opening",
    account,
    limit,
    discovered: 0,
    ...(selection.mode === "date" ? { dateScan: { checked: 0, undated: 0 } } : {}),
    retained: previous.length,
    records: [...previous],
    message: "Đang mở Chrome và kết nối tới Instagram.",
  };
  const controller = new AbortController();
  state.instagramTaggedJob = { job, controller };
  void runJob(job, selection, controller.signal);
  return job;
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

async function withInstagramBrowser(signal: AbortSignal, work: (page: Page) => Promise<void>, headless = false) {
  let closeBrowser: (() => Promise<void>) | undefined;
  const onAbort = () => { void closeBrowser?.().catch(() => {}); };

  try {
    const browserPath = process.env.REELBEACON_BROWSER;
    const context = await chromium.launchPersistentContext(process.env.REELBEACON_PROFILE ?? ".instagram-session", {
      ...(browserPath ? { executablePath: browserPath } : { channel: "chrome" }),
      headless,
      locale: "en-US",
      timeout: 15_000,
      viewport: { width: 1366, height: 850 },
    });
    let closing: Promise<void> | undefined;
    closeBrowser = () => {
      closing ??= context.close();
      return closing;
    };
    signal.addEventListener("abort", onAbort, { once: true });
    signal.throwIfAborted();
    const page = context.pages()[0] ?? await context.newPage();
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

async function runJob(job: CrawlJob, selection: CrawlSelection, signal: AbortSignal) {
  const dateScan = job.dateScan;
  const setStatus = (status: CrawlJob["status"], message: string) => {
    if (!signal.aborted) Object.assign(job, { status, message });
  };
  let errorMessage: string | undefined;
  try {
    await withInstagramBrowser(signal, async (page) => {
      await crawlTagged(page, job.account, job.limit, {
        signal,
        discovering: () => setStatus("discovering", job.discovered
          ? `Đã tìm thấy ${job.discovered} Reel. Đang cuộn để tìm thêm.`
          : "Đang tìm Reel trong tab Được gắn thẻ."),
        seeking: (current, target, mode) => {
          const kind = mode === "reel" ? "Reel" : "ô Tagged";
          setStatus("discovering", `Đang tìm từ ${kind} #${target.toLocaleString("vi-VN")}. Đã quét ${current.toLocaleString("vi-VN")} ${kind}.`);
        },
        found: (count) => {
          job.discovered = count;
          setStatus("collecting", dateScan
            ? "Đang kiểm tra ngày đăng và thu thập các Reel trong khoảng ngày đã chọn."
            : `Đang đọc chi tiết các Reel vừa tìm thấy. Tổng đã tìm: ${count}.`);
        },
        dateChecked: (known) => {
          if (!dateScan) return;
          dateScan.checked += 1;
          if (!known) dateScan.undated += 1;
        },
        record: (record) => { job.records.push(record); },
      }, selection);
      state.instagramSessionExpiry = await instagramSessionExpiry(page);
      state.instagramSessionChecked = true;
    });
  } catch (error) {
    if (error instanceof InstagramLoginRequired) {
      state.instagramSessionExpiry = null;
      state.instagramSessionChecked = true;
    }
    errorMessage = jobError(error);
  } finally {
    if (signal.aborted) {
      Object.assign(job, { status: "stopped", message: "Đã dừng thu thập. Bạn vẫn có thể tải kết quả hiện có." });
    } else if (errorMessage) {
      setStatus("error", errorMessage);
    } else if (dateScan) {
      setStatus("complete", `Đã kiểm tra ${dateScan.checked} Reel và thu thập ${job.records.length} Reel trong khoảng ngày đã chọn.`);
    } else {
      const readable = job.records.slice(job.retained ?? 0).filter(hasReelDetails).length;
      if (!job.discovered) {
        setStatus("complete", "Không tìm thấy Reel từ điểm bắt đầu đã chọn.");
      } else if (!readable) {
        setStatus("error", `Tìm được ${job.discovered} link Tagged nhưng chưa đọc được chi tiết Reel nào.`);
      } else {
        setStatus("complete", `Đã đọc chi tiết ${readable} / ${job.discovered} Reel.`);
      }
    }
  }
}
