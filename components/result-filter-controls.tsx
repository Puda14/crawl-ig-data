"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { filterMetrics, type ResultFilterValues } from "@/lib/result-filters";

export function ResultFilterControls({
  values, onChange, onReset, invalid,
}: {
  values: ResultFilterValues;
  onChange: (field: keyof ResultFilterValues, value: string) => void;
  onReset: () => void;
  invalid: boolean;
}) {
  return (
    <details className="mx-4 mb-4 rounded-lg border border-border sm:mx-5">
      <summary className="cursor-pointer rounded-lg px-3 py-2.5 text-sm font-semibold">Bộ lọc kết quả</summary>
      <div className="grid gap-4 border-t border-border px-3 py-4 sm:grid-cols-2 lg:grid-cols-3">
        {filterMetrics.map(([metric, label]) => (
          <fieldset key={metric} className="grid min-w-0 grid-cols-2 gap-2">
            <legend className="mb-1.5 text-xs font-semibold">{label}</legend>
            <Input type="number" min={0} step={1} value={values[`${metric}Gt`] ?? ""}
              onChange={(event) => onChange(`${metric}Gt`, event.target.value)}
              aria-label={`${label} lớn hơn`} placeholder="Lớn hơn" />
            <Input type="number" min={0} step={1} value={values[`${metric}Lt`] ?? ""}
              onChange={(event) => onChange(`${metric}Lt`, event.target.value)}
              aria-label={`${label} nhỏ hơn`} placeholder="Nhỏ hơn" />
          </fieldset>
        ))}
        <fieldset className="grid min-w-0 grid-cols-2 gap-2">
          <legend className="mb-1.5 text-xs font-semibold">Ngày đăng (UTC+7)</legend>
          <label className="min-w-0 text-xs text-muted-foreground">
            Từ ngày
            <Input type="date" className="mt-1" value={values.dateFrom ?? ""}
              onChange={(event) => onChange("dateFrom", event.target.value)} />
          </label>
          <label className="min-w-0 text-xs text-muted-foreground">
            Đến ngày
            <Input type="date" className="mt-1" value={values.dateTo ?? ""}
              onChange={(event) => onChange("dateTo", event.target.value)} />
          </label>
        </fieldset>
        <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
          {invalid && <p role="alert" className="text-xs text-red-700">Nhập số nguyên không âm và kiểm tra khoảng ngày.</p>}
          <Button type="button" variant="ghost" className="ml-auto min-h-8 px-2"
            disabled={!Object.values(values).some(Boolean)} onClick={onReset}>Xóa bộ lọc</Button>
        </div>
      </div>
    </details>
  );
}
