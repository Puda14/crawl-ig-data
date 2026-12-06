"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TaggedLocation, TaggedLocationJob } from "@/lib/tagged-location";

const endpoint = "/api/tagged-position";

export function TaggedPosition({ location }: { location: TaggedLocation }) {
  const [job, setJob] = useState<TaggedLocationJob | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function update(id?: string) {
      try {
        const response = await fetch(id ? `${endpoint}?id=${id}` : endpoint, id
          ? { cache: "no-store", signal: controller.signal }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(location),
              signal: controller.signal,
            });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Không đọc được trạng thái tìm Reel.");
        if (controller.signal.aborted) return;
        const snapshot: TaggedLocationJob = body;
        setJob(snapshot);
        if (snapshot.status === "searching" || snapshot.status === "found" || snapshot.status === "closing") {
          timer = setTimeout(() => void update(snapshot.id), snapshot.status === "found" ? 3_000 : 1_000);
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Không mở được vị trí Tagged.");
        }
      }
    }

    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [location, attempt]);

  async function close() {
    if (!job) return;
    setClosing(true);
    try {
      const response = await fetch(`${endpoint}?id=${job.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không đóng được cửa sổ Chrome.");
      setJob(body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đóng được cửa sổ Chrome.");
    } finally {
      setClosing(false);
    }
  }

  const failed = Boolean(error || job?.status === "error");
  return (
    <div className="mt-3">
      <p className="text-sm font-medium">@{location.account} · Vị trí lúc quét #{location.position.toLocaleString("vi-VN")}</p>
      <p role="status" className={`mt-2 text-sm ${failed ? "text-red-700" : "text-muted-foreground"}`}>
        {error || job?.message || "Đang kết nối tới Chrome."}
      </p>
      {failed || job?.status === "closed"
        ? <Button variant="outline" className="mt-4" onClick={() => {
            setError("");
            setJob(null);
            setAttempt(attempt + 1);
          }}>Thử lại</Button>
        : <Button variant="outline" className="mt-4" disabled={!job || closing || job.status === "closing"} onClick={() => void close()}>
            Đóng cửa sổ Chrome
          </Button>}
    </div>
  );
}
