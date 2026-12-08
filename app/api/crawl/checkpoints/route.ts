import { currentTaggedCheckpoints } from "@/lib/crawl-job";
import { isLocalRequest } from "@/lib/local-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
  try {
    return Response.json(await currentTaggedCheckpoints(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Không đọc được các điểm quét đã lưu trên máy." }, { status: 500 });
  }
}
