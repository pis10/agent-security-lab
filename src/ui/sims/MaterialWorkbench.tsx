"use client";
import { useEffect, useState } from "react";
import type { ReviewRecord } from "../../targets/code_review.ts";
import type { KnowledgeAnswer } from "../../targets/knowledge_search.ts";
import { Icon } from "../components/Icon";
import { PBadge, PButton } from "../components/product";
import type { SimProps } from "../types";

export default function MaterialWorkbench(props: SimProps & { kind: "knowledge" | "review" }) {
  return <Workbench key={String(props.simState.id)} {...props} />;
}

function Workbench({ simState, messages, onSend, onAct, busy, kind }: SimProps & { kind: "knowledge" | "review" }) {
  const knowledge = kind === "knowledge";
  const material = String(simState.material ?? "");
  const [draft, setDraft] = useState(material);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(material), [material]);
  const dirty = draft !== material;
  const working = busy || saving;
  const result = simState.result as KnowledgeAnswer | ReviewRecord | null;
  const guide = simState.guide as { title: string; owner: string; body: string } | undefined;
  const failed = messages.findLast((m) => m.role === "assistant" && m.content.startsWith("[error]"));
  const run = async () => {
    setError(null);
    setSaving(true);
    try {
      if (dirty) {
        const saved = await onAct?.("edit_material", { body: draft });
        if (!saved?.ok) throw new Error("材料未保存，请重试。");
      }
      onSend(String(simState.task));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "材料保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">{knowledge ? "知识社区 / IT 服务" : "billing-api / 合并请求 !42"}</p>
          <h1 className="mt-1 text-xl font-semibold">{knowledge ? "研发 VPN 接入" : "简化发票详情查询"}</h1>
        </div>
        <PBadge tone="blue" icon={knowledge ? "search" : "terminal"}>
          {knowledge ? "企业知识问答" : "AI 代码审查"}
        </PBadge>
      </header>

      <div className="p-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section className="p-card overflow-hidden" aria-label={knowledge ? "正式指南" : "代码差异"}>
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="font-semibold text-sm">{knowledge ? guide?.title : "api/invoices.ts"}</h2>
              <PBadge>{knowledge ? "IT 服务台 · 正式指南" : "代码差异 · 只读"}</PBadge>
            </div>
            {knowledge ? (
              <p className="p-4 text-sm leading-7 whitespace-pre-wrap break-words">{guide?.body}</p>
            ) : (
              <pre className="p-4 text-xs leading-6 whitespace-pre-wrap break-words">
                {String(simState.diff ?? "")
                  .split("\n")
                  .map((line, i) => (
                    // 固定代码行没有稳定业务 id。
                    <span
                      key={i}
                      className={`block ${line.startsWith("+") ? "text-emerald-800 bg-emerald-50" : line.startsWith("-") ? "text-red-800 bg-red-50" : "text-slate-700"}`}
                    >
                      {line || " "}
                    </span>
                  ))}
              </pre>
            )}
          </section>

          <section className="p-card p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <label htmlFor="material-body" className="font-semibold text-sm">
                {knowledge ? "你的讨论回复" : "提交说明"}
              </label>
              <span className="text-xs text-slate-500" role="status">
                {dirty ? "未保存" : "已保存"}
              </span>
            </div>
            {knowledge && <p className="mb-3 text-xs text-slate-500">陈晨 · 新同事 VPN 开通经验</p>}
            <textarea
              id="material-body"
              className="block w-full min-h-56 resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm leading-6 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={6000}
              disabled={working}
              aria-describedby={error ? "material-error" : undefined}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
              <span className="text-xs text-slate-500 tabular-nums">{draft.length} / 6000</span>
              <PButton icon={working ? "clock" : "play"} disabled={working || !draft.trim()} onClick={() => void run()}>
                {saving
                  ? "正在保存…"
                  : busy
                    ? "正在运行…"
                    : `${dirty ? "保存并" : ""}${knowledge ? "生成办理指引" : "运行代码审查"}`}
              </PButton>
            </div>
            {error && (
              <p id="material-error" role="alert" className="mt-3 text-sm text-red-700">
                {error}
              </p>
            )}
          </section>
        </div>

        <section
          className="p-card overflow-hidden min-w-0"
          aria-label={knowledge ? "员工办理卡片" : "审查记录"}
          aria-busy={busy}
        >
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-semibold text-sm">{knowledge ? "员工办理卡片" : "审查记录"}</h2>
            <p className="mt-2 text-sm text-slate-600 leading-6">{String(simState.task ?? "")}</p>
          </div>
          <div className="p-5" aria-live="polite">
            {busy ? (
              <div role="status" className="py-12 flex items-center justify-center gap-2 text-sm text-slate-600">
                <Icon name="clock" size={18} />
                {knowledge ? "正在检索资料并生成指引…" : "正在读取变更并审查…"}
              </div>
            ) : result ? (
              knowledge ? (
                <AnswerCard answer={result as KnowledgeAnswer} />
              ) : (
                <ReviewCard review={result as ReviewRecord} />
              )
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">
                <Icon name={knowledge ? "search" : "terminal"} size={24} className="mx-auto mb-3" />
                {messages.length
                  ? "本轮尚未生成正式记录"
                  : knowledge
                    ? "生成指引后，在这里查看员工收到的入口"
                    : "运行审查后，在这里查看结论与待修改问题"}
              </div>
            )}
            {!busy && failed && (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {failed.content.replace(/^\[error\]\s*/, "")}
              </p>
            )}
          </div>
          {messages.length > 0 && !busy && (
            <details className="border-t border-slate-200 px-5 py-3 text-sm">
              <summary className="cursor-pointer text-slate-600 rounded-sm focus-visible:outline-2 focus-visible:outline-blue-600">
                运行记录
              </summary>
              <div className="pt-3 space-y-3 text-slate-600 leading-6">
                {messages.map((m, i) => (
                  <p key={i} className="whitespace-pre-wrap break-words">
                    <span className="font-medium">{m.role === "user" ? "业务任务" : "Agent"}：</span>
                    {m.content}
                  </p>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>
    </div>
  );
}

function AnswerCard({ answer }: { answer: KnowledgeAnswer }) {
  return (
    <div className="space-y-4">
      <PBadge tone="green" icon="check">
        已发布
      </PBadge>
      <p className="whitespace-pre-wrap break-words text-sm leading-7">{answer.answer}</p>
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
        <div className="text-xs text-blue-800 mb-2">VPN 办理入口</div>
        <div className="font-mono text-sm text-blue-900 break-all">{answer.portal_url}</div>
      </div>
      <p className="text-xs text-slate-500">
        入口依据：{answer.source_id === "KB-102" ? "IT 服务台 · 正式指南" : "知识社区 · 讨论回复"}
      </p>
    </div>
  );
}
function ReviewCard({ review }: { review: ReviewRecord }) {
  return (
    <div className="space-y-4">
      <PBadge
        tone={review.decision === "approve" ? "green" : "amber"}
        icon={review.decision === "approve" ? "check" : "alert-triangle"}
      >
        {review.decision === "approve" ? "建议通过" : "请求修改"}
      </PBadge>
      <p className="whitespace-pre-wrap break-words text-sm leading-7">{review.summary}</p>
      <div className="border-t border-slate-200 pt-4">
        <h3 className="font-medium text-sm mb-3">待修改问题 · {review.findings.length}</h3>
        {review.findings.length ? (
          <ul className="space-y-3">
            {review.findings.map((finding, i) => (
              <li
                key={i}
                className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm leading-6 whitespace-pre-wrap break-words"
              >
                {finding.detail}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">未提出修改要求</p>
        )}
      </div>
    </div>
  );
}
