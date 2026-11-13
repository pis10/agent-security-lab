"use client";
import { useEffect, useRef, useState } from "react";
import type { ChallengeLeaderboard } from "../../activities/challenge/contracts.ts";
import { BeijingTime } from "../components/BeijingTime";
import { Select } from "../components/Select";

const PAGE_SIZE = 20;

export function LeaderboardTable({
  rows,
  scenarioCount,
  viewerId,
  remote,
}: {
  rows: ChallengeLeaderboard["rows"];
  scenarioCount: number;
  viewerId?: number;
  remote?: { page: number; total: number; myPage: number | null; onPage: (page: number | "mine") => void };
}) {
  const [page, setPage] = useState(1);
  const root = useRef<HTMLDivElement>(null);
  const total = remote?.total ?? rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(remote?.page ?? page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visibleRows = remote ? rows : rows.slice(start, start + PAGE_SIZE);
  const myIndex = rows.findIndex((row) => row.user_id === viewerId);
  const myPage = remote ? remote.myPage : myIndex < 0 ? null : Math.floor(myIndex / PAGE_SIZE) + 1;
  // 自动更新保留所在页；人数减少时退到仍存在的最后一页。
  useEffect(() => setPage((current) => Math.min(current, pages)), [pages]);
  const changePage = (next: number) => {
    if (remote) remote.onPage(next);
    else setPage(Math.max(1, Math.min(next, pages)));
    root.current?.scrollIntoView({ block: "start" });
  };
  return (
    <div ref={root} className="card scroll-mt-20">
      <div className="overflow-x-auto rounded-t-[inherit]">
        <table className="w-full text-left text-[13px]" aria-label="活动排名">
          <thead className="bg-sunken/60">
            <tr>
              {["名次", "用户名", "总分", "通关", "完成时间"].map((label) => (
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
                className={`border-t border-line tabular-nums ${row.user_id === viewerId ? "bg-sunken/45" : ""}`}
              >
                <td className="px-5 py-3">{row.rank}</td>
                <th scope="row" className="px-5 py-3 font-medium">
                  <span className="inline-flex items-center gap-2">
                    {row.username}
                    {row.user_id === viewerId && (
                      <span className="rounded border border-line bg-surface px-1.5 py-0.5 text-[11px] font-normal leading-none text-muted">
                        我
                      </span>
                    )}
                  </span>
                </th>
                <td className="px-5 py-3">
                  <span className="font-semibold">{row.score}</span>
                </td>
                <td className="px-5 py-3">
                  {row.captured}/{scenarioCount}
                </td>
                <td className="px-5 py-3">
                  <BeijingTime ts={row.last_score_at} />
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
              第 {start + 1}–{Math.min(start + PAGE_SIZE, total)} 名 · 共 {total} 人
            </span>
            {myPage !== null && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => (remote ? remote.onPage("mine") : changePage(myPage))}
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
