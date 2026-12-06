import { currentLogin, startLogin, stopLogin } from "@/lib/crawl-job";
import { isLocalRequest } from "@/lib/local-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function forbidden() {
  return Response.json({ error: "Nguồn yêu cầu không hợp lệ." }, { status: 403 });
}

export function GET(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  return Response.json(currentLogin(), { headers: { "Cache-Control": "no-store" } });
}

export function POST(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  const login = startLogin();
  return login
    ? Response.json(login, { status: 202 })
    : Response.json({ error: "Chrome đang bận. Nếu đang xem vị trí trong Tagged, hãy đóng cửa sổ đó trước khi đăng nhập." }, { status: 409 });
}

export function DELETE(request: Request) {
  if (!isLocalRequest(request)) return forbidden();
  return Response.json(stopLogin());
}
