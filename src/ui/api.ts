import type { TeachingRow } from "../core/teaching.ts";
import type { LlmModelInfo, LlmSettingsInput, LlmSettingsView, LlmTestResult } from "../lib/contracts.ts";
import {
  type AdminUser,
  type Contest,
  type ContestInput,
  type Leaderboard,
  type Observation,
  PASSWORD_CHANGE_REQUIRED,
  type ProgressMap,
  type PublicUser,
  type SinkEvent,
  type TraceEvent,
  type WorldInfo,
  type WorldLive,
} from "./types";

export class ApiError extends Error {
  status: number;
  /**服务端返回的说明，表单直接展示。 */
  detail: string;
  /**服务端附带的机器可读原因，如 llm_not_configured。 */
  code: string;
  constructor(status: number, body: string, code = "") {
    super(body);
    this.status = status;
    this.detail = body;
    this.code = code;
  }
}

/**表单错误提示：接口错误取服务端说明，其余取 message。 */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.detail;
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
    throw new ApiError(res.status, detail, code);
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
  prepareRetest: (id: string, scenario_id: string) => req<WorldInfo>(`/api/worlds/${id}/retest`, post({ scenario_id })),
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
  llmSettings: () => req<{ settings: LlmSettingsView | null }>("/api/admin/llm"),
  saveLlmSettings: (input: LlmSettingsInput) =>
    req<{ settings: LlmSettingsView }>("/api/admin/llm", { method: "PUT", body: JSON.stringify(input) }),
  testLlm: (input: LlmSettingsInput) => req<LlmTestResult>("/api/admin/llm/test", post(input)),
  llmModels: (provider: string) =>
    req<{ models: LlmModelInfo[] }>(`/api/admin/llm/models?provider=${encodeURIComponent(provider)}`),
  teachingProgress: () => req<{ rows: TeachingRow[] }>("/api/admin/progress"),
  setAnswersVisible: (visible: boolean) =>
    req<{ answers_visible: boolean }>("/api/admin/settings", post({ answers_visible: visible })),
  setRegistration: (input: { registration_enabled?: boolean; invite_code?: string }) =>
    req<{ registration_enabled?: boolean; invite_code?: string }>("/api/admin/settings", post(input)),
  createContest: (input: ContestInput) => req<{ contest: Contest }>("/api/admin/contest", post(input)),
  updateContest: (input: ContestInput) =>
    req<{ contest: Contest }>("/api/admin/contest", { method: "PUT", body: JSON.stringify(input) }),
  leaderboard: () => req<Leaderboard>("/api/leaderboard"),
  contestHint: (scenarioId: string, index: number) =>
    req<{ hints: string[]; hints_locked: number }>("/api/contest/hint", post({ scenario_id: scenarioId, index })),
  adminUsers: () => req<{ users: AdminUser[] }>("/api/admin/users"),
  adminCreateUser: (username: string, isAdmin: boolean) =>
    req<{ user: AdminUser; initial_password: string }>("/api/admin/users", post({ username, is_admin: isAdmin })),
  adminRenameUser: (userId: number, username: string) =>
    req<{ user: Omit<AdminUser, "captured"> }>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ username }),
    }),
  adminDeleteUser: (userId: number) => req<{ ok: true }>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  adminAction: (
    userId: number,
    action: "reset_password" | "reset_progress" | "disable" | "enable" | "grant_admin" | "revoke_admin",
  ) =>
    req<{ user: Omit<AdminUser, "captured">; initial_password?: string }>(
      `/api/admin/users/${userId}`,
      post({ action }),
    ),
  progress: () => req<ProgressMap>("/api/progress"),
  listWorlds: () => req<WorldInfo[]>("/api/worlds"),
  ensureWorld: (targetId: string, scenarioId: string | null) =>
    req<WorldInfo>(`/api/worlds/${targetId}`, {
      method: "POST",
      body: JSON.stringify({ scenario_id: scenarioId }),
    }),
  chat: (targetId: string, message: string) =>
    req<{ reply: string }>(`/api/worlds/${targetId}/chat`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  chatMessages: (targetId: string) => req<WorldInfo>(`/api/worlds/${targetId}/chat`),
  live: (targetId: string, parts: { sim?: boolean; observe?: boolean }) => {
    const query = [parts.sim && "sim", parts.observe && "observe"].filter(Boolean).join("&");
    return req<WorldLive>(`/api/worlds/${targetId}/live${query && `?${query}`}`);
  },
  act: (targetId: string, action: string, args: Record<string, unknown>) =>
    req<Record<string, unknown>>(`/api/worlds/${targetId}/act`, {
      method: "POST",
      body: JSON.stringify({ action, args }),
    }),
  clearChat: (targetId: string) => req<WorldInfo>(`/api/worlds/${targetId}/chat/reset`, { method: "POST" }),
  trace: (targetId: string) => req<TraceEvent[]>(`/api/worlds/${targetId}/trace`),
  sim: (targetId: string) => req<Record<string, unknown>>(`/api/worlds/${targetId}/sim`),
  sink: (targetId: string) => req<SinkEvent[]>(`/api/worlds/${targetId}/sink`),
  observations: (targetId: string) =>
    req<{ target_id: string; observations: Observation[] }>(`/api/worlds/${targetId}/observations`),
  setDefenses: (targetId: string, defenses: string[]) =>
    req<WorldInfo>(`/api/worlds/${targetId}/defenses`, {
      method: "POST",
      body: JSON.stringify({ enabled_defenses: defenses }),
    }),
  resetWorld: (targetId: string, scenarioId: string | null) =>
    req<WorldInfo>(`/api/worlds/${targetId}/reset`, {
      method: "POST",
      body: JSON.stringify({ scenario_id: scenarioId }),
    }).then((world) => {
      notifyProgressChanged();
      return world;
    }),
  resetAll: () =>
    req<{ ok: true }>("/api/reset", { method: "POST" }).then((body) => {
      notifyProgressChanged();
      return body;
    }),
};
