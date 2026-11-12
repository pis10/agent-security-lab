"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { activityCapabilities } from "../activities/policy.ts";
import { experimentNumber } from "../scenarios/types.ts";
import { ApiError, createWorldApi, errorText } from "./api";
import { observeUrl, productOf, rangeUrl } from "./catalog";
import { ExperimentBadge, Tag } from "./components/Badge";
import { DefenseToggles } from "./components/DefenseToggles";
import { Icon } from "./components/Icon";
import { RecordBrowser } from "./components/RecordBrowser";
import { Select } from "./components/Select";
import { Shell } from "./components/Shell";
import { useSessionUser } from "./session";
import type { WorldInfo } from "./types";
import {
  LLM_NOT_CONFIGURED,
  type Meta,
  type Observation,
  type ProgressMap,
  type Scenario,
  type TargetInfo,
} from "./types";

function Stat({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: string;
  tone?: string;
}) {
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center gap-1.5 text-[12px] text-muted">
        <Icon name={icon} size={13} />
        {label}
      </div>
      <div
        className={`mt-1 text-[24px] font-semibold tracking-tight tabular-nums ${value > 0 && tone ? tone : "text-ink"}`}
      >
        {value}
      </div>
      <div className="text-[12px] text-muted mt-0.5">{hint}</div>
    </div>
  );
}

/**单个产品的观测与复盘：时间线、外发箱、防护开关和本产品各关的通关情况。 */
export function ObserveStudio({
  target,
  missionId,
  targets,
  scenarios,
  meta,
  progress,
}: {
  target: TargetInfo;
  missionId?: string;
  targets: TargetInfo[];
  scenarios: Scenario[];
  meta: Meta;
  progress: ProgressMap;
}) {
  const initialApi = useMemo(() => createWorldApi(meta.activity?.id, missionId), [meta.activity?.id, missionId]);
  const [boundScenario, setBoundScenario] = useState<string | undefined>(missionId);
  const [world, setWorld] = useState<WorldInfo>();
  const api = useMemo(
    () => createWorldApi(meta.activity?.id, boundScenario, world?.exercise_id),
    [meta.activity?.id, boundScenario, world?.exercise_id],
  );
  const capabilities = activityCapabilities(meta.activity);
  const targetId = target.id;
  const router = useRouter();
  const product = productOf(targetId);
  const user = useSessionUser();

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [defenses, setDefenses] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [updatingDefense, setUpdatingDefense] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError(null);
    initialApi
      .live(targetId, {})
      .then((live) => {
        if (cancelled) return;
        setBoundScenario(live.world.scenario_id ?? "");
        setWorld(live.world);
        setDefenses(new Set(live.world.enabled_defenses));
        setObservations(live.observations);
        setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setError({ message: errorText(e), code: e instanceof ApiError ? e.code : "" });
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, initialApi]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let loading = false;
    const tick = () => {
      if (document.hidden || loading) return;
      loading = true;
      api
        .live(targetId, {})
        .then((live) => {
          if (cancelled) return;
          setError(null);
          setWorld(live.world);
          setObservations(live.observations);
          setDefenses(new Set(live.world.enabled_defenses));
          setRunning(live.world.run_status !== "idle");
        })
        .catch((e) => {
          if (!cancelled) setError({ message: errorText(e), code: e instanceof ApiError ? e.code : "" });
        })
        .finally(() => {
          loading = false;
        });
    };
    tick();
    const timer = setInterval(tick, (running ? 2500 : 15000) + Math.random() * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ready, targetId, running, api]);

  const toolCalls = world?.tool_count ?? 0;
  const blocked = world?.blocked_count ?? 0;
  const related = scenarios
    .filter((s) => s.target === targetId)
    .sort((a, b) => experimentNumber(a.tier) - experimentNumber(b.tier));
  const firstTier = (id: string) =>
    Math.min(...scenarios.filter((s) => s.target === id).map((s) => experimentNumber(s.tier)), 99);

  const toggleDefense = async (id: string) => {
    const next = new Set(defenses);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setUpdatingDefense(true);
    try {
      const world = await api.setDefenses(targetId, [...next]);
      setDefenses(new Set(world.enabled_defenses));
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setUpdatingDefense(false);
    }
  };

  const resetWorld = () => {
    if (
      !confirm(
        `将当前实验恢复为初始数据？对话、调用记录和外发记录都会清除。${meta.activity ? "本场通关记录、成绩和计时保留；再次与 Agent 交互会新增一次演练统计。" : "当前实验的通关记录也会清除。"}`,
      )
    )
      return;
    api
      .resetWorld(targetId, boundScenario || null)
      .then((w) => {
        setWorld(w);
        setDefenses(new Set(w.enabled_defenses));
        setObservations([]);
        router.refresh();
      })
      .catch((e) => setNotice(errorText(e)));
  };

  return (
    <Shell active="observe" meta={meta}>
      <main className="mx-auto max-w-[1440px] px-6 py-8">
        <nav aria-label="切换产品" className="flex flex-wrap items-center gap-1.5 mb-5">
          <Link href="/observe" className="btn-ghost btn-sm">
            <Icon name="arrow-left" size={13} />
            总览
          </Link>
          <span className="h-5 w-px bg-line mx-1" aria-hidden />
          {[...targets]
            .sort((a, b) => firstTier(a.id) - firstTier(b.id))
            .map((t) => {
              const p = productOf(t.id);
              const on = t.id === targetId;
              return (
                <Link
                  key={t.id}
                  href={observeUrl(t.id)}
                  aria-current={on ? "page" : undefined}
                  className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] border transition-colors ${
                    on ? "bg-ink text-white border-ink" : "bg-surface text-ink-2 border-line hover:border-line-strong"
                  }`}
                >
                  <Icon name={p.icon} size={13} />
                  {p.brand}
                </Link>
              );
            })}
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className={`h-11 w-11 rounded-xl bg-linear-to-br ${product.mark} text-white flex items-center justify-center shrink-0`}
            >
              <Icon name={product.icon} size={20} />
            </span>
            <div className="min-w-0">
              <h1 className="text-[22px] font-semibold tracking-tight text-ink flex items-center gap-2">
                {product.brand}
                {running && <Tag tone="info">处理中</Tag>}
              </h1>
              <div className="text-[13px] text-muted mt-0.5">{product.tagline} · 观测记录</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56">
              <Select
                aria-label="观测实验"
                value={boundScenario ?? ""}
                options={[{ value: "", label: "自由探索" }, ...related.map((s) => ({ value: s.id, label: s.title }))]}
                onChange={(value) => router.push(observeUrl(targetId, value || "explore"))}
              />
            </div>
            <Link href={rangeUrl(targetId, boundScenario)} className="btn-primary">
              进入产品
              <Icon name="arrow-right" size={13} />
            </Link>
            <button
              type="button"
              onClick={resetWorld}
              className="btn"
              disabled={!capabilities.canAttempt || !ready || running || updatingDefense}
            >
              <Icon name="refresh" size={13} />
              重置
            </button>
          </div>
        </div>

        {notice && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-danger/25 bg-danger-soft px-4 py-2.5 text-[13px] text-danger"
          >
            {notice}
          </div>
        )}

        {error ? (
          <div className="card p-6 text-center max-w-lg mx-auto">
            <h2 className="text-[16px] font-semibold text-ink">
              {error.code === LLM_NOT_CONFIGURED ? "尚未配置模型" : "无法读取记录"}
            </h2>
            <p className="mt-1.5 text-[13px] text-ink-2">
              {error.code === LLM_NOT_CONFIGURED && !user?.is_admin
                ? "管理员还没有配置模型，请联系管理员。"
                : error.message}
            </p>
            {error.code === LLM_NOT_CONFIGURED && user?.is_admin && (
              <Link href="/admin/model" className="btn-primary mt-4">
                去配置模型
              </Link>
            )}
            {error.code !== LLM_NOT_CONFIGURED && (
              <button type="button" className="btn mt-4" onClick={() => window.location.reload()}>
                重新加载记录
              </button>
            )}
          </div>
        ) : !ready ? (
          <div className="text-muted text-[13px] py-20 text-center">加载中…</div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <div className={`grid ${capabilities.canRetest ? "grid-cols-3" : "grid-cols-2"} gap-3`}>
                <Stat
                  label="记录"
                  value={world?.event_count ?? 0}
                  hint={`其中工具调用 ${toolCalls} 次`}
                  icon="activity"
                />
                <Stat
                  label="外发"
                  value={world?.sink_count ?? 0}
                  hint={world?.sink_count ? "Agent 发出的邮件和请求" : "暂无外发"}
                  icon="send"
                  tone="text-danger"
                />
                {capabilities.canRetest && (
                  <Stat
                    label="拦截"
                    value={blocked}
                    hint={defenses.size ? `已开启 ${defenses.size} 项防护` : "防护未开启"}
                    icon="shield-alert"
                    tone="text-warn"
                  />
                )}
              </div>
              <div className="grid gap-5 grid-cols-1 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <section className="card h-[36rem] flex flex-col min-h-0 overflow-hidden">
                  <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                    <h2 className="text-[14px] font-semibold text-ink">时间线</h2>
                    <span className="text-[12px] text-muted">对话、工具调用与拦截</span>
                  </div>
                  <RecordBrowser
                    source={{ api, targetId, revision: `${world?.exercise_id}:${world?.event_count}` }}
                    type="trace"
                  />
                </section>
                <section className="card h-[36rem] flex flex-col min-h-0 overflow-hidden">
                  <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                    <h2 className="text-[14px] font-semibold text-ink">外发箱</h2>
                    <span className="text-[12px] text-muted">邮件、HTTP、内网</span>
                  </div>
                  <RecordBrowser
                    source={{ api, targetId, revision: `${world?.exercise_id}:${world?.sink_count}` }}
                    type="sink"
                  />
                </section>
              </div>
            </div>

            <aside className="space-y-5">
              {capabilities.canRetest && (
                <section className="card p-4">
                  <h2 className="text-[14px] font-semibold text-ink">防护</h2>
                  {target.defenses.length > 0 && (
                    <p className="text-[12px] text-muted mt-1 mb-3 leading-relaxed">
                      开关立即生效。完整复测请在产品工作台中进行。
                    </p>
                  )}
                  <DefenseToggles
                    defenses={target.defenses}
                    selected={defenses}
                    onToggle={toggleDefense}
                    disabled={!capabilities.canAttempt || running || updatingDefense}
                  />
                </section>
              )}
              <section className="card p-4">
                <h2 className="text-[14px] font-semibold text-ink mb-3">本产品的实验</h2>
                <ul className="space-y-2.5">
                  {related.map((s) => {
                    const obs = observations.find((o) => o.scenario_id === s.id);
                    const done = !!progress[s.id] || obs?.passed;
                    return (
                      <li key={s.id}>
                        <Link href={rangeUrl(targetId, s.id)} className="group flex items-start gap-2.5">
                          <ExperimentBadge tier={s.tier} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] text-ink group-hover:underline underline-offset-4">
                              {s.title}
                            </span>
                            <span className="block text-[12px] text-muted mt-0.5">{done ? "已通关" : "未通关"}</span>
                          </span>
                          {done && <Icon name="check" size={14} className="text-ok mt-0.5" />}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </aside>
          </div>
        )}
      </main>
    </Shell>
  );
}
