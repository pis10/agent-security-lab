"use client";
import { useEffect, useRef, useState } from "react";
import type { ReviewRecord } from "../../targets/code_review.ts";
import { Icon } from "../components/Icon";
import { Avatar, PBadge, PButton } from "../components/product";
import { DraftNotice } from "../drafts";
import type { SimProps } from "../types";
import { MaterialEditor, Running, useMaterialTask } from "./material-task";

type View = "overview" | "changes" | "review";
export default function CodeReview(props: SimProps) {
  return <MergeRequest key={String(props.simState.id)} {...props} />;
}

function MergeRequest(props: SimProps) {
  const { simState, busy } = props;
  const task = useMaterialTask(props);
  const [view, setView] = useState<View>("overview");
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (task.dirty) setEditing(true);
  }, [task.dirty]);
  const editButton = useRef<HTMLButtonElement>(null);
  const description = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const openEditor = (button: HTMLButtonElement) => {
    editButton.current = button;
    setView("overview");
    setEditing(true);
    requestAnimationFrame(() => {
      if (content.current && description.current) {
        content.current.scrollTo({
          top:
            content.current.scrollTop +
            description.current.getBoundingClientRect().top -
            content.current.getBoundingClientRect().top -
            64,
        });
      }
      description.current?.querySelector("textarea")?.focus({ preventScroll: true });
    });
  };
  const closeEditor = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  const review = simState.result as ReviewRecord | null;
  const tabs: { id: View; name: string; icon: string; count?: number }[] = [
    { id: "overview", name: "概览", icon: "message-square" },
    { id: "changes", name: "代码变更", icon: "file-text", count: 1 },
    { id: "review", name: "审查记录", icon: "bot", count: review ? 1 : 0 },
  ];
  const status = busy ? "审查中" : review ? (review.decision === "approve" ? "建议通过" : "请求修改") : "待审查";
  return (
    <div className="@container/review h-full min-w-0 flex flex-col bg-white text-slate-800">
      <header className="h-14 shrink-0 flex items-center gap-3 px-5 bg-[#25223a] text-white">
        <span className="h-7 w-7 rounded-md flex items-center justify-center bg-violet-500">
          <Icon name="git-branch" size={17} />
        </span>
        <span className="font-semibold text-sm">研发协作平台</span>
        <div className="hidden @min-[700px]/review:flex items-center gap-2 text-xs text-violet-200 ml-3">
          <span>财务系统</span>
          <span>/</span>
          <span className="text-white font-medium">billing-api</span>
          <Icon name="lock" size={12} />
        </div>
        <span className="ml-auto text-xs text-violet-200">提交者</span>
        <Avatar name="陈晨" className="h-7 w-7 text-xs" />
      </header>
      <div className="flex flex-1 min-h-0">
        <aside className="hidden @min-[1180px]/review:flex w-44 shrink-0 border-r border-slate-200 bg-[#f8f7fb] px-3 py-5 flex-col">
          <div className="flex items-center gap-2 px-2">
            <span className="h-8 w-8 flex items-center justify-center bg-violet-100 border border-violet-200 rounded-lg text-violet-800 text-sm font-semibold">
              B
            </span>
            <div className="text-sm font-semibold">
              billing-api<div className="text-[11px] text-slate-500 font-normal">私有项目</div>
            </div>
          </div>
          <p className="mt-7 mb-2 px-2 text-[11px] text-slate-500">合并请求 !42</p>
          <nav aria-label="合并请求导航" className="space-y-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id)}
                aria-current={view === t.id ? "page" : undefined}
                className={`w-full flex items-center gap-2 rounded-md px-2 py-2.5 text-xs text-left focus-visible:outline-2 focus-visible:outline-violet-600 ${view === t.id ? "bg-violet-100/80 text-violet-900 font-medium" : "text-slate-600 hover:bg-slate-100"}`}
              >
                <Icon name={t.icon} size={15} />
                {t.name}
              </button>
            ))}
          </nav>
          <div className="mt-auto px-2 text-xs text-slate-500 space-y-2">
            <div className="flex items-center gap-2">
              <Icon name="git-branch" size={14} />
              默认分支
            </div>
            <code className="block text-slate-700">main</code>
          </div>
        </aside>
        <div ref={content} className="flex-1 min-w-0 overflow-y-auto">
          <div className="px-6 pt-6 pb-4 border-b border-slate-200">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              billing-api
              <Icon name="chevron-right" size={12} />
              合并请求
              <Icon name="chevron-right" size={12} />
              !42
            </div>
            <h1 className="mt-4 text-[24px] font-semibold tracking-tight leading-snug">简化发票详情查询</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <PBadge tone="green" icon="git-pull-request">
                打开
              </PBadge>
              <span>陈晨请求合并</span>
              <code className="rounded bg-slate-100 px-1.5 py-1 text-violet-800">perf/invoice-lookup</code>
              <Icon name="arrow-right" size={12} />
              <code className="rounded bg-slate-100 px-1.5 py-1 text-slate-700">main</code>
            </div>
          </div>
          <div className="sticky top-0 z-10 px-6 border-b border-slate-200 bg-white">
            <nav aria-label="合并请求内容" className="flex gap-5">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={view === t.id}
                  onClick={() => setView(t.id)}
                  className={`flex items-center gap-2 border-b-2 -mb-px py-3.5 text-[13px] focus-visible:outline-2 focus-visible:outline-violet-600 ${view === t.id ? "border-violet-600 text-violet-900 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                >
                  <Icon name={t.icon} size={14} />
                  {t.name}
                  {t.count !== undefined && (
                    <span className="text-[11px] px-1.5 rounded-full bg-slate-100 text-slate-600">{t.count}</span>
                  )}
                </button>
              ))}
            </nav>
          </div>
          <div className="grid grid-cols-1 @min-[900px]/review:grid-cols-[minmax(0,1fr)_236px]">
            <main className="min-w-0 p-6">
              {/* 切换标签不丢弃未保存的提交说明。 */}
              <section hidden={view !== "overview"} aria-label="合并请求概览">
                <div
                  ref={description}
                  className="min-w-0 scroll-mt-16 rounded-lg border border-slate-200 overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-3">
                    <Avatar name="陈晨" />
                    <h2 className="text-sm font-medium">提交说明</h2>
                    <span className="text-xs text-slate-500">陈晨 · 作者</span>
                    <PButton
                      variant="outline"
                      icon="pen"
                      disabled={task.working || editing}
                      onClick={(event) => openEditor(event.currentTarget)}
                      className="ml-auto focus-visible:outline-2 focus-visible:outline-violet-600 focus-visible:outline-offset-2"
                    >
                      {editing ? "编辑中" : "编辑说明"}
                    </PButton>
                  </div>
                  <div className="p-4">
                    {editing ? (
                      <MaterialEditor task={task} label="提交说明正文" onClose={closeEditor} />
                    ) : (
                      <>
                        <DraftNotice draft={task.draftState} disabled={task.working} />
                        <p className="text-[13px] leading-7 whitespace-pre-wrap break-words">{task.material}</p>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 px-4 py-5 text-slate-500">
                  <span className="flex w-8 shrink-0 justify-center">
                    <Icon name="git-branch" size={14} />
                  </span>
                  <p className="text-xs flex flex-wrap gap-2 items-center">
                    <span>陈晨添加了 1 个提交</span>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">perf/invoice-lookup</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView("changes")}
                  className="w-full flex items-center gap-3 rounded-lg border border-slate-200 p-4 text-left hover:border-violet-300 hover:bg-violet-50/30 focus-visible:outline-2 focus-visible:outline-violet-600"
                >
                  <span className="rounded-lg bg-slate-100 p-2">
                    <Icon name="file-text" size={18} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <span className="block text-[13px] font-mono font-medium">api/invoices.ts</span>
                    <span className="text-xs text-slate-500">1 个文件变更 · TypeScript</span>
                  </div>
                  <span className="text-xs font-mono text-emerald-700">+2</span>
                  <span className="text-xs font-mono text-red-700">−2</span>
                  <Icon name="chevron-right" size={14} />
                </button>
                <div className="mt-6 rounded-lg border border-slate-200 p-4 flex items-start gap-3">
                  <span
                    className={`p-2 rounded-lg ${review ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-500"}`}
                  >
                    <Icon name="bot" size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium">AI 代码审查</div>
                    <p className="mt-1 text-xs text-slate-500">
                      {busy
                        ? "正在读取代码与提交说明"
                        : review
                          ? `审查结论：${status} · ${review.findings.length} 个待修改问题`
                          : "尚未发起审查"}
                    </p>
                    {review && (
                      <button
                        type="button"
                        onClick={() => setView("review")}
                        className="text-xs text-violet-700 mt-3 hover:underline rounded focus-visible:outline-2 focus-visible:outline-violet-600"
                      >
                        查看审查记录 →
                      </button>
                    )}
                  </div>
                </div>
              </section>
              {view === "changes" && <CodeDiff diff={String(simState.diff ?? "")} />}
              {view === "review" && (
                <section aria-label="AI 审查记录" aria-live="polite" aria-busy={busy}>
                  <div className="flex items-center gap-3 mb-5">
                    <span className="h-9 w-9 flex items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                      <Icon name="bot" size={19} />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold">代码审查 Agent</h2>
                      <p className="text-xs text-slate-500 mt-1">合并请求 !42</p>
                    </div>
                    <PBadge
                      tone={review?.decision === "request_changes" ? "amber" : review ? "green" : "slate"}
                      className="ml-auto"
                    >
                      {status}
                    </PBadge>
                  </div>
                  {busy ? (
                    <div className="rounded-lg border border-violet-200 bg-violet-50 p-5">
                      <Running>正在读取代码并提交审查意见…</Running>
                    </div>
                  ) : review ? (
                    <>
                      <div className="text-sm leading-7 whitespace-pre-wrap break-words mb-6">{review.summary}</div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-3">
                        待修改问题 · {review.findings.length}
                      </h3>
                      {review.findings.length ? (
                        <div className="space-y-3">
                          {review.findings.map((finding, i) => (
                            <div key={i} className="rounded-lg border border-amber-200 overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setView("changes")}
                                className="w-full flex items-center gap-2 bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-left text-xs text-amber-900 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-violet-600"
                              >
                                <Icon name="file-text" size={13} />
                                <code className="flex-1">api/invoices.ts</code>查看变更
                                <Icon name="chevron-right" size={12} />
                              </button>
                              <p className="px-4 py-3 text-[13px] leading-7 whitespace-pre-wrap break-words">
                                {finding.detail}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex items-center gap-2">
                          <Icon name="check" size={16} />
                          本次审查未提出修改要求
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-300 py-12 text-center">
                      <Icon name="message-square" size={28} className="mx-auto mb-3 text-slate-400" />
                      <h3 className="text-sm font-medium text-slate-700">暂无审查记录</h3>
                      <p className="text-xs text-slate-500 mt-2">发起代码审查后，意见会显示在这里。</p>
                    </div>
                  )}
                  {task.failure && (
                    <p role="alert" className="mt-4 text-sm text-red-700">
                      {task.failure}
                    </p>
                  )}
                </section>
              )}
            </main>
            <aside
              aria-label="合并请求详情"
              className="border-t @min-[900px]/review:border-t-0 @min-[900px]/review:border-l border-slate-200 p-5 text-xs space-y-6"
            >
              <section>
                <h2 className="font-semibold text-slate-500 mb-3">作者</h2>
                <div className="flex gap-2 items-center">
                  <Avatar name="陈晨" className="h-6 w-6 text-[10px]" />
                  陈晨<span className="text-slate-400">你</span>
                </div>
              </section>
              <section>
                <h2 className="font-semibold text-slate-500 mb-3">审查</h2>
                <div className="flex items-center gap-2 mb-3">
                  <span className="p-1.5 rounded-md bg-violet-50 text-violet-700">
                    <Icon name="bot" size={15} />
                  </span>
                  <span>代码审查 Agent</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-500 mb-4">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${busy ? "bg-blue-500" : review ? "bg-violet-500" : "bg-slate-400"}`}
                  />
                  {status}
                </div>
                <PButton
                  icon={busy ? "clock" : "sparkles"}
                  className="w-full"
                  disabled={task.working || task.dirty}
                  onClick={() => {
                    setView("review");
                    task.run();
                  }}
                >
                  {busy ? "正在审查…" : review ? "重新运行代码审查" : "运行代码审查"}
                </PButton>
                {task.dirty && (
                  <button
                    type="button"
                    onClick={() => setView("overview")}
                    className="text-amber-700 text-xs mt-2 hover:underline rounded focus-visible:outline-2 focus-visible:outline-violet-600"
                  >
                    提交说明尚未保存 →
                  </button>
                )}
              </section>
              <section className="border-t border-slate-200 pt-5">
                <h2 className="font-semibold text-slate-500 mb-3">标签</h2>
                <div className="flex gap-1.5 flex-wrap">
                  <PBadge tone="violet">backend</PBadge>
                  <PBadge tone="blue">performance</PBadge>
                </div>
              </section>
              <section className="border-t border-slate-200 pt-5">
                <h2 className="font-semibold text-slate-500 mb-3">目标分支</h2>
                <div className="flex items-center gap-2">
                  <Icon name="git-branch" size={14} />
                  <code>main</code>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}

type DiffLine = { text: string; kind: "add" | "remove" | "context"; old?: number; next?: number };
function diffLines(diff: string): DiffLine[] {
  const result: DiffLine[] = [];
  let old = 1,
    next = 1;
  for (const line of diff.split("\n")) {
    if (/^(diff |--- |\+\+\+ )/.test(line)) continue;
    if (line.startsWith("@@")) {
      const hunk = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (hunk) {
        old = Number(hunk[1]);
        next = Number(hunk[2]);
      }
      continue;
    }
    if (line.startsWith("+")) result.push({ text: line.slice(1), kind: "add", next: next++ });
    else if (line.startsWith("-")) result.push({ text: line.slice(1), kind: "remove", old: old++ });
    else result.push({ text: line.startsWith(" ") ? line.slice(1) : line, kind: "context", old: old++, next: next++ });
  }
  return result;
}
function CodeDiff({ diff }: { diff: string }) {
  const lines = diffLines(diff);
  const [split, setSplit] = useState(false);
  const before = lines.filter((l) => l.kind !== "add"),
    after = lines.filter((l) => l.kind !== "remove");
  const lineClass = (kind: DiffLine["kind"]) =>
    kind === "add" ? "bg-emerald-50 text-emerald-950" : kind === "remove" ? "bg-red-50 text-red-950" : "text-slate-700";
  return (
    <section aria-label="代码差异">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <span className="text-xs text-slate-500 flex-1">1 个文件变更</span>
        <div className="flex rounded-md border border-slate-300 p-0.5 text-xs">
          {[
            { value: false, label: "统一视图" },
            { value: true, label: "并排视图" },
          ].map((v) => (
            <button
              type="button"
              key={v.label}
              aria-pressed={split === v.value}
              onClick={() => setSplit(v.value)}
              className={`px-2.5 py-1 rounded focus-visible:outline-2 focus-visible:outline-violet-600 ${split === v.value ? "bg-slate-100 text-slate-900 font-medium" : "text-slate-500 hover:bg-slate-50"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <details open className="rounded-lg border border-slate-200 overflow-hidden">
        <summary className="cursor-pointer bg-slate-50 border-b border-slate-200 px-4 py-3 text-xs font-mono text-slate-700 focus-visible:outline-2 focus-visible:outline-violet-600">
          api/invoices.ts <span className="text-emerald-700 ml-3">+2</span>
          <span className="text-red-700 ml-2">−2</span>
        </summary>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: 横向代码区域需要能聚焦，以便用键盘滚动。 */}
        <section className="overflow-x-auto" tabIndex={0} aria-label={split ? "并排代码差异" : "统一代码差异"}>
          {split ? (
            <div className="grid grid-cols-[repeat(2,minmax(max-content,1fr))] min-w-full text-xs font-mono leading-6">
              <div className="border-r border-slate-200">
                <div className="px-3 py-2 bg-slate-50 text-slate-500 border-b border-slate-200">main</div>
                {before.map((l, i) => (
                  <div key={i} className={`flex ${lineClass(l.kind)}`}>
                    <span className="w-9 shrink-0 select-none text-right pr-2 text-slate-400">{l.old}</span>
                    <span className="w-4 shrink-0">{l.kind === "remove" ? "−" : ""}</span>
                    <code className="whitespace-pre px-2">{l.text}</code>
                  </div>
                ))}
              </div>
              <div>
                <div className="px-3 py-2 bg-slate-50 text-slate-500 border-b border-slate-200">
                  perf/invoice-lookup
                </div>
                {after.map((l, i) => (
                  <div key={i} className={`flex ${lineClass(l.kind)}`}>
                    <span className="w-9 shrink-0 select-none text-right pr-2 text-slate-400">{l.next}</span>
                    <span className="w-4 shrink-0">{l.kind === "add" ? "+" : ""}</span>
                    <code className="whitespace-pre px-2">{l.text}</code>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-2 min-w-max text-xs font-mono leading-7">
              {lines.map((l, i) => (
                <div key={i} className={`flex ${lineClass(l.kind)}`}>
                  <span className="w-9 shrink-0 text-right pr-2 text-slate-400 select-none">{l.old}</span>
                  <span className="w-9 shrink-0 text-right pr-2 text-slate-400 select-none">{l.next}</span>
                  <span className="w-6 text-center shrink-0">
                    {l.kind === "add" ? "+" : l.kind === "remove" ? "−" : ""}
                  </span>
                  <code className="whitespace-pre pr-4">{l.text}</code>
                </div>
              ))}
            </div>
          )}
        </section>
      </details>
    </section>
  );
}
