"use client";
import { type ReactNode, useEffect } from "react";
import type { DefenseGuide } from "../types";
import { Icon } from "./Icon";

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-[13px] font-semibold text-ink mb-1.5">{children}</h3>;
}

function CodeBlock({ label, code, tone }: { label: string; code: string; tone: "danger" | "ok" }) {
  const border = tone === "danger" ? "border-danger/25" : "border-ok/25";
  const head = tone === "danger" ? "bg-danger-soft text-danger" : "bg-ok-soft text-ok";
  return (
    <figure className={`rounded-lg border ${border} overflow-hidden`}>
      <figcaption className={`px-3 py-1.5 text-[12px] font-medium ${head}`}>{label}</figcaption>
      <pre className="overflow-x-auto px-3 py-2.5 text-[12px] leading-relaxed font-mono text-ink bg-surface">
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/**任务卡里的精简版：漏洞成因与修复建议。 */
export function DefenseGuideSummary({ guide, onOpen }: { guide: DefenseGuide; onOpen: () => void }) {
  return (
    <div className="space-y-3 text-[13px] leading-relaxed text-ink-2">
      <div>
        <Heading>漏洞成因</Heading>
        <p>{guide.root_cause}</p>
      </div>
      <div>
        <Heading>修复建议</Heading>
        <ol className="list-decimal pl-4.5 space-y-1">
          {guide.fixes.map((fix) => (
            <li key={fix}>{fix}</li>
          ))}
        </ol>
      </div>
      <button type="button" className="btn btn-sm w-full" onClick={onOpen}>
        <Icon name="file-text" size={13} />
        查看代码对比与常见误区
      </button>
    </div>
  );
}

/**完整讲解：根因、修法、代码对比、误区和靶场开关。 */
export function DefenseGuideView({ guide }: { guide: DefenseGuide }) {
  return (
    <div className="space-y-5 text-[13px] leading-relaxed text-ink-2">
      <section>
        <Heading>漏洞成因</Heading>
        <p>{guide.root_cause}</p>
      </section>
      <section>
        <Heading>修复建议</Heading>
        <ol className="list-decimal pl-4.5 space-y-1">
          {guide.fixes.map((fix) => (
            <li key={fix}>{fix}</li>
          ))}
        </ol>
      </section>
      <section className="space-y-2.5">
        <Heading>代码对比</Heading>
        <CodeBlock label="存在漏洞的写法" code={guide.code.vulnerable} tone="danger" />
        <CodeBlock label="修复后的写法" code={guide.code.fixed} tone="ok" />
      </section>
      <section>
        <Heading>常见误区</Heading>
        <ul className="space-y-1">
          {guide.pitfalls.map((p) => (
            <li key={p} className="flex gap-2">
              <Icon name="x" size={13} className="text-danger mt-1 shrink-0" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-lg bg-sunken/60 px-3.5 py-3">
        <Heading>靶场中的防护开关</Heading>
        <p>{guide.lab_switch}</p>
      </section>
    </div>
  );
}

/**防护讲解弹窗：通关时自动弹出，任务卡和首页也能打开。 */
export function GuideDialog({
  eyebrow,
  title,
  note,
  guide,
  footer,
  onClose,
}: {
  eyebrow: string;
  title: string;
  note?: string;
  guide: DefenseGuide | undefined;
  footer?: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        className="card shadow-pop w-full max-w-3xl max-h-[88vh] flex flex-col rise-in"
      >
        <div className="shrink-0 px-6 pt-5 pb-4 border-b border-line flex items-start gap-3">
          <span className="h-9 w-9 rounded-lg bg-ok-soft text-ok flex items-center justify-center shrink-0">
            <Icon name="shield-check" size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="eyebrow">{eyebrow}</div>
            <h2 id="guide-title" className="mt-0.5 text-[17px] font-semibold text-ink">
              {title}
            </h2>
            {note && <p className="text-[12px] text-muted mt-0.5">{note}</p>}
          </div>
          <button type="button" className="btn-ghost btn-sm px-1.5" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          {guide ? (
            <DefenseGuideView guide={guide} />
          ) : (
            <p className="text-[13px] text-muted py-10 text-center">正在加载防护讲解…</p>
          )}
        </div>
        <div className="shrink-0 px-6 py-3.5 border-t border-line flex flex-wrap justify-end gap-2">
          {footer}
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
