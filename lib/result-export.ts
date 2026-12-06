import { currentJob } from "./crawl-job.ts";
import { buildCsv } from "./csv.ts";
import { buildExcel } from "./excel.ts";
import { isLocalRequest } from "./local-request.ts";
import { filterRecords, parseResultFilters } from "./result-filters.ts";

export function downloadResults(request: Request, format: "xlsx" | "csv") {
  if (!isLocalRequest(request)) return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });

  const job = currentJob();
  if (!job?.records.length) return Response.json({ error: "Chưa có dữ liệu để tải." }, { status: 404 });
  const params = new URL(request.url).searchParams;
  const jobId = params.get("jobId");
  if (jobId && jobId !== job.id) {
    return Response.json({ error: "Phiên thu thập đã thay đổi. Hãy tải lại kết quả." }, { status: 409 });
  }
  const filters = parseResultFilters(params);
  if (!filters) return Response.json({ error: "Bộ lọc không hợp lệ." }, { status: 400 });
  const rows = filterRecords(job.records, filters);
  if (!rows.length) return Response.json({ error: "Không có bản ghi phù hợp để tải." }, { status: 404 });

  const source = { origin: `http://${request.headers.get("host")}`, account: job.account };
  return new Response(format === "csv" ? buildCsv(rows, source) : new Uint8Array(buildExcel(rows, source)), {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${job.account}-tagged.${format}"`,
      "Cache-Control": "no-store",
    },
  });
}
