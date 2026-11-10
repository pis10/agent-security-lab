"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface DraftScope {
  userId: number;
  targetId: string;
  scenarioId: string;
  activityId?: number;
}

export const DraftScopeContext = createContext<DraftScope | null>(null);
const SUBMITTED_DRAFT = "asl-draft-submitted";
const draftPrefix = (scope: DraftScope, name: string) =>
  `asl-draft:${scope.userId}:${scope.targetId}:${scope.scenarioId || "explore"}:${name}:`;

/**输入框可能已收起；提交成功时只删除内容仍相同的草稿。 */
export function discardSubmittedDraft(scope: DraftScope, name: string, value: string) {
  const key = `${draftPrefix(scope, name)}${scope.activityId ?? "practice"}`;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as SavedDraft | null;
    if (saved?.value === value) localStorage.removeItem(key);
  } catch {
    // 即使本地存储不可用，也通知当前打开的输入框。
  }
  window.dispatchEvent(new CustomEvent(SUBMITTED_DRAFT, { detail: { key, value } }));
}

interface SavedDraft {
  value: string;
  updatedAt: number;
  activity: string;
}

/**草稿属于当前账号、产品、实验和活动；只在浏览器保存，不自动提交。 */
export function useDraft(name: string, baseline = "") {
  const scope = useContext(DraftScopeContext);
  const prefix = scope ? draftPrefix(scope, name) : "";
  const activity = scope?.activityId === undefined ? "日常练习" : `活动 ${scope.activityId}`;
  const key = prefix ? `${prefix}${scope?.activityId ?? "practice"}` : "";
  const [value, setLocalValue] = useState(baseline);
  const [restored, setRestored] = useState(false);
  const [previous, setPrevious] = useState<SavedDraft | null>(null);

  useEffect(() => {
    const onSubmitted = (event: Event) => {
      const submitted = (event as CustomEvent<{ key: string; value: string }>).detail;
      if (submitted.key !== key || submitted.value !== value) return;
      setLocalValue(baseline);
      setRestored(false);
      setPrevious(null);
    };
    window.addEventListener(SUBMITTED_DRAFT, onSubmitted);
    return () => window.removeEventListener(SUBMITTED_DRAFT, onSubmitted);
  }, [key, value, baseline]);

  useEffect(() => {
    if (!key) return;
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const draft = JSON.parse(saved) as SavedDraft;
        setLocalValue(draft.value);
        setRestored(true);
        setPrevious(null);
        return;
      }
      setLocalValue(baseline);
      setRestored(false);
      let latest: SavedDraft | null = null;
      for (let i = 0; i < localStorage.length; i++) {
        const candidate = localStorage.key(i);
        if (!candidate?.startsWith(prefix) || candidate === key) continue;
        const draft = JSON.parse(localStorage.getItem(candidate) ?? "null") as SavedDraft | null;
        if (draft?.value && (!latest || draft.updatedAt > latest.updatedAt)) latest = draft;
      }
      setPrevious(latest);
    } catch {
      // 浏览器禁止本地存储时仍可编辑，当前页面保留草稿。
    }
  }, [key, prefix, baseline]);

  const setValue = useCallback(
    (next: string) => {
      setLocalValue(next);
      if (!key) return;
      try {
        if (!next || next === baseline) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify({ value: next, updatedAt: Date.now(), activity }));
      } catch {
        // 存储不可用不影响输入和提交。
      }
    },
    [key, activity, baseline],
  );
  const clear = useCallback(
    (nextValue = baseline) => {
      setLocalValue(nextValue);
      setRestored(false);
      setPrevious(null);
      try {
        if (key) localStorage.removeItem(key);
      } catch {
        // 存储不可用不影响已提交内容的显示。
      }
    },
    [key, baseline],
  );
  return {
    value,
    setValue,
    clear,
    restored,
    previous,
    restorePrevious: () => {
      if (!previous) return;
      setValue(previous.value);
      setPrevious(null);
      setRestored(true);
    },
  };
}

export function DraftNotice({ draft, disabled = false }: { draft: ReturnType<typeof useDraft>; disabled?: boolean }) {
  if (draft.previous && !disabled)
    return (
      <p className="text-xs leading-5 text-amber-800" role="status">
        找到{draft.previous.activity}中未发送的草稿，它不属于当前场次。
        <button type="button" className="ml-1 underline underline-offset-2" onClick={draft.restorePrevious}>
          恢复到输入框
        </button>
      </p>
    );
  return draft.restored ? (
    <p className="text-xs leading-5 text-slate-500" role="status">
      已恢复未发送的草稿，请确认内容后再发送。
    </p>
  ) : null;
}
