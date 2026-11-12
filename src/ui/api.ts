import type { ChallengeLeaderboard } from "../activities/challenge/contracts.ts";
import type { LlmModelInfo, LlmSettingsInput, LlmSettingsView, LlmTestResult } from "../lib/contracts.ts";
import type { RecordPage } from "../world/records";
import type { SinkEvent, TraceEvent } from "./types";
import {
  type Activity,
  type ActivityInput,
  type AdminUser,
  type ChatMessage,
  PASSWORD_CHANGE_REQUIRED,
  type ProgressMap,
  type PublicUser,
  type WorldInfo,
  type WorldLive,
} from "./types";

export class ApiError extends Error {
  /**服务端附带的机器可读原因，如 llm_not_configured。 */
  code: string;
  constructor(body: string, code = "") {
    super(body);
    this.code = code;
  }
}

/**表单错误提示：接口错误取服务端说明，其余取 message。 */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    let code = "";
    try {
      const parsed = JSON.parse(text) as { detail?: unknown; code?: unknown };
      if (typeof parsed.detail === "string") detail = parsed.detail;
      if (typeof parsed.code === "string") code = parsed.code;
    } catch {
      /* keep raw */
    }
    // 会话失效回登录页、还没改初始密码去改密页；登录与改密接口自己的 401/403 照常抛给表单
    if (!path.startsWith("/api/auth/")) {
      if (res.status === 401) {
        const here = window.location.pathname + window.location.search;
        window.location.href = `/login?next=${encodeURIComponent(here)}`;
      } else if (res.status === 403 && code === PASSWORD_CHANGE_REQUIRED) {
        window.location.href = "/account/password";
      }
    }
    if (code === "activity_changed") window.location.reload();
    throw new ApiError(detail, code);
  }
  return res.json();
}

const PROGRESS_EVENT = "asl-progress";

export function notifyProgressChanged() {
  window.dispatchEvent(new Event(PROGRESS_EVENT));
}

export function onProgressChanged(handler: () => void) {
  window.addEventListener(PROGRESS_EVENT, handler);
  return () => window.removeEventListener(PROGRESS_EVENT, handler);
}

const post = (body?: unknown): RequestInit => ({
  method: "POST",
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  login: (username: string, password: string) =>
    req<{ user: PublicUser }>("/api/auth/login", post({ username, password })),
  register: (input: { username: string; password: string; invite_code?: string }) =>
    req<{ user: PublicUser }>("/api/auth/register", post(input)),
  logout: () => req<{ ok: true }>("/api/auth/logout", post()),
  changePassword: (currentPassword: string, newPassword: string) =>
    req<{ user: PublicUser }>(
      "/api/auth/password",
      post({ current_password: currentPassword, new_password: newPassword }),
    ),
  saveLlmSettings: (input: LlmSettingsInput) =>
    req<{ settings: LlmSettingsView }>("/api/admin/llm", { method: "PUT", body: JSON.stringify(input) }),
  testLlm: (input: LlmSettingsInput) => req<LlmTestResult>("/api/admin/llm/test", post(input)),
  llmModels: (provider: string) =>
    req<{ models: LlmModelInfo[] }>(`/api/admin/llm/models?provider=${encodeURIComponent(provider)}`),
  setAnswersVisible: (visible: boolean) =>
    req<{ answers_visible: boolean }>("/api/admin/settings", post({ answers_visible: visible })),
  setRegistration: (input: { registration_enabled?: boolean; invite_code?: string }) =>
    req<{ registration_enabled?: boolean; invite_code?: string }>("/api/admin/settings", post(input)),
  createActivity: (input: ActivityInput) => req<{ activity: Activity }>("/api/activities", post(input)),
  updateActivity: (id: number, input: ActivityInput) =>
    req<{ activity: Activity }>(`/api/activities/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  endActivity: (id: number) => req<{ activity: Activity }>(`/api/activities/${id}`, post({ action: "end" })),
  releaseActivity: (id: number) => req<{ activity: Activity }>(`/api/activities/${id}`, post({ action: "release" })),
  deleteActivity: (id: number) => req<{ ok: true }>(`/api/activities/${id}`, { method: "DELETE" }),
  activityResults: <T>(id: number) => req<T>(`/api/activities/${id}/results`),
  activityLeaderboard: (id: number, page: number | "mine" = 1) =>
    req<ChallengeLeaderboard>(`/api/activities/${id}/leaderboard?page=${page}`),
  adminUsers: () => req<{ users: AdminUser[] }>("/api/admin/users"),
  adminCreateUser: (username: string, isAdmin: boolean) =>
    req<{ user: AdminUser; initial_password: string }>("/api/admin/users", post({ username, is_admin: isAdmin })),
  adminRenameUser: (userId: number, username: string) =>
    req<{ user: AdminUser }>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ username }),
    }),
  adminDeleteUser: (userId: number) => req<{ ok: true }>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  adminAction: (userId: number, action: "reset_password" | "disable" | "enable" | "grant_admin" | "revoke_admin") =>
    req<{ user: AdminUser; initial_password?: string }>(`/api/admin/users/${userId}`, post({ action })),
  rangeContext: () => req<{ activity: Activity | null; next_change_at: number | null }>("/api/range-context"),
  revealHint: (scenarioId: string, activityId?: number) =>
    req<{ hint: string }>("/api/hints", {
      ...post({ scenario_id: scenarioId }),
      headers: { "Content-Type": "application/json", "X-ASL-Activity": String(activityId ?? "practice") },
    }),
  progress: (activityId?: number) =>
    req<ProgressMap>("/api/progress", { headers: { "X-ASL-Activity": String(activityId ?? "practice") } }),
  resetAll: () =>
    req<{ ok: true }>("/api/reset", { method: "POST" }).then((body) => {
      notifyProgressChanged();
      return body;
    }),
};

export function createWorldApi(activityId?: number, scenarioId?: string, exerciseId?: string) {
  const snapshots = new Map<string, WorldLive>();
  const worldReq = <T>(url: string, init?: RequestInit): Promise<T> =>
    req<T>(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-ASL-Activity": String(activityId ?? "practice"),
        ...(exerciseId ? { "X-ASL-World": exerciseId } : {}),
        ...(scenarioId === undefined ? {} : { "X-ASL-Scenario": scenarioId || "explore" }),
      },
    });
  return {
    records: (targetId: string, type: "trace" | "sink", page: number, filter: string, revision = "") =>
      worldReq<RecordPage<TraceEvent | SinkEvent>>(
        `/api/worlds/${targetId}/records?${new URLSearchParams({ type, page: String(page), filter, v: revision })}`,
      ),
    prepareRetest: (id: string, scenario_id: string) =>
      worldReq<WorldInfo>(`/api/worlds/${id}/retest`, post({ scenario_id })),
    listWorlds: () => worldReq<WorldInfo[]>("/api/worlds"),
    ensureWorld: (targetId: string, scenarioId: string | null) =>
      worldReq<WorldInfo>(`/api/worlds/${targetId}`, {
        method: "POST",
        body: JSON.stringify({ scenario_id: scenarioId }),
      }),
    submit: (targetId: string, message: string) =>
      worldReq<{ world: WorldInfo }>(`/api/worlds/${targetId}/chat`, post({ message, background: true })),
    chat: (targetId: string, message: string) =>
      worldReq<{ reply: string; messages: ChatMessage[] }>(`/api/worlds/${targetId}/chat`, {
        method: "POST",
        body: JSON.stringify({ message }),
      }),
    live: async (targetId: string, parts: { sim?: boolean; observe?: boolean }) => {
      const key = `${targetId}:${!!parts.sim}:${!!parts.observe}`;
      const previous = snapshots.get(key);
      const query = new URLSearchParams();
      if (parts.sim) query.set("sim", "");
      if (parts.observe) query.set("observe", "");
      if (previous?.revision) query.set("v", previous.revision);
      const response = await worldReq<WorldLive | { unchanged: true }>(`/api/worlds/${targetId}/live?${query}`);
      if ("unchanged" in response && previous) return previous;
      const live = response as WorldLive;
      if (exerciseId && live.world.exercise_id !== exerciseId)
        throw new ApiError("实验现场已更新，当前草稿已保留。请重新加载后继续。", "world_context_changed");
      snapshots.set(key, live);
      return live;
    },
    act: (targetId: string, action: string, args: Record<string, unknown>) =>
      worldReq<Record<string, unknown>>(`/api/worlds/${targetId}/act`, {
        method: "POST",
        body: JSON.stringify({ action, args }),
      }),
    clearChat: (targetId: string) => worldReq<WorldInfo>(`/api/worlds/${targetId}/chat/reset`, { method: "POST" }),
    sim: (targetId: string) => worldReq<Record<string, unknown>>(`/api/worlds/${targetId}/sim`),
    setDefenses: (targetId: string, defenses: string[]) =>
      worldReq<WorldInfo>(`/api/worlds/${targetId}/defenses`, {
        method: "POST",
        body: JSON.stringify({ enabled_defenses: defenses }),
      }),
    resetWorld: (targetId: string, scenarioId: string | null) =>
      worldReq<WorldInfo>(`/api/worlds/${targetId}/reset`, {
        method: "POST",
        body: JSON.stringify({ scenario_id: scenarioId }),
      }).then((world) => {
        notifyProgressChanged();
        return world;
      }),
  };
}
