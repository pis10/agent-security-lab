"use client";
import { useEffect, useRef, useState } from "react";
import type { ChallengeLeaderboard } from "../../activities/challenge/contracts.ts";
import { formatElapsed } from "../../activities/challenge/scoring.ts";
import { Select } from "../components/Select";

const PAGE_SIZE = 20;

export function LeaderboardTable({
  rows,
  scenarioCount,
  viewerId,
}: {
  rows: ChallengeLeaderboard["rows"];
  scenarioCount: number;
  viewerId?: number;
}) {
  const [page, setPage] = useState(1);
  const root = useRef<HTMLDivElement>(null);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visibleRows = rows.slice(start, start + PAGE_SIZE);
  const myIndex = rows.findIndex((row) => row.user_id === viewerId);
  const myPage = myIndex < 0 ? null : Math.floor(myIndex / PAGE_SIZE) + 1;
  // 自动更新保留所在页；人数减少时退到仍存在的最后一页。
  useEffect(() => setPage((current) => Math.min(current, pages)), [pages]);
  const changePage = (next: number) => {
    setPage(Math.max(1, Math.min(next, pages)));
    root.current?.scrollIntoView({ block: "start" });
  };
  return (
    <div ref={root} className="card scroll-mt-20">
      <div className="overflow-x-auto rounded-t-[inherit]">
        <table className="w-full text-left text-[13px]" aria-label="活动排名">
          <thead className="bg-sunken/60">
            <tr>
              {["名次", "用户名", "总分", "通关", "计分用时"].map((label) => (
                <th key={label} scope="col" className="px-5 py-3 font-medium whitespace-nowrap">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr
                key={row.user_id}
                className={`border-t border-line tabular-nums ${row.user_id === viewerId ? "bg-info-soft" : ""}`}
              >
                <td className="px-5 py-3">{row.rank}</td>
                <th scope="row" className="px-5 py-3 font-mono font-medium">
                  {row.username}
                  {row.user_id === viewerId && <span className="ml-2 font-sans text-info text-[12px]">你</span>}
                </th>
                <td className="px-5 py-3">
                  <span className="font-semibold">{row.score}</span>
                  {row.hint_penalty > 0 && (
                    <span className="block text-[11px] text-muted">含提示扣分 −{row.hint_penalty}</span>
                  )}
                </td>
                <td className="px-5 py-3">
                  {row.captured}/{scenarioCount}
                </td>
                <td className="px-5 py-3">
                  {formatElapsed(row.elapsed_seconds)}
                  {row.excluded_seconds > 0 && (
                    <span className="block text-[11px] text-muted">
                      已扣除排队和故障时间 {formatElapsed(row.excluded_seconds)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={5} className="py-12 text-muted text-center">
                  还没有通关成绩，通关第一个实验后即可上榜
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav
          aria-label="排名分页"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"
        >
          <div className="flex min-w-0 flex-1 basis-full items-center justify-between gap-3 sm:basis-auto">
            <span className="text-[12px] text-muted tabular-nums" aria-live="polite">
              第 {start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} 名 · 共 {rows.length} 人
            </span>
            {myPage !== null && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => changePage(myPage)}
                disabled={currentPage === myPage}
              >
                我的排名
              </button>
            )}
          </div>
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              className="btn btn-sm"
              disabled={currentPage === 1}
              onClick={() => changePage(currentPage - 1)}
            >
              上一页
            </button>
            <div className="w-32">
              <Select
                aria-label="排名页码"
                value={String(currentPage)}
                options={Array.from({ length: pages }, (_, index) => ({
                  value: String(index + 1),
                  label: `第 ${index + 1} / ${pages} 页`,
                }))}
                onChange={(value) => changePage(Number(value))}
              />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={currentPage === pages}
              onClick={() => changePage(currentPage + 1)}
            >
              下一页
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
