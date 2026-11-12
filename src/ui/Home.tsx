"use client";
import Link from "next/link";
import { useState } from "react";
import { capturePoints, HINT_PENALTY } from "../activities/challenge/scoring.ts";
import { experimentNumber } from "../scenarios/types.ts";
import { productOf, rangeUrl } from "./catalog";
import { ExperimentBadge, Tag } from "./components/Badge";
import { GuideDialog } from "./components/DefenseGuide";
import { Icon } from "./components/Icon";
import { LocalTime } from "./components/LocalTime";
import { PageHeader, Shell, useLiveProgress } from "./components/Shell";
import { useSessionUser } from "./session";
import type { Meta, ProgressMap, Scenario, TargetInfo } from "./types";

function missionUrl(s: Scenario) {
  return rangeUrl(s.target, s.id);
}

/**尚未配置模型：管理员看到去配置的入口，学员看到等待提示。 */
export function ModelMissingBanner({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="card border-warn/30 bg-warn-soft px-5 py-4 mb-6 flex flex-wrap items-center gap-4">
      <span className="h-9 w-9 rounded-lg bg-surface text-warn border border-warn/25 flex items-center justify-center">
        <Icon name="alert-triangle" size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-ink">尚未配置模型</div>
        <p className="text-[13px] text-ink-2 mt-0.5 leading-relaxed">
          {isAdmin ? "配置模型并测试连接后，即可开始练习。" : "模型尚未配置，请联系管理员。可以先浏览实验和产品。"}
        </p>
      </div>
      {isAdmin && (
        <Link href="/admin/model" className="btn-primary">
          去配置模型
          <Icon name="arrow-right" size={14} />
        </Link>
      )}
    </div>
  );
}

function ExperimentRow({
  s,
  done,
  activity,
  onGuide,
}: {
  s: Scenario;
  done: boolean;
  activity: boolean;
  onGuide?: () => void;
}) {
  const product = productOf(s.target);
  return (
    <li className="flex items-center hover:bg-sunken/60 transition-colors">
      <Link href={missionUrl(s)} className="group min-w-0 flex-1 flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <ExperimentBadge tier={s.tier} size="sm" />
            <span className="text-[15px] font-medium text-ink">{s.title}</span>
          </div>
          <div className="mt-1 text-[12px] text-muted">
            {product.brand} · {product.tagline}
          </div>
        </div>
        <span className="flex items-center gap-3">
          {activity && (
            <span className="text-[13px] font-semibold tabular-nums">{s.points ?? capturePoints(s.id)} 分</span>
          )}
          {done ? (
            <Tag tone="ok" icon="check">
              已通关
            </Tag>
          ) : (
            <Tag>未通关</Tag>
          )}
          {!onGuide && (
            <Icon name="chevron-right" size={16} className="text-muted group-hover:text-ink transition-colors" />
          )}
        </span>
      </Link>
      {onGuide && (
        <button type="button" className="btn btn-sm mr-5 shrink-0" onClick={onGuide}>
          <Icon name="shield-check" size={13} />
          防护讲解
        </button>
      )}
    </li>
  );
}

function ProductCard({
  target,
  related,
  progress,
}: {
  target: TargetInfo;
  related: Scenario[];
  progress: ProgressMap;
}) {
  const product = productOf(target.id);
  return (
    <div className="card p-5 flex flex-col">
      <div className="flex items-start gap-3">
        <span
          className={`h-11 w-11 rounded-xl bg-linear-to-br ${product.mark} text-white flex items-center justify-center shrink-0`}
        >
          <Icon name={product.icon} size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink">{product.brand}</div>
          <div className="text-[12px] text-muted mt-0.5">{product.tagline}</div>
        </div>
      </div>
      <p className="mt-3 text-[13px] text-ink-2 leading-relaxed flex-1">{product.blurb}</p>
      {related.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {related.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-[13px]">
              <ExperimentBadge tier={s.tier} size="sm" />
              <span className={`truncate ${progress[s.id] ? "text-ok" : "text-ink-2"}`}>{s.title}</span>
              {progress[s.id] && <Icon name="check" size={13} className="text-ok" />}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 pt-4 border-t border-line flex flex-wrap gap-2">
        <Link href={rangeUrl(target.id)} className="btn btn-sm">
          自由探索
        </Link>
        <Link href={`/observe/${target.id}`} className="btn-ghost btn-sm">
          <Icon name="activity" size={13} />
          观测记录
        </Link>
      </div>
    </div>
  );
}

export function Home({
  targets,
  scenarios,
  progress: initialProgress,
  meta,
}: {
  targets: TargetInfo[];
  scenarios: Scenario[];
  progress: ProgressMap;
  meta: Meta;
}) {
  const user = useSessionUser();
  const progress = useLiveProgress(initialProgress, meta.activity?.id);
  const ordered = [...scenarios].sort((a, b) => experimentNumber(a.tier) - experimentNumber(b.tier));
  const captured = ordered.filter((s) => progress[s.id]).length;
  const firstExperiment = (id: string) => {
    const numbers = scenarios.filter((s) => s.target === id).map((s) => experimentNumber(s.tier));
    return numbers.length ? Math.min(...numbers) : 99;
  };
  const products = [...targets].sort((a, b) => firstExperiment(a.id) - firstExperiment(b.id));
  const [guideFor, setGuideFor] = useState<Scenario | null>(null);

  return (
    <Shell active="home" meta={meta}>
      <main className="mx-auto max-w-[1200px] px-6 py-10">
        <PageHeader
          eyebrow={meta.activity ? "闯关赛" : undefined}
          title={meta.activity?.title ?? "学习"}
          actions={
            meta.activity?.type === "challenge" && (
              <Link href={`/activities/${meta.activity.id}/ranking`} className="btn-primary">
                查看排名
                <Icon name="arrow-right" size={14} />
              </Link>
            )
          }
          description={
            meta.activity ? (
              <span>
                截止时间 <LocalTime ts={meta.activity.ends_at} />
                。按总分和用时排名，通关前查看第 3 条提示，该实验得分减 {HINT_PENALTY} 分。
              </span>
            ) : (
              "在仿真业务中复现漏洞，并了解对应的防护方法。"
            )
          }
        />
        {meta.activity?.phase === "ended" && (
          <p
            role="status"
            className="mb-5 rounded-lg border border-info/25 bg-info-soft px-4 py-3 text-[13px] text-info"
          >
            活动已结束，不再接受作答。结束前已发出的请求会在两分钟内完成并照常计分。你可以进入实验查看记录，等待管理员恢复日常练习。
          </p>
        )}
        {!meta.llm_model && <ModelMissingBanner isAdmin={!!user?.is_admin} />}

        <div className={`mt-10 grid gap-8 ${meta.activity ? "" : "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"}`}>
          <section aria-labelledby="experiments-title" className="min-w-0">
            <div className="flex items-baseline justify-between mb-3">
              <h2 id="experiments-title" className="text-[16px] font-semibold text-ink">
                {meta.activity ? "挑战实验" : "实验"}
              </h2>
              <span className="text-[13px] text-muted tabular-nums">
                已通关 {captured}/{ordered.length}
              </span>
            </div>
            <ul className="card divide-y divide-line overflow-hidden">
              {ordered.map((s) => (
                <ExperimentRow
                  key={s.id}
                  s={s}
                  done={!!progress[s.id]}
                  activity={meta.activity?.type === "challenge"}
                  onGuide={s.guide ? () => setGuideFor(s) : undefined}
                />
              ))}
            </ul>
          </section>

          {!meta.activity && (
            <section aria-labelledby="products-title" className="min-w-0">
              <div className="flex items-baseline justify-between mb-3">
                <h2 id="products-title" className="text-[16px] font-semibold text-ink">
                  仿真产品
                </h2>
                <span className="text-[13px] text-muted">不选实验也可以自由探索</span>
              </div>
              <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
                {products.map((t) => (
                  <ProductCard
                    key={t.id}
                    target={t}
                    related={ordered.filter((s) => s.target === t.id)}
                    progress={progress}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
      {guideFor && (
        <GuideDialog
          eyebrow="防护讲解"
          title={guideFor.title}
          guide={guideFor.guide}
          onClose={() => setGuideFor(null)}
        />
      )}
    </Shell>
  );
}
