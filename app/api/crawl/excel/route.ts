import { downloadResults } from "@/lib/result-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return downloadResults(request, "xlsx");
}
