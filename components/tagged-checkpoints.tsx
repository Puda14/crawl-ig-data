"use client";

import { ArrowUpRight, Bookmark } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TIME_ZONE } from "@/lib/instagram-data";
import type { TaggedCheckpointSnapshot } from "@/lib/tagged-checkpoint";
import { taggedLocationPath } from "@/lib/tagged-location";

const number = new Intl.NumberFormat("vi-VN");
const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: TIME_ZONE });

export function TaggedCheckpoints({ busy, onContinue }: { busy: boolean; onContinue: (account: string, order: number) => void }) {
  const [snapshot, setSnapshot] = useState<TaggedCheckpointSnapshot>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch("/api/crawl/checkpoints", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(error instanceof Error ? error.message : "Không tải được điểm quét.");
      }
      timer = setTimeout(refresh, busy ? 2_000 : 5_000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [busy]);

  const saved = snapshot?.saved.toSorted((a, b) => a.account.localeCompare(b.account));

  return (
    <section className="panel min-w-0" aria-labelledby="checkpoints-title">
      <div className="p-5 sm:px-6">
        <h2 id="checkpoints-title" className="flex items-center gap-2.5 text-[17px] font-bold">
          <Bookmark size={18} className="text-primary" aria-hidden="true" /> Điểm quét đã lưu
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Giữ tab Tagged trong cửa sổ Chrome của công cụ để cuộn tiếp từ phần đã tải. Sau khi đóng tab hoặc khởi động lại ứng dụng, link Reel vẫn được lưu và Instagram sẽ tải lại lưới từ đầu.
        </p>
      </div>
      {error && <p className="px-5 pb-4 text-sm text-red-700" role="alert">{error}</p>}
      {snapshot?.writeFailed && <p className="px-5 pb-4 text-sm text-red-700" role="alert">Một số điểm quét mới chưa ghi được xuống máy.</p>}
      {saved?.length ? <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng điểm quét đã lưu">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Tài khoản</TableHead>
              <TableHead>Reel sâu nhất</TableHead>
              <TableHead>Vị trí Tagged</TableHead>
              <TableHead>Đã lưu</TableHead>
              <TableHead>Lưới trong Chrome</TableHead>
              <TableHead className="pr-5"><span className="sr-only">Thao tác</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {saved.map((point) => {
              const live = snapshot?.live.find(({ account }) => point.account === account);
              const next = Math.max(point.reelOrder, live?.reelOrder ?? 0) + 1;
              return <TableRow key={point.account}>
                <TableCell className="pl-5 font-semibold">@{point.account}</TableCell>
                <TableCell>
                  <a href={point.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                    #{number.format(point.reelOrder)} <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </TableCell>
                <TableCell>
                  <a href={taggedLocationPath({ account: point.account, reel: point.reel, position: point.taggedPosition })}
                    target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    aria-label={`Tìm Reel trong ô Tagged #${number.format(point.taggedPosition)}`}>
                    #{number.format(point.taggedPosition)} <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </TableCell>
                <TableCell>{date.format(new Date(point.savedAt))}</TableCell>
                <TableCell className={live ? "text-emerald-800" : "text-muted-foreground"}>
                  {live ? `Đã tải ${number.format(live.reelOrder)} Reel · ${number.format(live.taggedPosition)} ô` : "Cần tải lại"}
                </TableCell>
                <TableCell className="pr-5 text-right">
                  <Button variant="outline" disabled={busy} onClick={() => onContinue(point.account, next)}>
                    Chọn Reel #{number.format(next)}
                  </Button>
                </TableCell>
              </TableRow>;
            })}
          </TableBody>
        </Table>
      </div> : !error && <p className="border-t border-border p-5 text-sm text-muted-foreground">
        {snapshot ? "Chưa có điểm quét. Điểm đầu tiên sẽ xuất hiện khi tìm được Reel trong Tagged." : "Đang tải điểm quét…"}
      </p>}
    </section>
  );
}
