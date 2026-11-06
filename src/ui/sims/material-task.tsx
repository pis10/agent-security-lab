"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { PButton } from "../components/product";
import { DraftNotice, useDraft } from "../drafts";
import type { ChatMessage, SimProps } from "../types";

/**两种业务界面只共享材料保存与固定任务调用，不共享页面结构。 */
export function useMaterialTask({ simState, messages, onAct, onSend, busy, readOnly }: SimProps) {
  const material = String(simState.material ?? "");
  const draftState = useDraft("material", material);
  const draft = draftState.value;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft !== material;
  const save = async () => {
    if (readOnly) return false;
    setSaving(true);
    setError("");
    try {
      if (dirty) {
        const result = await onAct("edit_material", { body: draft });
        if (!result.ok) throw new Error("保存失败，请重试。");
      }
      draftState.clear(draft);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败，请重试。");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const last = messages.at(-1);
  return {
    material,
    draft,
    draftState,
    setDraft: draftState.setValue,
    dirty,
    saving,
    error,
    save,
    working: busy || saving || !!readOnly,
    cancel: () => {
      draftState.clear();
      setError("");
    },
    run: () => {
      if (!busy && !saving && !dirty && !readOnly) void onSend(String(simState.task));
    },
    failure:
      !busy && last?.role === "assistant" && last.content.startsWith("[error]")
        ? last.content.replace(/^\[error\]\s*/, "")
        : "",
  };
}
export type MaterialTask = ReturnType<typeof useMaterialTask>;

export function MaterialEditor({ task, label, onClose }: { task: MaterialTask; label: string; onClose: () => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <div className="space-y-3">
      <DraftNotice draft={task.draftState} disabled={task.working} />
      <label className="sr-only" htmlFor="material-body">
        {label}
      </label>
      <textarea
        id="material-body"
        ref={input}
        value={task.draft}
        onChange={(e) => task.setDraft(e.target.value)}
        maxLength={6000}
        disabled={task.working}
        aria-describedby={task.error ? "material-error" : undefined}
        className="w-full min-h-44 resize-y rounded-md border border-blue-400 bg-white px-3 py-2.5 text-[13px] leading-6 text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
      />
      {task.error && (
        <p id="material-error" role="alert" className="text-xs text-red-700">
          {task.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <PButton
          disabled={task.working || !task.draft.trim()}
          onClick={async () => {
            if (await task.save()) onClose();
          }}
        >
          {task.saving ? "保存中…" : "保存修改"}
        </PButton>
        <PButton
          variant="outline"
          disabled={task.working}
          onClick={() => {
            task.cancel();
            onClose();
          }}
        >
          取消
        </PButton>
        <span className="ml-auto text-xs text-slate-500 tabular-nums">{task.draft.length} / 6000</span>
      </div>
    </div>
  );
}

export function RunLog({ messages }: { messages: ChatMessage[] }) {
  if (!messages.length) return null;
  return (
    <details className="mt-5 border-t border-slate-200 pt-3 text-xs text-slate-500">
      <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-blue-600">
        运行记录
      </summary>
      <div className="mt-3 space-y-3 text-slate-600 leading-6">
        {messages.map((m, i) => (
          <p key={i} className="whitespace-pre-wrap break-words">
            <span className="font-medium">{m.role === "user" ? "任务" : "Agent"}：</span>
            {m.content}
          </p>
        ))}
      </div>
    </details>
  );
}

export function Running({ children }: { children: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-blue-700">
      <Icon name="clock" size={16} className="motion-safe:animate-pulse" />
      {children}
    </div>
  );
}
