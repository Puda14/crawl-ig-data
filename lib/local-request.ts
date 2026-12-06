export function isLocalRequest(request: Request) {
  const host = request.headers.get("host");
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return false;
  const origin = request.headers.get("origin");
  return !origin || origin === `http://${host.toLowerCase()}`;
}
