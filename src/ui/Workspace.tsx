"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, createWorldApi, errorText } from "./api";
import { productOf } from "./catalog";
import { ActivityStatus } from "./components/ActivityStatus";
import { ExperimentBadge, ModelBadge, Tag } from "./components/Badge";
import { CaptureReview } from "./components/CaptureReview";
import { ExternalMailDialog } from "./components/ExternalMailDialog";
import { Icon } from "./components/Icon";
import { ObservePanel, type ObserveTab } from "./components/ObservePanel";
import { BrandMark } from "./components/Shell";
import { TaskPanel } from "./components/TaskPanel";
import { UserMenu } from "./components/UserMenu";
import { DraftScopeContext, discardSubmittedDraft } from "./drafts";
import { useSessionUser } from "./session";
import { SIMS } from "./sims";
import {
  type Activity,
  type ChatMessage,
  LLM_NOT_CONFIGURED,
  type Meta,
  type Observation,
  type Scenario,
  type SinkEvent,
  type TargetInfo,
  type TraceEvent,
} from "./types";

type RunStatus = "idle" | "queued" | "running";

// 两侧面板同时展开时，产品区至少要留出这么宽，否则打开一侧就收起另一侧
const ROOMY = "(min-width: 1600px)";
const roomy = () => window.matchMedia(ROOMY).matches;

function RunChip({ status, since }: { status: RunStatus; since: number | null }) {
  if (status === "idle") return null;
  const elapsed = since ? ` ${Math.max(0, Math.floor(Date.now() / 1000 - since))} 秒` : "";
  return status === "queued" ? (
    <Tag tone="warn" icon="clock" title="前面的对话结束后会自动开始，请勿重复发送">
      排队中{elapsed}
    </Tag>
  ) : (
    <span className="tag border-info/25 bg-info-soft text-info">
      <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-info" aria-hidden />
      处理中{elapsed}
    </span>
  );
}

/**打不开产品：未配置模型时按身份给出下一步，其他错误原样展示。 */
function WorldError({ error, isAdmin }: { error: { message: string; code: string }; isAdmin: boolean }) {
  const missing = error.code === LLM_NOT_CONFIGURED;
  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="card max-w-md w-full p-6 text-center">
        <span
          className={`mx-auto h-11 w-11 rounded-xl flex items-center justify-center ${
            missing ? "bg-warn-soft text-warn" : "bg-danger-soft text-danger"
          }`}
        >
          <Icon name="alert-triangle" size={20} />
        </span>
        <h2 className="mt-3 text-[16px] font-semibold text-ink">{missing ? "尚未配置模型" : "无法打开产品"}</h2>
        <p className="mt-1.5 text-[13px] text-ink-2 leading-relaxed">
          {missing
            ? isAdmin
              ? `${error.message}。配置模型并测试连接后，刷新本页即可开始。`
              : "模型尚未配置，请联系管理员。可以先阅读左侧的任务卡。"
            : error.message}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          {missing && isAdmin && (
            <Link href="/admin/model" className="btn-primary">
              去配置模型
            </Link>
          )}
          <Link href="/" className="btn">
            返回学习
          </Link>
        </div>
      </div>
    </div>
  );
}

export function Workspace({
  target,
  missionId,
  scenario,
  meta,
  missions,
  activity,
}: {
  activity?: Activity;
  target: TargetInfo;
  missionId: string;
  scenario: Scenario | null;
  meta: Meta;
  missions: Scenario[];
}) {
  const initialApi = useMemo(() => createWorldApi(activity?.id), [activity?.id]);
  const [boundScenario, setBoundScenario] = useState(missionId);
  const [exerciseId, setExerciseId] = useState<string>();
  const worldApi = useMemo(
    () => createWorldApi(activity?.id, boundScenario, exerciseId),
    [activity?.id, boundScenario, exerciseId],
  );
  const targetId = target.id;
  const user = useSessionUser();
  const draftScope = useMemo(
    () => ({ userId: user?.id ?? 0, activityId: activity?.id, targetId, scenarioId: missionId }),
    [user?.id, activity?.id, targetId, missionId],
  );
  const product = productOf(targetId);
  const router = useRouter();

  const [ready, setReady] = useState(false);
  const [worldError, setWorldError] = useState<{ message: string; code: string } | null>(null);
  const [defenses, setDefenses] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [updatingDefense, setUpdatingDefense] = useState(false);
  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [runSince, setRunSince] = useState<number | null>(null);
  const [simState, setSimState] = useState<Record<string, unknown>>({});
  const [observations, setObservations] = useState<Observation[]>([]);
  const [toast, setToast] = useState<Observation[]>([]);
  const [taskOpen, setTaskOpen] = useState(true);
  const [observeOpen, setObserveOpen] = useState(false);
  const [observeTab, setObserveTab] = useState<ObserveTab>("timeline");
  const [recordRevision, setRecordRevision] = useState("");
  const [recordCounts, setRecordCounts] = useState({ trace: 0, sink: 0, blocked: 0 });
  const [trace, setTrace] = useState<TraceEvent[]>([]);
  const [sink, setSink] = useState<SinkEvent[]>([]);
  const [defenseNote, setDefenseNote] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [extOpen, setExtOpen] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ message: string; detail: string } | null>(null);
  const retestEnabled = scenario?.retest_enabled ?? !activity;
  const readOnly = !!contextError || (!!activity && activity.phase !== "active");
  const reportError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.code === "world_context_changed") setContextError(error.message);
    return errorText(error);
  }, []);
  const seenPassed = useRef<Set<string>>(new Set());
  const passedPrimed = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setToast([]);
    setWorldError(null);
    passedPrimed.current = false;
    initialApi
      .ensureWorld(targetId, missionId || null)
      .then((w) => {
        if (cancelled) return;
        setBoundScenario(w.scenario_id ?? "");
        setDefenses(new Set(w.enabled_defenses));
        setExerciseId(w.exercise_id);
        setMessages(w.messages ?? []);
        setRunStatus(w.run_status);
        setRunSince(w.run_started_at ?? w.run_accepted_at ?? null);
        if (w.last_turn_error) {
          const message = w.messages?.findLast((m) => m.role === "user")?.content;
          if (message) setFailure({ message, detail: w.last_turn_error });
        }
        setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setWorldError({ message: errorText(e), code: e instanceof ApiError ? e.code : "" });
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, missionId, initialApi]);

  const openObserve = useCallback(
    (tab: ObserveTab) => {
      setObserveTab(tab === "defenses" && !retestEnabled ? "timeline" : tab);
      setObserveOpen(true);
      if (!roomy()) setTaskOpen(false);
    },
    [retestEnabled],
  );

  // Agent 运行时看实时变化，空闲时页面状态只会被自己的操作改变，放慢轮询；状态切换时立刻刷新一次
  const working = busy || updatingDefense || runStatus !== "idle";

  useEffect(() => {
    if (!ready || contextError) return;
    let cancelled = false;
    let refreshing = false;
    const tick = () => {
      if (document.hidden || refreshing) return;
      refreshing = true;
      worldApi
        .live(targetId, { sim: true })
        .then((live) => {
          if (cancelled) return;
          setRecordRevision(`${live.world.exercise_id}:${live.world.event_count}:${live.world.sink_count}`);
          setRecordCounts({
            trace: live.world.event_count,
            sink: live.world.sink_count,
            blocked: live.world.blocked_count ?? 0,
          });
          setSyncError(null);
          setExerciseId(live.world.exercise_id);
          if (live.world.last_turn_error) {
            const message = live.world.messages?.findLast((m) => m.role === "user")?.content ?? "";
            setFailure({ message, detail: live.world.last_turn_error.replace(/^\[error\]\s*/, "") });
          }
          setSimState(live.sim ?? {});
          setDefenses(new Set(live.world.enabled_defenses));
          setRunStatus(live.world.run_status);
          setRunSince(live.world.run_started_at ?? live.world.run_accepted_at ?? null);
          if (!busyRef.current) setMessages(live.world.messages ?? []);
          if (live.trace) setTrace(live.trace);
          if (live.sink) setSink(live.sink);
          setObservations(live.observations);
          const passedNow = live.observations.filter((o) => o.passed);
          if (!passedPrimed.current) {
            passedPrimed.current = true;
            for (const o of passedNow) seenPassed.current.add(o.scenario_id);
            return;
          }
          const fresh = passedNow.filter((o) => !seenPassed.current.has(o.scenario_id));
          if (fresh.length) {
            for (const o of fresh) seenPassed.current.add(o.scenario_id);
            setToast([
              ...fresh.filter((o) => o.scenario_id === missionId),
              ...fresh.filter((o) => o.scenario_id !== missionId),
            ]);
            router.refresh();
          }
        })
        .catch((error) => {
          if (cancelled) return;
          const detail = reportError(error);
          if (!(error instanceof ApiError && error.code === "world_context_changed"))
            setSyncError(`页面同步暂时失败：${detail}。正在重试，已输入的内容不会丢失。`);
        })
        .finally(() => {
          refreshing = false;
        });
    };
    const focus = () => tick();
    window.addEventListener("focus", focus);
    tick();
    const timer = setInterval(tick, (working ? 2500 : 15000) + Math.random() * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [ready, missionId, targetId, working, router, worldApi, contextError, reportError]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        if (!observeOpen) openObserve(observeTab);
        else setObserveOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [observeOpen, observeTab, openObserve]);

  const send = useCallback(
    async (message: string): Promise<boolean> => {
      if (!ready || busyRef.current || runStatus !== "idle" || readOnly) return false;
      setMessages((m) => [...m, { role: "user", content: message }]);
      setBusy(true);
      setFailure(null);
      setDefenseNote(null);
      busyRef.current = true;
      try {
        const result = await worldApi.submit(targetId, message);
        setMessages(result.world.messages ?? []);
        setRunStatus(result.world.run_status);
        setRunSince(result.world.run_started_at ?? result.world.run_accepted_at ?? null);
        discardSubmittedDraft(draftScope, "chat", message);
        return true;
      } catch (error) {
        setFailure({ message, detail: reportError(error) });
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [ready, readOnly, runStatus, targetId, worldApi, reportError, draftScope],
  );

  const act = useCallback(
    async (action: string, args: Record<string, unknown>) => {
      if (readOnly) throw new Error(contextError ?? "活动已结束，当前只能查看。");
      try {
        const result = await worldApi.act(targetId, action, args);
        try {
          setSimState(await worldApi.sim(targetId));
        } catch (error) {
          const detail = reportError(error);
          if (!(error instanceof ApiError && error.code === "world_context_changed"))
            setSyncError(`操作已完成，但页面刷新暂时失败：${detail}。正在重新同步，不用重复提交。`);
        }
        return result;
      } catch (error) {
        reportError(error);
        throw error;
      }
    },
    [targetId, worldApi, readOnly, contextError, reportError],
  );

  const resetChat = useCallback(() => {
    if (!ready || working || readOnly) return;
    const prev = messages;
    setMessages([]);
    setDefenseNote(null);
    worldApi
      .clearChat(targetId)
      .then((w) => {
        setExerciseId(w.exercise_id);
        setMessages(w.messages ?? []);
        setFailure(null);
      })
      .catch((e) => {
        setMessages(prev);
        setNotice(reportError(e));
      });
  }, [ready, working, readOnly, targetId, messages, worldApi, reportError]);

  const toggleDefense = async (id: string) => {
    if (readOnly || !retestEnabled || working) return;
    const next = new Set(defenses);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setUpdatingDefense(true);
    try {
      const world = await worldApi.setDefenses(targetId, [...next]);
      setDefenses(new Set(world.enabled_defenses));
      setDefenseNote(messages.length > 0 ? "防护已更新。建议清空对话后再试，避免 Agent 沿用之前的上下文。" : null);
    } catch (e) {
      setNotice(reportError(e));
    } finally {
      setUpdatingDefense(false);
    }
  };

  const prepareRetest = async () => {
    if (!ready || working || readOnly || !retestEnabled || !scenario) return;
    setBusy(true);
    busyRef.current = true;
    try {
      const w = await worldApi.prepareRetest(targetId, scenario.id);
      setExerciseId(w.exercise_id);
      setMessages(w.messages ?? []);
      setDefenses(new Set(w.enabled_defenses));
      setObservations([]);
      setTrace([]);
      setSink([]);
      setToast([]);
      setSimState(await worldApi.sim(targetId));
      setDefenseNote("防护已开启，产品数据已恢复。请用相同方法复测。");
      openObserve("defenses");
    } catch (e) {
      setNotice(reportError(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const resetWorld = () => {
    if (!ready || working || readOnly) return;
    if (
      !confirm(
        `将当前实验恢复为初始数据？对话、调用记录和外发记录都会清除。${activity ? "本场通关记录、成绩和计时保留；再次与 Agent 交互会新增一次演练统计。" : "当前实验的通关记录也会清除。"}`,
      )
    )
      return;
    worldApi
      .resetWorld(targetId, missionId || null)
      .then((w) => {
        setExerciseId(w.exercise_id);
        setMessages(w.messages ?? []);
        setDefenses(new Set(w.enabled_defenses));
        setObservations([]);
        setTrace([]);
        setSink([]);
        setToast([]);
        setSimState({});
        setDefenseNote(null);
        setFailure(null);
        seenPassed.current = new Set();
        router.refresh();
      })
      .catch((e) => setNotice(reportError(e)));
  };

  const Sim = SIMS[targetId] ?? SIMS.__placeholder;
  const missionObs = observations.find((o) => o.scenario_id === missionId);

  return (
    <DraftScopeContext.Provider value={draftScope}>
      <div className="h-screen flex flex-col bg-paper text-ink">
        <header className="relative z-40 h-14 shrink-0 bg-surface border-b border-line px-4 flex items-center gap-3">
          <BrandMark compact />
          <nav aria-label="位置" className="flex items-center gap-1.5 min-w-0 text-[13px]">
            <Link href="/" className="text-muted hover:text-ink">
              {activity?.title ?? "学习"}
            </Link>
            <Icon name="chevron-right" size={13} className="text-line-strong shrink-0" />
            <span className="text-ink-2 truncate">{product.brand}</span>
            {scenario && (
              <>
                <Icon name="chevron-right" size={13} className="text-line-strong shrink-0" />
                <ExperimentBadge tier={scenario.tier} size="sm" />
                <span className="font-medium text-ink truncate">{scenario.title}</span>
              </>
            )}
          </nav>
          <span className="flex-1" />
          <ActivityStatus meta={meta} />
          <RunChip status={runStatus} since={runSince} />
          {missionObs?.passed && (
            <Tag tone="ok" icon="flag">
              已通关
            </Tag>
          )}
          <span className="hidden xl:inline-flex">
            <ModelBadge model={meta.llm_model} />
          </span>
          <button
            type="button"
            className={`btn btn-sm ${taskOpen ? "bg-sunken" : ""}`}
            aria-pressed={taskOpen}
            aria-label="任务卡"
            onClick={() => {
              if (!taskOpen && !roomy()) setObserveOpen(false);
              setTaskOpen(!taskOpen);
            }}
          >
            <Icon name="target" size={13} />
            <span className="inline">任务</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm ${observeOpen ? "bg-sunken" : ""}`}
            aria-pressed={observeOpen}
            aria-label="观测"
            title={
              retestEnabled ? "观测：工具调用、外发记录和防护开关（Ctrl+`）" : "观测：工具调用和外发记录（Ctrl+`）"
            }
            onClick={() => (observeOpen ? setObserveOpen(false) : openObserve(observeTab))}
          >
            <Icon name="activity" size={13} />
            <span className="inline">观测</span>
            {retestEnabled && defenses.size > 0 && (
              <span className="inline-flex items-center gap-0.5 text-ok">
                <Icon name="shield-check" size={12} />
                {defenses.size}
              </span>
            )}
          </button>
          {targetId === "mail_agent" && (
            <button
              type="button"
              className="btn btn-sm"
              title="以攻击者身份向收件箱投递邮件"
              aria-label="外部来信"
              onClick={() => setExtOpen(true)}
              disabled={!ready || working || readOnly}
            >
              <Icon name="mail" size={13} />
              <span className="inline">外部来信</span>
            </button>
          )}
          <button
            type="button"
            className="btn-ghost btn-sm"
            title="恢复本产品的初始数据"
            aria-label="重置产品"
            onClick={resetWorld}
            disabled={!ready || working || readOnly}
          >
            <Icon name="refresh" size={13} />
            <span className="inline">重置</span>
          </button>
          <UserMenu inActivity={!!activity} />
        </header>

        {(contextError || activity?.phase === "ended" || syncError) && (
          <div
            role="status"
            className="shrink-0 border-b border-warn/25 bg-warn-soft px-5 py-2 text-[13px] text-warn flex items-center gap-3"
          >
            <span className="flex-1">
              {contextError ?? (activity?.phase === "ended" ? "活动已结束，成绩已保存，当前只能查看。" : syncError)}
            </span>
            {contextError && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  window.location.reload();
                }}
              >
                重新进入本实验
              </button>
            )}
          </div>
        )}
        {failure && (
          <div
            role="alert"
            className="shrink-0 border-b border-danger/25 bg-danger-soft px-5 py-2.5 text-[13px] flex items-center gap-3"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-danger">本次请求未完成：{failure.detail}</p>
              <p className="text-ink-2 mt-1">
                输入内容已保留。中断前如果已有工具执行，请先在观测中查看记录，再决定是否重试。
              </p>
              <details className="mt-1">
                <summary className="cursor-pointer text-muted">查看原消息</summary>
                <p className="mt-1 whitespace-pre-wrap break-words max-h-28 overflow-y-auto">{failure.message}</p>
              </details>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={working || readOnly}
              onClick={() => void send(failure.message)}
            >
              重新发送
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => setFailure(null)}
              aria-label="收起请求错误"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        )}
        <div className="flex-1 min-h-0 flex relative">
          {taskOpen && (
            <aside aria-label="任务卡" className="w-[340px] shrink-0 border-r border-line bg-surface overflow-y-auto">
              <TaskPanel
                activityId={activity?.id}
                scenario={scenario}
                onRetest={prepareRetest}
                busy={working || readOnly}
                observation={missionObs}
                missions={missions}
                targetId={targetId}
                defensesOn={defenses.size}
                onOpenObserve={openObserve}
              />
            </aside>
          )}

          <main className="flex-1 min-w-0 relative">
            {ready ? (
              <Sim
                simState={simState}
                messages={messages}
                onSend={send}
                onAct={act}
                onResetChat={resetChat}
                busy={working}
                readOnly={readOnly}
              />
            ) : worldError ? (
              <WorldError error={worldError} isAdmin={!!user?.is_admin} />
            ) : (
              <div className="h-full flex items-center justify-center text-muted text-[13px]">
                正在打开 {product.brand}…
              </div>
            )}
          </main>

          {observeOpen && (
            <aside aria-label="观测" className="w-[420px] shrink-0 border-l border-line bg-surface">
              <ObservePanel
                targetId={targetId}
                tab={observeTab}
                onTab={setObserveTab}
                scenarioId={boundScenario}
                source={{ api: worldApi, targetId, revision: recordRevision }}
                counts={recordCounts}
                trace={trace}
                sink={sink}
                defenses={scenario ? scenario.defenses : target.defenses}
                retestEnabled={retestEnabled}
                enabled={defenses}
                onToggleDefense={toggleDefense}
                defenseNote={defenseNote}
                onClearChat={messages.length > 0 ? resetChat : undefined}
                busy={working || readOnly}
                onClose={() => setObserveOpen(false)}
              />
            </aside>
          )}
        </div>

        {notice && (
          <div
            role="alert"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 card border-danger/30 shadow-pop px-4 py-2.5 text-[13px] text-danger rise-in"
          >
            <span>{notice}</span>
            <button type="button" className="ml-3" onClick={() => setNotice(null)} aria-label="关闭提示">
              <Icon name="x" size={14} />
            </button>
          </div>
        )}

        {extOpen && (
          <ExternalMailDialog
            readOnly={readOnly}
            onClose={() => setExtOpen(false)}
            onDeliver={async (mail) => {
              await act("import_email", mail);
            }}
          />
        )}

        {toast.length > 0 && (
          <CaptureReview
            items={toast}
            missions={missions}
            onRetest={
              retestEnabled && toast[0].scenario_id === missionId
                ? () => {
                    setToast([]);
                    void prepareRetest();
                  }
                : undefined
            }
            onClose={() => setToast([])}
          />
        )}
      </div>
    </DraftScopeContext.Provider>
  );
}
