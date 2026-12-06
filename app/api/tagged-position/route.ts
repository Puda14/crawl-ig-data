import { currentTaggedLocation, startTaggedLocation, stopTaggedLocation } from "@/lib/crawl-job";
import { parseTaggedLocation } from "@/lib/tagged-location";
import { isLocalRequest } from "@/lib/local-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function forbidden() {
  return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
}

function operationResponse(job: ReturnType<typeof currentTaggedLocation>) {
  return job
    ? Response.json(job, { headers: { "Cache-Control": "no-store" } })
    : Response.json({ error: "Phiên tìm vị trí đã kết thúc hoặc được thay bằng Reel khác." }, { status: 404 });
}

export function GET(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  return operationResponse(currentTaggedLocation(new URL(request.url).searchParams.get("id") ?? ""));
}

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  const body = await request.json().catch(() => null);
  const location = parseTaggedLocation(body?.account, body?.reel, body?.position);
  if (!location) return Response.json({ error: "Liên kết vị trí Tagged không hợp lệ." }, { status: 400 });
  const job = startTaggedLocation(location);
  return job
    ? Response.json(job, { status: 202 })
    : Response.json({ error: "Chrome đang đăng nhập hoặc thu thập. Hãy mở lại vị trí sau khi phiên đó kết thúc." }, { status: 409 });
}

export function DELETE(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  return operationResponse(stopTaggedLocation(new URL(request.url).searchParams.get("id") ?? ""));
}
