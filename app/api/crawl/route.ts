import { currentJob, resumeDateJob, startJob, stopJob } from "@/lib/crawl-job";
import { MAX_LIMIT, isActive, normalizeAccount, type InstagramRecord } from "@/lib/instagram-data";
import { parseCrawlDateRange, type CrawlSelection } from "@/lib/crawl-selection";
import { isLocalRequest } from "@/lib/local-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
  return Response.json(currentJob(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const account = normalizeAccount(body?.account);
  if (!account) return Response.json({ error: "Nhập tên tài khoản Instagram hợp lệ." }, { status: 400 });
  const start = body?.start ?? { mode: "reel", position: 1 };
  if (start.mode === "resume-date") {
    const job = resumeDateJob(account, start.jobId);
    return job
      ? Response.json(job, { status: 202 })
      : Response.json({ error: "Không thể tiếp tục lượt quét theo ngày này. Hãy kiểm tra phiên hiện tại và trạng thái Chrome." }, { status: 409 });
  }
  const limit = start.mode === "date" ? null : body?.limit;
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)) {
    return Response.json({ error: `Nhập số Reel từ 1 đến ${MAX_LIMIT.toLocaleString("vi-VN")}.` }, { status: 400 });
  }
  let selection: CrawlSelection;
  let retained: InstagramRecord[] | undefined;
  if (start.mode === "date") {
    const range = parseCrawlDateRange(start.from, start.to);
    if (!range) return Response.json({ error: "Chọn ngày bắt đầu và ngày kết thúc hợp lệ." }, { status: 400 });
    selection = range;
  } else if (start.mode === "resume") {
    const previous = currentJob();
    const last = previous?.records.at(-1);
    if (!previous || previous.id !== start.jobId || previous.account !== account || previous.dateScan || isActive(previous.status) || !last) {
      return Response.json({ error: "Không có phiên phù hợp để tiếp tục. Hãy kiểm tra tài khoản và kết quả hiện tại." }, { status: 409 });
    }
    retained = previous.records;
    selection = { mode: "resume", after: last.id, existing: new Set(retained.map(({ id }) => id)) };
  } else {
    if ((start.mode !== "reel" && start.mode !== "tagged") ||
      !Number.isSafeInteger(start.position) || start.position < 1) {
      return Response.json({ error: "Nhập thứ tự hoặc vị trí bắt đầu là số nguyên từ 1." }, { status: 400 });
    }
    selection = { mode: start.mode, position: start.position };
  }
  const job = startJob(account, limit, selection, retained);
  return job
    ? Response.json(job, { status: 202 })
    : Response.json({ error: "Chrome đang bận. Nếu đang xem vị trí trong Tagged, hãy đóng cửa sổ đó trước khi thu thập." }, { status: 409 });
}

export function DELETE(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
  return Response.json(stopJob());
}
