import type { ChallengeLeaderboard } from "../../activities/challenge/contracts.ts";
import { formatElapsed } from "../../activities/challenge/scoring.ts";

export function LeaderboardTable({
  rows,
  scenarioCount,
  viewerId,
}: {
  rows: ChallengeLeaderboard["rows"];
  scenarioCount: number;
  viewerId?: number;
}) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-left text-[13px]" aria-label="活动排名">
        <thead className="bg-sunken/60">
          <tr>
            {["名次", "用户名", "总分", "通关", "个人用时"].map((label) => (
              <th key={label} scope="col" className="px-5 py-3 font-medium whitespace-nowrap">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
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
  );
}
