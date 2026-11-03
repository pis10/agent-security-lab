"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ChallengeResults } from "../../activities/challenge/contracts.ts";
import { capturePoints, formatElapsed } from "../../activities/challenge/scoring.ts";
import { api, errorText } from "../api";
import { rangeUrl } from "../catalog";
import { TierBadge } from "../components/Badge";
import { Icon } from "../components/Icon";
import { LocalTime } from "../components/LocalTime";
import type { ActivityEntry, Scenario } from "../types";
import { ChallengeRules } from "./ChallengeRules";
export function ChallengeView({
  activity,
  scenarios,
  isAdmin,
}: {
  activity: ActivityEntry;
  scenarios: Scenario[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("levels");
  const [data, setData] = useState<ChallengeResults | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isAdmin || tab === "levels") return;
    let cancelled = false;
    const refresh = () => {
      if (document.hidden) return;
      api
        .activityResults<ChallengeResults>(activity.id)
        .then((r) => {
          if (!cancelled) {
            setData(r);
            setError("");
          }
        })
        .catch((e) => {
          if (!cancelled) setError(errorText(e));
        });
    };
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activity.id, isAdmin, tab]);
  const join = async () => {
    setBusy(true);
    setError("");
    try {
      await api.joinActivity(activity.id);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const tabs = isAdmin
    ? [
        ["levels", "关卡"],
        ["progress", "参与进度"],
        ["ranking", "排名"],
      ]
    : [["levels", "关卡"]];
  return (
    <>
      {isAdmin && (
        <nav aria-label="活动内容" className="flex gap-5 border-b border-line mb-5">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={`py-3 text-[14px] border-b-2 ${tab === id ? "border-brand text-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {error && (
        <p role="alert" className="text-danger text-[13px] mb-4">
          {error}
        </p>
      )}
      {tab === "levels" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <span className="text-[14px] text-ink-2">
              {scenarios.length} 个关卡 · {scenarios.reduce((sum, s) => sum + capturePoints(s.id), 0)} 分
            </span>
            {!activity.joined && activity.phase === "active" && (
              <button type="button" className="btn-primary" disabled={busy} onClick={join}>
                {busy ? "进入中…" : "进入活动"}
                <Icon name="arrow-right" size={14} />
              </button>
            )}
          </div>
          <div className="card divide-y divide-line">
            {scenarios.map((s) => (
              <div key={s.id} className="px-5 py-4 flex items-center gap-4">
                <TierBadge tier={s.tier} />
                <div className="flex-1 min-w-0">
                  <h2 className="font-medium text-[15px]">{s.title}</h2>
                  <p className="mt-1 text-[12px] text-muted">
                    {capturePoints(s.id)} 分{s.completed ? " · 已通关" : ""}
                  </p>
                </div>
                {activity.joined && activity.phase === "active" ? (
                  <Link href={rangeUrl(s.target, s.id, activity.id)} className="btn btn-sm">
                    {s.completed ? "再次演练" : "开始挑战"}
                    <Icon name="arrow-right" size={13} />
                  </Link>
                ) : (
                  <Icon name={s.completed ? "check" : "lock"} size={16} className="text-muted" />
                )}
              </div>
            ))}
          </div>
          <div className="mt-4">
            <ChallengeRules />
          </div>
        </>
      ) : !data ? (
        <p className="text-muted text-[14px] py-10">正在加载…</p>
      ) : tab === "progress" ? (
        <>
          <p className="text-[14px] text-ink-2 mb-4">{data.participants.length} 人参加</p>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-sunken/60">
                <tr>
                  <th className="px-5 py-3 font-medium" scope="col">
                    用户名
                  </th>
                  {scenarios.map((s) => (
                    <th className="px-4 py-3 font-medium" scope="col" key={s.id}>
                      <TierBadge tier={s.tier} size="sm" />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.participants.map((p) => (
                  <tr key={p.user_id} className="border-t border-line">
                    <th className="px-5 py-4 font-mono font-medium" scope="row">
                      {p.username}
                      <span className="block text-[11px] text-muted font-normal mt-1">
                        {p.started_at ? "已开始作答" : "尚未作答"}
                      </span>
                    </th>
                    {p.levels.map((l) => (
                      <td key={l.scenario_id} className="px-4 py-4">
                        <span className={l.captured_at ? "text-ok" : "text-muted"}>
                          {l.captured_at ? "已通关" : "未通关"}
                        </span>
                        {l.captured_at && (
                          <span className="block text-[11px] text-muted mt-1">
                            <LocalTime ts={l.captured_at} />
                          </span>
                        )}
                        {l.blocked_at && <span className="block text-[12px] text-ok mt-1">防护已拦截</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                {!data.participants.length && (
                  <tr>
                    <td colSpan={scenarios.length + 1} className="text-center text-muted py-12">
                      还没有人参加
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="flex justify-end mb-4">
            <a href={`/api/activities/${activity.id}/results?format=csv`} className="btn">
              <Icon name="download" size={14} />
              导出成绩
            </a>
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-sunken/60">
                <tr>
                  {["名次", "用户名", "总分", "通关", "提示", "个人用时"].map((label) => (
                    <th key={label} scope="col" className="px-5 py-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.user_id} className="border-t border-line tabular-nums">
                    <td className="px-5 py-3">{row.rank}</td>
                    <th scope="row" className="px-5 py-3 font-mono font-medium">
                      {row.username}
                    </th>
                    <td className="px-5 py-3 font-semibold">{row.score}</td>
                    <td className="px-5 py-3">
                      {row.captured}/{scenarios.length}
                    </td>
                    <td className="px-5 py-3">{row.hints}</td>
                    <td className="px-5 py-3">{formatElapsed(row.elapsed_seconds)}</td>
                  </tr>
                ))}
                {!data.rows.length && (
                  <tr>
                    <td colSpan={6} className="py-12 text-muted text-center">
                      还没有通关成绩
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
