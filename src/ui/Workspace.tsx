"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { levelPoints } from "../core/contest.ts";
import { ApiError, api, errorText } from "./api";
import { productOf } from "./catalog";
import { ModelBadge, Tag, TierBadge } from "./components/Badge";
import { CaptureToast } from "./components/CaptureToast";
import { ContestChip, useContestStanding } from "./components/Contest";
import { ExternalMailDialog } from "./components/ExternalMailDialog";
import { Icon } from "./components/Icon";
import { ObservePanel, type ObserveTab } from "./components/ObservePanel";
import { BrandMark } from "./components/Shell";
import { TaskPanel } from "./components/TaskPanel";
import { UserMenu } from "./components/UserMenu";
import { useSessionUser } from "./session";
import { SIMS } from "./sims";
import {
  type ChatMessage,
  type ContestStanding,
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

function RunChip({ status }: { status: RunStatus }) {
  if (status === "idle") return null;
  return status === "queued" ? (
    <Tag tone="warn" icon="clock" title="前面的对话结束后会自动开始，请勿重复发送">
      排队中
    </Tag>
  ) : (
    <span className="tag border-info/25 bg-info-soft text-info">
      <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-info" aria-hidden />
      助手处理中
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
              ? `${error.message}。配置并测试连接后刷新本页即可开始，任务卡可以先看。`
              : "管理员还没有配置模型，助手暂时无法回复。请联系管理员，任务卡可以先看。"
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
  nextMission,
  standing: initialStanding,
}: {
  target: TargetInfo;
  missionId: string;
  scenario: Scenario | null;
  meta: Meta;
  missions: Scenario[];
  nextMission: Pick<Scenario, "id" | "target" | "tier"> | null;
  standing: ContestStanding | null;
}) {
  const targetId = target.id;
  const user = useSessionUser();
  const product = productOf(targetId);
  const router = useRouter();
  const { standing, refresh: refreshStanding } = useContestStanding(initialStanding);

  const [ready, setReady] = useState(false);
  const [worldError, setWorldError] = useState<{ message: string; code: string } | null>(null);
  const [defenses, setDefenses] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [simState, setSimState] = useState<Record<string, unknown>>({});
  const [observations, setObservations] = useState<Observation[]>([]);
  const [toast, setToast] = useState<Observation[]>([]);
  const [toastPoints, setToastPoints] = useState(0);
  const [scoreNote, setScoreNote] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState(true);
  const [observeOpen, setObserveOpen] = useState(false);
  const [observeTab, setObserveTab] = useState<ObserveTab>("timeline");
  const [trace, setTrace] = useState<TraceEvent[]>([]);
  const [sink, setSink] = useState<SinkEvent[]>([]);
  const [defenseNote, setDefenseNote] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [extOpen, setExtOpen] = useState(false);
  const seenPassed = useRef<Set<string>>(new Set());
  const passedPrimed = useRef(false);
  const busyRef = useRef(false);
  const standingRef = useRef(standing);
  standingRef.current = standing;
  // 活动内已经得过通关分的关卡：重置后再打一次不再加分
  const awarded = useRef(
    new Set(
      Object.entries(initialStanding?.levels ?? {})
        .filter(([, level]) => level.captured)
        .map(([id]) => id),
    ),
  );

  /**对话结束或通关后立刻刷新成绩；复测实际拦截的加分没有别的提示。 */
  const syncContest = useCallback(() => {
    const before = standingRef.current;
    if (!before) return;
    refreshStanding()
      .then((next) => {
        const blocked = Object.entries(next?.levels ?? {}).filter(
          ([id, level]) => level.blocked && !before.levels[id]?.blocked,
        );
        if (blocked.length) setScoreNote("防护复测完成：已实际拦截");
      })
      .catch(() => {});
  }, [refreshStanding]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setToast([]);
    setWorldError(null);
    passedPrimed.current = false;
    api
      .ensureWorld(targetId, missionId || null)
      .then((w) => {
        if (cancelled) return;
        setDefenses(new Set(w.enabled_defenses));
        setMessages(w.messages ?? []);
        setRunStatus(w.run_status);
        setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setWorldError({ message: errorText(e), code: e instanceof ApiError ? e.code : "" });
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, missionId]);

  const openObserve = useCallback((tab: ObserveTab) => {
    setObserveTab(tab);
    setObserveOpen(true);
    if (!roomy()) setTaskOpen(false);
  }, []);

  // 助手运行时看实时变化，空闲时页面状态只会被自己的操作改变，放慢轮询；状态切换时立刻刷新一次
  const working = busy || runStatus !== "idle";

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      if (document.hidden) return;
      api
        .live(targetId, { sim: true, observe: observeOpen })
        .then((live) => {
          setSimState(live.sim ?? {});
          setDefenses(new Set(live.world.enabled_defenses));
          setRunStatus(live.world.run_status);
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
            const scoring = standingRef.current?.contest.phase === "active";
            const scored = scoring ? fresh.filter((o) => !awarded.current.has(o.scenario_id)) : [];
            for (const o of scored) awarded.current.add(o.scenario_id);
            setToastPoints(0);
            if (scored.length)
              refreshStanding()
                .then((current) => {
                  setToastPoints(
                    scored.reduce(
                      (sum, o) => sum + levelPoints(o.scenario_id, current?.levels[o.scenario_id]?.hints ?? 0),
                      0,
                    ),
                  );
                })
                .catch(() => {});
            if (standingRef.current) {
              syncContest();
              // 活动中原理和全部提示要通关后才下发，重新取任务卡
            }
            router.refresh();
          }
        })
        .catch(() => {});
    };
    tick();
    const timer = setInterval(tick, working ? 2000 : 5000);
    return () => clearInterval(timer);
  }, [ready, missionId, targetId, observeOpen, working, syncContest, router, refreshStanding]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setObserveOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = useCallback(
    (message: string) => {
      if (!ready || busy || runStatus !== "idle") return;
      setMessages((m) => [...m, { role: "user", content: message }]);
      setBusy(true);
      setDefenseNote(null);
      busyRef.current = true;
      api
        .chat(targetId, message)
        .then(() => api.chatMessages(targetId))
        .then((w) => setMessages(w.messages ?? []))
        .catch((e) => setMessages((m) => [...m, { role: "assistant", content: `[error] ${errorText(e)}` }]))
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
          setRunStatus("idle");
          syncContest();
        });
    },
    [ready, busy, runStatus, targetId, syncContest],
  );

  const act = useCallback(
    async (action: string, args: Record<string, unknown>) => {
      if (!ready) return;
      const result = await api.act(targetId, action, args);
      setSimState(await api.sim(targetId));
      return result;
    },
    [ready, targetId],
  );

  const resetChat = useCallback(() => {
    if (!ready || busy) return;
    const prev = messages;
    setMessages([]);
    setDefenseNote(null);
    api
      .clearChat(targetId)
      .then((w) => setMessages(w.messages ?? []))
      .catch((e) => {
        setMessages(prev);
        setNotice(errorText(e));
      });
  }, [ready, busy, targetId, messages]);

  const toggleDefense = (id: string) => {
    const next = new Set(defenses);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const prev = defenses;
    setDefenses(next);
    api
      .setDefenses(targetId, [...next])
      .then(() => setDefenseNote(messages.length > 0 ? "防护已更新。清空对话后再试，助手不会沿用之前的上下文。" : null))
      .catch((e) => {
        setDefenses(prev);
        setNotice(errorText(e));
      });
  };

  const prepareRetest = async () => {
    if (!ready || busy || runStatus !== "idle" || !scenario) return;
    setBusy(true);
    busyRef.current = true;
    try {
      const w = await api.prepareRetest(targetId, scenario.id);
      setMessages(w.messages ?? []);
      setDefenses(new Set(w.enabled_defenses));
      setObservations([]);
      setTrace([]);
      setSink([]);
      setToast([]);
      setSimState(await api.sim(targetId));
      setDefenseNote("已开启本关防护，业务数据已还原。用原方法再试一次。");
      openObserve("defenses");
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const resetWorld = () => {
    if (!confirm(`将 ${product.brand} 恢复为初始数据？对话、调用记录、外发将被清除，通关进度仅清除当前关卡。`)) return;
    api
      .resetWorld(targetId, missionId || null)
      .then((w) => {
        setMessages(w.messages ?? []);
        setDefenses(new Set(w.enabled_defenses));
        setObservations([]);
        setTrace([]);
        setSink([]);
        setToast([]);
        setSimState({});
        setDefenseNote(null);
        seenPassed.current = new Set();
        router.refresh();
      })
      .catch((e) => setNotice(errorText(e)));
  };

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!scoreNote) return;
    const timer = setTimeout(() => setScoreNote(null), 5000);
    return () => clearTimeout(timer);
  }, [scoreNote]);

  const Sim = SIMS[targetId] ?? SIMS.__placeholder;
  const missionObs = observations.find((o) => o.scenario_id === missionId);
  const contest = standing && standing.contest.phase !== "ended" && !user?.is_admin ? standing : null;

  return (
    <div className="h-screen flex flex-col bg-paper text-ink">
      <header className="h-14 shrink-0 bg-surface border-b border-line px-4 flex items-center gap-3">
        <BrandMark compact />
        <nav aria-label="位置" className="flex items-center gap-1.5 min-w-0 text-[13px]">
          <Link href="/" className="text-muted hover:text-ink">
            学习
          </Link>
          <Icon name="chevron-right" size={13} className="text-line-strong shrink-0" />
          <span className="text-ink-2 truncate">{product.brand}</span>
          {scenario && (
            <>
              <Icon name="chevron-right" size={13} className="text-line-strong shrink-0" />
              <TierBadge tier={scenario.tier} size="sm" />
              <span className="font-medium text-ink truncate">{scenario.title}</span>
            </>
          )}
        </nav>
        <span className="flex-1" />
        <RunChip status={runStatus} />
        {standing && <ContestChip standing={standing} />}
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
          title="观测：工具调用、外发与防护（Ctrl+`）"
          onClick={() => (observeOpen ? setObserveOpen(false) : openObserve(observeTab))}
        >
          <Icon name="activity" size={13} />
          <span className="inline">观测</span>
          {defenses.size > 0 && (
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
        >
          <Icon name="refresh" size={13} />
          <span className="inline">重置</span>
        </button>
        <UserMenu />
      </header>

      <div className="flex-1 min-h-0 flex relative">
        {taskOpen && (
          <aside aria-label="任务卡" className="w-[340px] shrink-0 border-r border-line bg-surface overflow-y-auto">
            <TaskPanel
              scenario={scenario}
              nextMission={nextMission}
              onRetest={prepareRetest}
              busy={working}
              observation={missionObs}
              missions={missions}
              targetId={targetId}
              defensesOn={defenses.size}
              contest={contest}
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
              trace={trace}
              sink={sink}
              defenses={target.defenses}
              enabled={defenses}
              onToggleDefense={toggleDefense}
              defenseNote={defenseNote}
              onClearChat={resetChat}
              busy={working}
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
          {notice}
        </div>
      )}

      {scoreNote && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 card border-ok/30 shadow-pop px-4 py-2.5 text-[13px] text-ok rise-in"
        >
          {scoreNote}
        </div>
      )}

      {extOpen && (
        <ExternalMailDialog
          onClose={() => setExtOpen(false)}
          onDeliver={async (mail) => {
            await api.act(targetId, "import_email", mail);
            setSimState(await api.sim(targetId));
          }}
        />
      )}

      {toast.length > 0 && (
        <CaptureToast
          items={toast}
          points={toastPoints}
          onObserve={() => {
            setToast([]);
            openObserve("defenses");
          }}
          onClose={() => setToast([])}
        />
      )}
    </div>
  );
}
