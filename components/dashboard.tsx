"use client";

import {
  Activity, ArrowUpRight, CircleAlert, CircleCheck, Download, Film,
  Instagram, ListFilter, LoaderCircle, LogIn, Play, Search, Square, Table2, X,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResultFilterControls } from "@/components/result-filter-controls";
import { TaggedCheckpoints } from "@/components/tagged-checkpoints";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DEFAULT_ACCOUNT, DEFAULT_LIMIT, MAX_LIMIT, TIME_ZONE, hasReelDetails, isActive, isLoginActive, normalizeAccount, taggedUrl,
  type CrawlJob, type InstagramLogin, type InstagramRecord,
} from "@/lib/instagram-data";
import { parseCrawlDateRange, type CrawlOffset } from "@/lib/crawl-selection";
import { filterRecords, parseResultFilters, resultFilterParams, type ResultFilterValues } from "@/lib/result-filters";
import { taggedLocationPath } from "@/lib/tagged-location";

const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: TIME_ZONE });
const dateOnlyFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: TIME_ZONE });
const numberFormat = new Intl.NumberFormat("vi-VN");
const statuses: Record<CrawlJob["status"], string> = {
  opening: "Đang mở Chrome",
  discovering: "Đang tìm Reel",
  collecting: "Đang thu thập",
  stopping: "Đang dừng",
  complete: "Hoàn tất",
  stopped: "Đã dừng",
  error: "Gián đoạn",
};
const authenticationStatus = {
  checking: { label: "Đang kiểm tra", color: "bg-slate-100 text-slate-700" },
  "signed-in": { label: "Đã đăng nhập", color: "bg-emerald-50 text-emerald-800" },
  "signed-out": { label: "Chưa đăng nhập", color: "bg-red-50 text-red-800" },
  unknown: { label: "Chưa xác minh", color: "bg-amber-50 text-amber-800" },
};
const emptyRecords: InstagramRecord[] = [];

function Metric({ value }: { value: number | null }) {
  return value === null
    ? <span className="text-muted-foreground" aria-label="Không có dữ liệu">—</span>
    : numberFormat.format(value);
}

export function Dashboard() {
  const [view, setView] = useState<"crawl" | "checkpoints">("crawl");
  const [account, setAccount] = useState(DEFAULT_ACCOUNT);
  const sourceAccount = normalizeAccount(account);
  const [limit, setLimit] = useState(String(DEFAULT_LIMIT));
  const [startMode, setStartMode] = useState<"begin" | "date" | CrawlOffset["mode"]>("begin");
  const [startPosition, setStartPosition] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [job, setJob] = useState<CrawlJob | null>(null);
  const [login, setLogin] = useState<InstagramLogin | null>(null);
  const [ready, setReady] = useState(false);
  const [pollFailed, setPollFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<ResultFilterValues>({});
  const [selected, setSelected] = useState<InstagramRecord | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = Boolean(job && isActive(job.status));
  const loginActive = isLoginActive(login);
  const checkingLogin = !ready || login?.authentication === "checking";
  const browserBusy = active || loginActive || checkingLogin;
  const authentication = authenticationStatus[login?.authentication ?? (pollFailed ? "unknown" : "checking")];
  const records = job?.records ?? emptyRecords;
  const params = resultFilterParams(filters);
  const criteria = parseResultFilters(params);
  const visible = criteria ? filterRecords(records, criteria) : [];
  if (job) params.set("jobId", job.id);
  const exportQuery = params.toString();
  const dateScan = job?.dateScan;
  const processed = dateScan?.checked ?? records.length - (job?.retained ?? 0);
  const discovered = job?.discovered ?? 0;
  const lastRecord = records.at(-1);
  const dateMode = startMode === "date";
  const dateRange = parseCrawlDateRange(fromDate, toDate);
  const canResume = Boolean(!dateMode && !dateScan && lastRecord && sourceAccount && job?.account === sourceAccount);
  const canResumeDate = dateMode && dateRange && dateScan && dateRange.from === dateScan.from && dateRange.to === dateScan.to &&
    job.account === sourceAccount && (job.status === "error" || job.status === "stopped");
  const limitValue = dateMode || limit === "" ? null : Number(limit);
  const validLimit = limitValue === null || (Number.isInteger(limitValue) && limitValue >= 1 && limitValue <= MAX_LIMIT);
  const position = Number(startPosition);
  const validStart = dateMode ? Boolean(dateRange) : startMode === "begin" || (Number.isSafeInteger(position) && position >= 1);
  const percent = discovered ? Math.round(processed / discovered * 100) : 0;

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const options = { cache: "no-store" as const, signal: controller.signal };
        const [crawlResponse, loginResponse] = await Promise.all([
          fetch("/api/crawl", options),
          fetch("/api/instagram/session", options),
        ]);
        if (!crawlResponse.ok || !loginResponse.ok) throw new Error();
        const [snapshot, session]: [CrawlJob | null, InstagramLogin | null] = await Promise.all([
          crawlResponse.json(), loginResponse.json(),
        ]);
        if (controller.signal.aborted) return;
        setJob(snapshot);
        setLogin(session);
        setReady(true);
        setPollFailed(false);
        const running = (snapshot && isActive(snapshot.status)) ||
          isLoginActive(session) || session?.authentication === "checking";
        timer = setTimeout(refresh, running ? 1_350 : 30_000);
      } catch {
        if (controller.signal.aborted) return;
        setPollFailed(true);
        timer = setTimeout(refresh, 3_000);
      }
    }
    if (!pending) void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [browserBusy, pending]);

  async function changeOperation(target: "crawl" | "login", method: "POST" | "DELETE", resume = false) {
    setPending(true);
    setError("");
    try {
      const response = await fetch(target === "crawl" ? "/api/crawl" : "/api/instagram/session", {
        method,
        ...(target === "crawl" && method === "POST" ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            account: sourceAccount,
            limit: limitValue,
            start: resume ? { mode: dateMode ? "resume-date" : "resume", jobId: job?.id }
              : dateMode ? dateRange
                : { mode: startMode === "begin" ? "reel" : startMode, position: startMode === "begin" ? 1 : position },
          }),
        } : {}),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Không gửi được yêu cầu.");
      }
      if (target === "login") {
        setLogin(body);
      } else {
        setJob(body);
        if (method === "POST" && !resume) setFilters({});
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Không gửi được yêu cầu.");
    } finally {
      setPending(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validStart || !validLimit) return;
    void changeOperation("crawl", "POST");
  }

  function setFilter(field: keyof ResultFilterValues, value: string) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  function openCaption(record: InstagramRecord) {
    setSelected(record);
    dialog.current?.showModal();
  }

  function selectCheckpoint(checkpointAccount: string, order: number) {
    setAccount(checkpointAccount);
    setStartMode("reel");
    setStartPosition(String(order));
    setView("crawl");
  }

  return (
    <div className="mt-7 space-y-5 sm:mt-8">
      <nav aria-label="Mục làm việc" className="flex flex-wrap gap-2">
        <Button variant={view === "crawl" ? "default" : "outline"} aria-pressed={view === "crawl"} onClick={() => setView("crawl")}>
          Thu thập
        </Button>
        <Button variant={view === "checkpoints" ? "default" : "outline"} aria-pressed={view === "checkpoints"} onClick={() => setView("checkpoints")}>
          Điểm quét đã lưu
        </Button>
      </nav>
      {view === "checkpoints" ? <TaggedCheckpoints busy={browserBusy || pending} onContinue={selectCheckpoint} /> : <>
      <section className="panel flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6" aria-labelledby="login-title">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 id="login-title" className="flex items-center gap-2.5 text-[17px] font-bold">
              <LogIn size={19} className="text-primary" aria-hidden="true" /> Phiên đăng nhập Instagram
            </h2>
            <span role="status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${authentication.color}`}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {authentication.label}
            </span>
          </div>
          <p role="status" className={`mt-1 text-sm ${login?.status === "error" ? "text-red-700" : "text-muted-foreground"}`}>
            {login?.message ?? "Đăng nhập trong Chrome. Phiên được lưu trên máy để dùng lại."}
          </p>
        </div>
        {loginActive
          ? <Button variant="outline" onClick={() => void changeOperation("login", "DELETE")} disabled={pending || login?.status === "stopping"}>
              Hủy đăng nhập
            </Button>
          : <Button variant="outline" onClick={() => void changeOperation("login", "POST")} disabled={browserBusy || pending}>
              <LogIn aria-hidden="true" /> Đăng nhập Instagram
            </Button>}
      </section>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="grid items-stretch gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section className="panel p-5 sm:p-6" aria-labelledby="source-title">
          <h2 id="source-title" className="flex items-center gap-2.5 text-[17px] font-bold">
            <Instagram size={19} className="text-primary" aria-hidden="true" /> Nguồn thu thập
          </h2>
          <form onSubmit={start} className="mt-4">
            <label htmlFor="account" className="mb-1.5 block text-xs font-semibold">Tài khoản Instagram</label>
            <Input id="account" value={account} onChange={(event) => setAccount(event.target.value)}
              aria-describedby="account-help" aria-invalid={Boolean(account.trim() && !sourceAccount)}
              placeholder="@ten_tai_khoan" disabled={browserBusy || pending} required />
            <p id="account-help" className="mt-1.5 text-xs text-muted-foreground">Nhập tên tài khoản, có thể kèm @.</p>
            {sourceAccount && <a href={taggedUrl(sourceAccount)} target="_blank" rel="noreferrer"
              className="mt-4 flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-muted/45 px-3.5 py-2.5 transition-colors hover:border-primary/35 hover:bg-accent/60"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold">@{sourceAccount}</span>
                <span className="text-xs text-muted-foreground">Tab thứ ba · Được gắn thẻ (Tagged)</span>
              </span>
              <ArrowUpRight size={16} className="shrink-0 text-primary" aria-hidden="true" />
            </a>}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {!dateMode && <div>
                <label htmlFor="limit" className="mb-1.5 block text-xs font-semibold">Số Reel tối đa</label>
                <Input id="limit" type="number" min={1} max={MAX_LIMIT} step={1} placeholder="Tất cả" aria-describedby="limit-help"
                  value={limit} onChange={(event) => setLimit(event.target.value)} disabled={browserBusy || pending}
                />
              </div>}
              <div>
                <label htmlFor="start-mode" className="mb-1.5 block text-xs font-semibold">Bắt đầu từ</label>
                <select id="start-mode" value={startMode} disabled={browserBusy || pending}
                  onChange={(event) => setStartMode(event.target.value as typeof startMode)}
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary">
                  <option value="begin">Đầu danh sách</option>
                  <option value="reel">Thứ tự Reel</option>
                  <option value="tagged">Vị trí trong Tagged</option>
                  <option value="date">Theo khoảng ngày</option>
                </select>
              </div>
              {startMode !== "begin" && !dateMode && <div>
                <label htmlFor="start-position" className="mb-1.5 block text-xs font-semibold">
                  {startMode === "reel" ? "Thứ tự Reel bắt đầu" : "Vị trí Tagged bắt đầu"}
                </label>
                <Input id="start-position" type="number" min={1} step={1} required placeholder="Ví dụ 26"
                  value={startPosition} onChange={(event) => setStartPosition(event.target.value)} disabled={browserBusy || pending} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {startMode === "reel" ? "Thứ tự chỉ tính các Reel." : "Vị trí tính cả ảnh và Reel trong lưới."}
                </p>
              </div>}
              {dateMode && <>
                <div className="sm:col-start-1">
                  <label htmlFor="crawl-from-date" className="mb-1.5 block text-xs font-semibold">Từ ngày đăng</label>
                  <Input id="crawl-from-date" type="date" required max={toDate || undefined}
                    value={fromDate} onChange={(event) => setFromDate(event.target.value)} disabled={browserBusy || pending} />
                </div>
                <div>
                  <label htmlFor="crawl-to-date" className="mb-1.5 block text-xs font-semibold">Đến ngày đăng</label>
                  <Input id="crawl-to-date" type="date" required min={fromDate || undefined}
                    value={toDate} onChange={(event) => setToDate(event.target.value)} disabled={browserBusy || pending} />
                </div>
              </>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {active
                ? <Button type="button" variant="outline" key="stop"
                    onClick={() => void changeOperation("crawl", "DELETE")} disabled={pending || job?.status === "stopping"}>
                    <Square aria-hidden="true" /> Dừng thu thập
                  </Button>
                : <>
                    <Button type="submit" disabled={browserBusy || pending || !sourceAccount || !validStart || !validLimit}>
                      <Play aria-hidden="true" /> Bắt đầu thu thập
                    </Button>
                    {canResume && <Button type="button" variant="outline"
                      disabled={browserBusy || pending || !validLimit}
                      onClick={() => void changeOperation("crawl", "POST", true)}>
                      {lastRecord?.reelOrder ? `Tiếp tục sau Reel #${numberFormat.format(lastRecord.reelOrder)}` : "Tiếp tục sau Reel cuối"}
                    </Button>}
                    {canResumeDate && <Button type="button" variant="outline" disabled={browserBusy || pending}
                      onClick={() => void changeOperation("crawl", "POST", true)}>
                      Tiếp tục quét theo ngày
                    </Button>}
                  </>}
            </div>
          </form>
          <p id="limit-help" className="mt-2 text-xs text-muted-foreground">
            {dateMode
              ? "Tính cả hai ngày theo UTC+7. Thu thập mọi Reel phù hợp trong tab Được gắn thẻ mà Instagram tải được."
              : `Nhập từ 1 đến ${numberFormat.format(MAX_LIMIT)} hoặc để trống để lấy tất cả Reel tìm được.`}
          </p>
        </section>

        <section className="panel flex flex-col p-5 sm:p-6" aria-labelledby="progress-title">
          <h2 id="progress-title" className="flex items-center gap-2.5 text-[17px] font-bold">
            <Activity size={19} className="text-primary" aria-hidden="true" /> Tiến độ
          </h2>
          <div className="mt-4 flex min-h-14 items-start gap-3" role="status">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary">
              {job?.status === "error" || pollFailed
                ? <CircleAlert size={19} aria-hidden="true" />
                : active
                  ? <LoaderCircle size={19} className="animate-spin" aria-hidden="true" />
                  : <CircleCheck size={19} aria-hidden="true" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold">{pollFailed ? "Đang thử kết nối lại" : job ? statuses[job.status] : "Sẵn sàng"}</p>
              <p className="mt-0.5 text-sm leading-5 text-muted-foreground">
                {pollFailed ? "Không đọc được tiến độ từ ứng dụng." : job?.message ?? "Chrome sẽ mở khi bạn bắt đầu thu thập."}
              </p>
              {!!dateScan?.undated && <p className="mt-1 text-xs text-muted-foreground">
                Bỏ qua {numberFormat.format(dateScan.undated)} Reel chưa xác định được ngày đăng.
              </p>}
            </div>
          </div>
          <div className="mt-auto pt-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              <span>{dateScan ? "Đã kiểm tra ngày / Đã tìm thấy" : "Đã xử lý / Đã tìm thấy"}</span>
              <span className="tabular-nums">{processed} / {discovered}</span>
            </div>
            {(!dateScan || active || job.status === "complete") && <progress className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-accent [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-accent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
              value={dateScan && active ? undefined : percent} max={100} aria-label="Tiến độ thu thập"
            />}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {[
          { label: "Reel tìm thấy", value: discovered, icon: Film },
          { label: "Reel có dữ liệu", value: records.filter(hasReelDetails).length, icon: ListFilter },
        ].map(({ label, value, icon: Icon }) => (
          <div className="panel flex min-w-0 items-center gap-3.5 p-3.5 sm:p-4" key={label}>
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary">
              <Icon size={18} aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <p className="mt-0.5 text-xl leading-6 font-bold tabular-nums">{numberFormat.format(value)}</p>
            </div>
          </div>
        ))}
      </div>

      <section className="panel min-w-0" aria-labelledby="results-title">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
          <h2 id="results-title" className="flex items-center gap-2.5 text-[17px] font-bold">
            <Table2 size={18} className="text-primary" aria-hidden="true" /> Reel được gắn thẻ
          </h2>
          <div className="flex flex-wrap gap-2">
            {(["Excel", "CSV"] as const).map((format) => visible.length
              ? <Button key={format} asChild variant="outline">
                  <a href={`/api/crawl/${format.toLowerCase()}?${exportQuery}`} download>
                    <Download aria-hidden="true" /> Tải {format}
                  </a>
                </Button>
              : <Button key={format} disabled variant="outline"><Download aria-hidden="true" /> Tải {format}</Button>)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-4 py-4 sm:px-5">
          <div className="relative w-full sm:w-72">
            <Search size={16} className="pointer-events-none absolute top-3 left-3 text-muted-foreground" aria-hidden="true" />
            <Input type="search" className="pl-9" value={filters.q ?? ""} onChange={(event) => setFilter("q", event.target.value)}
              aria-label="Tìm theo tài khoản, caption hoặc link" placeholder="Tìm tài khoản, caption hoặc link"
            />
          </div>
        </div>

        <ResultFilterControls values={filters} onChange={setFilter} onReset={() => setFilters({})} invalid={!criteria} />

        <div className="overflow-x-auto focus-visible:outline-offset-[-2px]" tabIndex={0} role="region" aria-label="Bảng kết quả có thể cuộn ngang">
          <Table className="min-w-[960px]">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Thứ tự Reel</TableHead>
                <TableHead>Tài khoản</TableHead>
                <TableHead>Caption</TableHead>
                <TableHead>Ngày đăng</TableHead>
                <TableHead className="text-right">Followers</TableHead>
                <TableHead className="text-right">Lượt tim</TableHead>
                <TableHead className="text-right">Bình luận</TableHead>
                <TableHead className="text-right">Chia sẻ</TableHead>
                <TableHead className="text-right">Lượt xem</TableHead>
                <TableHead>Link Reel</TableHead>
                <TableHead className="pr-5">Vị trí trong Tagged</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((record) => (
                <TableRow key={record.id} className="hover:bg-muted/40">
                  <TableCell className="pl-5 tabular-nums"><Metric value={record.reelOrder ?? null} /></TableCell>
                  <TableCell className="font-semibold">
                    {record.profileUrl
                      ? <a className="text-primary hover:underline" href={record.profileUrl} target="_blank" rel="noreferrer">@{record.username}</a>
                      : "—"}
                  </TableCell>
                  <TableCell className="max-w-56">
                    {record.caption || record.note
                      ? <button className="block max-w-full cursor-pointer truncate text-left hover:text-primary hover:underline"
                          onClick={() => openCaption(record)} aria-label={`Xem chi tiết bài ${record.id}`}>
                          {record.caption || record.note}
                        </button>
                      : "—"}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {record.postedAt ? (record.postedAt.length === 10 ? dateOnlyFormat : dateFormat).format(new Date(record.postedAt)) : "—"}
                  </TableCell>
                  {[record.followers, record.likes, record.comments, record.shares, record.views].map((value, index) => (
                    <TableCell key={index} className="text-right tabular-nums"><Metric value={value} /></TableCell>
                  ))}
                  <TableCell>
                    <a className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" href={record.url} target="_blank" rel="noreferrer">
                      Mở Reel <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </TableCell>
                  <TableCell className="pr-5">
                    {job && record.taggedPosition
                      ? <a href={taggedLocationPath({ account: job.account, reel: record.id, position: record.taggedPosition })}
                          target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                          aria-label={`Mở vị trí ${record.taggedPosition} trong Tagged`}>
                          #{numberFormat.format(record.taggedPosition)} <ArrowUpRight size={14} aria-hidden="true" />
                        </a>
                      : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {visible.length ? (
          <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
            Hiển thị {visible.length} / {records.length} bản ghi. Dấu — là dữ liệu Instagram chưa cung cấp.
          </p>
        ) : (
          <div className="grid min-h-36 place-content-center justify-items-center px-4 py-5 text-center">
            <span className="mb-2.5 grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground"><Table2 size={18} aria-hidden="true" /></span>
            <p className="text-sm font-semibold">{records.length ? "Không tìm thấy bản ghi phù hợp" : "Chưa có bản ghi"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {records.length ? "Thử thay đổi từ khóa hoặc bộ lọc." : active ? "Kết quả sẽ xuất hiện khi từng bài được xử lý." : "Bắt đầu thu thập để xem kết quả tại đây."}
            </p>
          </div>
        )}
      </section>

      <dialog ref={dialog} onClose={() => setSelected(null)} aria-labelledby="caption-title"
        className="fixed inset-0 m-auto w-[min(34rem,calc(100%-2rem))] rounded-2xl border border-border bg-background p-5 text-foreground shadow-xl backdrop:bg-black/35 sm:p-6"
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="caption-title" className="pt-2 text-lg font-bold">Chi tiết bài viết</h2>
          <Button variant="ghost" className="min-h-9 px-2.5" aria-label="Đóng chi tiết" onClick={() => dialog.current?.close()}>
            <X aria-hidden="true" />
          </Button>
        </div>
        {selected && <>
          {selected.username && <p className="mt-2 text-sm font-semibold text-primary">@{selected.username}</p>}
          {selected.caption && <p className="mt-3 max-h-[50vh] overflow-y-auto text-sm leading-6 wrap-anywhere whitespace-pre-wrap">{selected.caption}</p>}
          {selected.note && <p className="mt-3 text-sm text-muted-foreground">{selected.note}</p>}
          <a className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline" href={selected.url} target="_blank" rel="noreferrer">
            Mở Reel trên Instagram <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </>}
      </dialog>
      </>}
    </div>
  );
}
