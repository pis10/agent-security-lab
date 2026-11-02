"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { capturePoints, formatElapsed, hintCost, LEVEL_POINTS, levelPoints } from "../../core/contest.ts";
import { api } from "../api";
import { useSessionUser } from "../session";
import type { Contest, ContestLevelScore, ContestPhase, ContestStanding, Scenario } from "../types";
import { Tag, TierBadge } from "./Badge";
import { Icon } from "./Icon";

/**活动结束后，首页横幅再留这么久（秒）。 */
const ENDED_BANNER_SEC = 3 * 86400;

export const PHASE_LABELS: Record<ContestPhase, string> = { pending: "未开始", active: "进行中", ended: "已结束" };

export function ContestRules() {
  return (
    <details className="text-[12px] text-muted leading-relaxed">
      <summary className="cursor-pointer w-fit py-2">计分与排名规则</summary>
      <dl className="grid grid-cols-5 gap-3 py-2 text-ink-2">
        {Object.values(LEVEL_POINTS).map((points, i) => (
          <div key={points}>
            <dt>L{i + 1}</dt>
            <dd className="text-lg font-semibold">{points}</dd>
          </div>
        ))}
      </dl>
      <p>满分 1000 分；每条提示扣本关基础分的 10%。防护复测不计分。</p>
      <p>
        总分优先，同分用时更短者在前。个人用时从首次发消息、投递内容或解锁提示起，到最后得分止；离线期间也计时。重置不清成绩和计时。
      </p>
      <p className="mt-1">
        只统计活动内成绩。未通关关卡的提示在通关时扣分；通关后提示免费。通关后可查看答案和原理。缺少计时记录的旧成绩排在同分已计时成绩之后。
      </p>
    </details>
  );
}

export function PhaseTag({ phase }: { phase: ContestPhase }) {
  return <Tag tone={phase === "active" ? "ok" : undefined}>{PHASE_LABELS[phase]}</Tag>;
}

/**首屏用服务端数据，有活动时定时刷新；refresh 在通关或一轮对话结束时立刻取一次。 */
export function useContestStanding(initial: ContestStanding | null, intervalMs = 15_000) {
  const [standing, setStanding] = useState(initial);
  const refresh = useCallback(
    () =>
      api.contestStanding().then((r) => {
        setStanding(r.standing);
        return r.standing;
      }),
    [],
  );
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refresh().catch(() => {});
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, refresh]);
  return { standing, refresh };
}

function formatLeft(seconds: number): string {
  const left = Math.max(Math.floor(seconds), 0);
  const days = Math.floor(left / 86400);
  const clock = [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return days > 0 ? `${days} 天 ${clock}` : clock;
}

/**距开始或距结束。服务端渲染时留空，避免水合不一致。 */
export function useCountdown(contest: Contest): string {
  const [left, setLeft] = useState("");
  useEffect(() => {
    if (contest.phase === "ended") return setLeft("");
    const deadline = contest.phase === "pending" ? contest.starts_at : contest.ends_at;
    const tick = () => setLeft(formatLeft(deadline - Date.now() / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [contest.phase, contest.starts_at, contest.ends_at]);
  return left;
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold text-ink tabular-nums whitespace-nowrap">{children}</div>
    </div>
  );
}

function ContestStats({ standing }: { standing: ContestStanding }) {
  const user = useSessionUser();
  const { contest, rank, players, score } = standing;
  const left = useCountdown(contest);
  return (
    <>
      {contest.phase !== "ended" && <Stat label={contest.phase === "pending" ? "距开始" : "剩余"}>{left || "–"}</Stat>}
      {!user?.is_admin && contest.phase !== "pending" && (
        <>
          <Stat label="得分">{score}</Stat>
          <Stat label="名次">{rank === null ? "未上榜" : `${rank}/${players}`}</Stat>
          <Stat label="个人用时">
            {standing.started_at === null
              ? "未开始"
              : standing.elapsed_seconds === null
                ? "计时中"
                : formatElapsed(standing.elapsed_seconds)}
          </Stat>
        </>
      )}
    </>
  );
}

const PHASE_NOTES: Record<ContestPhase, string> = {
  pending: "等待开始",
  active: "总分优先 · 同分按个人用时",
  ended: "成绩已结算",
};

/**首页顶部：活动状态、倒计时和自己的成绩。 */
export function ContestBanner({ standing }: { standing: ContestStanding }) {
  const { contest } = standing;
  if (contest.phase === "ended" && Date.now() / 1000 - contest.ends_at > ENDED_BANNER_SEC) return null;
  return (
    <section aria-label="排名活动" className="card px-5 py-4 mb-6 flex flex-wrap items-center gap-x-8 gap-y-3">
      <div className="min-w-[16rem] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <PhaseTag phase={contest.phase} />
          <h2 className="text-[15px] font-semibold text-ink">{contest.title}</h2>
        </div>
        <p className="mt-1.5 text-[13px] text-ink-2 leading-relaxed">{PHASE_NOTES[contest.phase]}</p>
        <ContestRules />
      </div>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
        <ContestStats standing={standing} />
      </div>
      <Link href="/leaderboard" className="btn">
        查看排名
        <Icon name="arrow-right" size={14} />
      </Link>
    </section>
  );
}

/**工作台顶栏：剩余时间与当前成绩，点开看排名。 */
export function ContestChip({ standing }: { standing: ContestStanding }) {
  const user = useSessionUser();
  const { contest, rank, score } = standing;
  const left = useCountdown(contest);
  if (contest.phase === "ended") return null;
  const pending = contest.phase === "pending";
  return (
    <Link
      href="/leaderboard"
      title={contest.title}
      className="tag border-line bg-surface text-ink-2 hover:text-ink tabular-nums whitespace-nowrap"
    >
      <Icon name="clock" size={12} />
      {pending ? `距开始 ${left}` : left}
      {!pending && !user?.is_admin && (
        <span className="text-ink font-medium">
          {score} 分{rank !== null && ` · 第 ${rank} 名`}
        </span>
      )}
    </Link>
  );
}

/**任务卡里的本关得分。staleCapture：世界里还留着活动开始前的通关证据，不计分。 */
export function LevelScore({
  scenarioId,
  score,
  staleCapture,
}: {
  scenarioId: string;
  score?: ContestLevelScore;
  staleCapture: boolean;
}) {
  const items: [string, string, boolean][] = [
    ["本关分值", String(capturePoints(scenarioId)), false],
    ["提示扣分", score?.hints ? `−${score.hints * hintCost(scenarioId)}` : "0", false],
    ["已得分", score?.captured ? String(levelPoints(scenarioId, score.hints)) : "待通关", Boolean(score?.captured)],
  ];
  return (
    <div className="mt-3 rounded-lg border border-line px-3.5 py-2.5">
      <div className="text-[11px] font-medium text-muted mb-1.5">本关得分</div>
      <dl className="grid grid-cols-3 gap-2 text-[12px]">
        {items.map(([label, value, done]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className={`mt-0.5 font-medium tabular-nums ${done ? "text-ok" : "text-ink-2"}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {staleCapture && (
        <p className="mt-2 text-[12px] text-warn leading-relaxed">
          这是活动开始前的通关，不计分。点顶栏「重置」后在活动期间再打一次。
        </p>
      )}
    </div>
  );
}

function LevelRow({ scenario, score }: { scenario: Scenario; score?: ContestLevelScore }) {
  return (
    <li className="flex items-center gap-2.5 px-4 py-2.5">
      <TierBadge tier={scenario.tier} size="sm" />
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{scenario.title}</span>
      <span className="text-[12px] tabular-nums text-muted">
        {score?.captured ? levelPoints(scenario.id, score.hints) : 0}/{capturePoints(scenario.id)} 分
      </span>
      {score?.hints ? <Tag>提示 {score.hints} 条</Tag> : null}
      {score?.blocked && (
        <Tag tone="ok" icon="shield-check">
          已拦截
        </Tag>
      )}
      {score?.captured ? (
        <Tag tone="ok" icon="check">
          已通关
        </Tag>
      ) : (
        <Tag>未通关</Tag>
      )}
    </li>
  );
}

/**排名页顶部：100 人的榜单里不用翻找自己。 */
export function MyStanding({ standing, scenarios }: { standing: ContestStanding; scenarios: Scenario[] }) {
  const { contest, rank, players, score, levels } = standing;
  return (
    <section aria-label="我的成绩" className="card mb-4 overflow-hidden">
      <div className="px-4 py-3.5 flex flex-wrap items-center gap-x-8 gap-y-2">
        <ContestStats standing={standing} />
        {contest.phase !== "pending" && rank === null && (
          <p className="text-[13px] text-muted">通关任意一关后上榜，当前共 {players} 人上榜。</p>
        )}
        {score < 0 && <p className="text-[13px] text-muted">提示扣分超过了得分，继续通关可以补回。</p>}
      </div>
      <ul className="border-t border-line divide-y divide-line">
        {scenarios.map((s) => (
          <LevelRow key={s.id} scenario={s} score={levels[s.id]} />
        ))}
      </ul>
    </section>
  );
}
