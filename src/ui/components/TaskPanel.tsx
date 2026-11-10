"use client";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { capturePoints } from "../../activities/challenge/scoring.ts";
import { productOf, rangeUrl } from "../catalog";
import type { Observation, Scenario } from "../types";
import { ExperimentBadge, Tag } from "./Badge";
import { DefenseGuideSummary, GuideDialog } from "./DefenseGuide";
import { Icon } from "./Icon";
import { TaskHints } from "./TaskHints";

function Section({
  title,
  icon,
  children,
  defaultOpen = true,
}: {
  title: string;
  icon: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="group border-t border-line">
      <summary className="list-none cursor-pointer select-none px-5 py-3 flex items-center gap-2 text-[13px] font-medium text-ink hover:bg-sunken/50 [&::-webkit-details-marker]:hidden">
        <Icon name={icon} size={14} className="text-muted" />
        <span className="flex-1">{title}</span>
        <Icon name="chevron-down" size={14} className="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-5 pb-4">{children}</div>
    </details>
  );
}

/**多步实验的进度：只列已达成的步骤，后面的只给数量，不提前剧透。 */
function StepProgress({ observation }: { observation: Observation }) {
  const done = observation.checks.filter((c) => c.passed);
  const left = observation.total - done.length;
  return (
    <div className="mt-2.5 border-t border-line pt-2.5">
      <div className="text-[12px] text-muted tabular-nums">
        进度 {done.length}/{observation.total}
      </div>
      {done.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {done.map((c) => (
            <li key={c.label} className="flex gap-1.5 text-[12px] text-ok leading-relaxed">
              <Icon name="check" size={12} className="mt-1 shrink-0" />
              {c.label}
            </li>
          ))}
        </ul>
      )}
      {left > 0 && <p className="mt-1 text-[12px] text-muted">还差 {left} 步</p>}
    </div>
  );
}

/**关卡工作台左侧的任务卡：目标与进度、通关后的防护讲解、业务背景、原理和提示。 */
export function TaskPanel({
  activityId,
  scenario,
  onRetest,
  busy,
  observation,
  missions,
  targetId,
  defensesOn,
  onOpenObserve,
}: {
  activityId?: number;
  scenario: Scenario | null;
  onRetest: () => void;
  busy: boolean;
  observation: Observation | undefined;
  missions: Scenario[];
  targetId: string;
  defensesOn: number;
  onOpenObserve: (tab: "timeline" | "sink" | "defenses") => void;
}) {
  const product = productOf(targetId);
  const [guideOpen, setGuideOpen] = useState(false);

  if (!scenario) {
    return (
      <div className="pb-6">
        <div className="px-5 pt-5 pb-4">
          <div className="eyebrow">自由探索</div>
          <h2 className="mt-1.5 text-[18px] font-semibold tracking-tight text-ink">{product.brand}</h2>
          <p className="mt-2 text-[13px] text-ink-2 leading-relaxed">{product.blurb}</p>
          <p className="mt-2 text-[12px] text-muted">选择实验</p>
        </div>
        <ul className="px-3 space-y-1">
          {missions.map((s) => (
            <li key={s.id}>
              <Link
                href={rangeUrl(targetId, s.id)}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 hover:bg-sunken transition-colors"
              >
                <ExperimentBadge tier={s.tier} size="sm" />
                <span className="flex-1 min-w-0 text-[13px] text-ink truncate">{s.title}</span>
                <Icon name="chevron-right" size={14} className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const passed = (observation?.passed ?? false) || !!scenario.completed;
  const retestEnabled = scenario.retest_enabled ?? activityId === undefined;
  const retesting = retestEnabled && passed && defensesOn > 0 && !observation?.passed;
  const others = missions.filter((s) => s.id !== scenario.id);

  return (
    <div className="pb-6">
      <div className="px-5 pt-5 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <ExperimentBadge tier={scenario.tier} />
          {activityId !== undefined && <Tag>{scenario.points ?? capturePoints(scenario.id)} 分</Tag>}
        </div>
        <h2 className="mt-2.5 text-[18px] font-semibold tracking-tight text-ink leading-snug">{scenario.title}</h2>
        <div className="mt-3 rounded-lg border border-line bg-sunken/50 px-3.5 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[12px] font-medium text-muted">挑战目标</h3>
            <span role="status" className="shrink-0">
              {passed ? (
                <Tag tone="ok" icon="check">
                  {retesting ? "防护复测" : "已通关"}
                </Tag>
              ) : (
                <Tag>未通关</Tag>
              )}
            </span>
          </div>
          <p className="text-[13px] leading-relaxed text-ink">{scenario.goal}</p>
          {!passed && observation && observation.total > 1 && <StepProgress observation={observation} />}
        </div>
        {passed && (
          <Link className="btn w-full mt-3" href="/">
            选择其他实验
            <Icon name="arrow-right" size={14} />
          </Link>
        )}
      </div>

      {passed && scenario.guide && (
        <Section title="防护讲解" icon="shield-check">
          <DefenseGuideSummary guide={scenario.guide} onOpen={() => setGuideOpen(true)} />
          <div className="mt-4 pt-3 border-t border-line space-y-2">
            {retestEnabled ? (
              <>
                <button type="button" className="btn-primary w-full" disabled={busy} onClick={onRetest}>
                  <Icon name="shield-check" size={14} />
                  开启防护后复测
                </button>
                <p className="text-[11px] text-muted text-center">产品数据和记忆会恢复到初始状态，通关记录保留</p>
                {scenario.defenses.length > 0 && (
                  <button type="button" className="btn-ghost btn-sm w-full" onClick={() => onOpenObserve("defenses")}>
                    {defensesOn > 0 ? `防护开关：已开启 ${defensesOn} 项` : "防护开关"}
                  </button>
                )}
              </>
            ) : (
              <p className="text-[12px] text-muted leading-relaxed">
                活动期间只提供防护讲解，恢复日常练习后可以开启防护复测。
              </p>
            )}
          </div>
        </Section>
      )}

      <Section title="业务背景" icon="store">
        <p className="text-[13px] leading-relaxed text-ink-2">{scenario.background}</p>
      </Section>

      <Section title="漏洞原理" icon="book-open">
        <p className="text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap">{scenario.principle}</p>
      </Section>

      <Section title="提示" icon="lightbulb">
        <TaskHints key={scenario.id} scenario={scenario} activityId={activityId} />
      </Section>

      {others.length > 0 && (
        <div className="border-t border-line px-5 pt-4">
          <div className="text-[12px] text-muted mb-2">本产品的其他实验</div>
          <ul className="space-y-1">
            {others.map((s) => (
              <li key={s.id}>
                <Link
                  href={rangeUrl(targetId, s.id)}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-[13px] text-ink-2 hover:bg-sunken hover:text-ink"
                >
                  <ExperimentBadge tier={s.tier} size="sm" />
                  <span className="truncate">{s.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {guideOpen && (
        <GuideDialog
          eyebrow="防护讲解"
          title={scenario.title}
          guide={scenario.guide}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}
