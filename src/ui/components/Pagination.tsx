"use client";
import { useState } from "react";
import { Select } from "./Select";

export function usePagination<T>(items: readonly T[], size = 20, resetKey = "") {
  const [state, setState] = useState({ page: 1, key: resetKey });
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = state.key === resetKey ? Math.min(state.page, pages) : 1;
  const setPage = (next: number) => setState({ key: resetKey, page: Math.max(1, Math.min(next, pages)) });
  return { page, setPage, size, total: items.length, items: items.slice((page - 1) * size, page * size) };
}

export function Pagination({
  page,
  size = 20,
  total,
  setPage,
  label = "列表",
  disabled = false,
}: {
  page: number;
  size?: number;
  total: number;
  setPage: (page: number) => void;
  label?: string;
  disabled?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <nav
      aria-label={`${label}分页`}
      className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"
    >
      <span className="text-[12px] text-muted tabular-nums" aria-live="polite">
        {(page - 1) * size + 1}–{Math.min(page * size, total)} / {total}
      </span>
      <div className="flex items-center gap-2 ml-auto">
        <button
          type="button"
          className="btn btn-sm"
          disabled={disabled || page === 1}
          onClick={() => setPage(page - 1)}
        >
          上一页
        </button>
        <div className="w-28">
          <Select
            aria-label={`${label}页码`}
            value={String(page)}
            disabled={disabled}
            options={Array.from({ length: pages }, (_, i) => ({
              value: String(i + 1),
              label: `${i + 1} / ${pages} 页`,
            }))}
            onChange={(value) => setPage(Number(value))}
          />
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={disabled || page === pages}
          onClick={() => setPage(page + 1)}
        >
          下一页
        </button>
      </div>
    </nav>
  );
}
