"use client";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "./api";
import { AdminFrame } from "./components/AdminFrame";
import { Tag } from "./components/Badge";
import { Icon } from "./components/Icon";
import { Pagination, usePagination } from "./components/Pagination";
import { Switch } from "./components/Switch";
import type { AdminUser, Meta } from "./types";

type Action = Parameters<typeof api.adminAction>[1];
type BulkAction = "delete" | "disable" | "enable";
const BULK_LABELS: Record<BulkAction, string> = { delete: "删除", disable: "停用", enable: "启用" };

interface Issued {
  username: string;
  password: string;
}

/**每行一个用户名。 */
function parseLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**内网多为 http 访问，navigator.clipboard 不可用时退回 execCommand。 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 退回下面的做法 */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok;
}

function formatTime(ts: number | null): string {
  if (!ts) return "从未登录";
  return new Date(ts * 1000).toLocaleString("zh-CN", { hour12: false });
}

function StatusBadge({ user }: { user: AdminUser }) {
  if (user.disabled) return <Tag>已停用</Tag>;
  if (user.must_change_password) return <Tag tone="warn">待改初始密码</Tag>;
  return <Tag tone="ok">正常</Tag>;
}

function IssuedPanel({ issued, onClose }: { issued: { title: string; rows: Issued[] }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const issuedPage = usePagination(issued.rows);
  const copyAll = () => {
    const loginUrl = `${window.location.origin}/login`;
    const lines = issued.rows.map((r) => `${r.username}\t${r.password}`);
    void copyText([`靶场地址：${loginUrl}`, "用户名\t初始密码", ...lines].join("\n")).then(setCopied);
  };
  return (
    <div className="card border-warn/30 bg-warn-soft p-4 mb-5" role="status">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[14px] font-semibold text-ink">{issued.title}</div>
          <div className="text-[12px] text-warn mt-0.5 leading-relaxed">
            密码只显示这一次，请保存并转交本人；可直接登录使用，也可自行修改密码。
          </div>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost btn-sm px-1.5" aria-label="关闭">
          <Icon name="x" size={14} />
        </button>
      </div>
      <table className="mt-3 w-full text-[12px]">
        <tbody>
          {issuedPage.items.map((r) => (
            <tr key={r.username} className="border-t border-warn/20">
              <td className="py-1.5 pr-3 font-mono text-ink">{r.username}</td>
              <td className="py-1.5 font-mono text-ink select-all">{r.password}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination {...issuedPage} label="初始密码" />
      <button type="button" onClick={copyAll} className="btn btn-sm mt-3">
        <Icon name={copied ? "check" : "file-text"} size={12} />
        {copied ? "已复制" : "复制登录地址与账号密码"}
      </button>
    </div>
  );
}

function RegistrationCard({ initial }: { initial: { enabled: boolean; invite_code: string } }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [code, setCode] = useState(initial.invite_code);
  const [savedCode, setSavedCode] = useState(initial.invite_code);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = () => {
    setSaving(true);
    api
      .setRegistration({ registration_enabled: !enabled })
      .then(() => {
        setEnabled(!enabled);
        setError("");
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setSaving(false));
  };

  const saveCode = () => {
    setSaving(true);
    api
      .setRegistration({ invite_code: code })
      .then(() => {
        setSavedCode(code.trim());
        setCode(code.trim());
        setError("");
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setSaving(false));
  };

  return (
    <details className="card group mt-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="flex-1 text-[14px] font-semibold text-ink">注册设置</span>
        <span className="text-[12px] text-muted">{enabled ? "自助注册已开放" : "自助注册已关闭"}</span>
        <Icon name="chevron-down" size={15} className="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-line p-5">
        <div className="flex items-center gap-3">
          <Switch checked={enabled} disabled={saving} label="允许自助注册" onClick={toggle} />
          <span className="text-[13px] text-ink">允许自助注册</span>
        </div>
        <label htmlFor="registration-code" className="mt-4 block text-[12px] text-ink-2">
          邀请码
        </label>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <input
            id="registration-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="留空则不需要"
            autoComplete="off"
            maxLength={64}
            disabled={saving}
            className="field h-9 max-w-[280px] font-mono"
          />
          <button type="button" onClick={saveCode} disabled={saving || code.trim() === savedCode} className="btn">
            保存邀请码
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[12px] text-danger">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}

function AnswerAccess({ initial }: { initial: boolean }) {
  const [visible, setVisible] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = async () => {
    setBusy(true);
    try {
      await api.setAnswersVisible(!visible);
      setVisible(!visible);
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card mt-4 p-5">
      <div className="flex gap-3 items-center">
        <Switch checked={visible} disabled={busy} label="通关后开放参考答案" onClick={toggle} />
        <span className="text-[13px]">通关后开放参考答案</span>
      </div>
      {error && (
        <p role="alert" className="text-danger text-[12px] mt-2">
          {error}
        </p>
      )}
    </div>
  );
}

export function AdminUsers({
  meta,
  selfId,
  registration,
  answersVisible,
}: {
  meta: Meta;
  selfId: number;
  registration: { enabled: boolean; invite_code: string };
  answersVisible: boolean;
}) {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [batch, setBatch] = useState("");
  const [asAdmin, setAsAdmin] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createErrors, setCreateErrors] = useState<string[]>([]);
  const [issued, setIssued] = useState<{ title: string; rows: Issued[] } | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number; username: string } | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; action: BulkAction } | null>(null);
  const [bulkResult, setBulkResult] = useState<{ message: string; errors: string[] } | null>(null);
  const usernameInput = useRef<HTMLInputElement>(null);
  const editingId = editing?.id;

  useEffect(() => {
    if (editingId !== undefined) {
      usernameInput.current?.focus();
      usernameInput.current?.select();
    }
  }, [editingId]);

  const reload = useCallback(() => {
    return api
      .adminUsers()
      .then((body) => {
        setUsers(body.users);
        setSelected((current) => new Set([...current].filter((id) => body.users.some((user) => user.id === id))));
        setLoadError(null);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const create = async () => {
    const entries = parseLines(batch);
    if (entries.length === 0 || creating || pending !== null) return;
    setCreating(true);
    setCreateErrors([]);
    const rows: Issued[] = [];
    const errors: string[] = [];
    const failed: string[] = [];
    for (const username of entries) {
      try {
        const r = await api.adminCreateUser(username, asAdmin);
        rows.push({ username: r.user.username, password: r.initial_password });
      } catch (e) {
        errors.push(`${username}：${errorText(e)}`);
        failed.push(username);
      }
    }
    if (rows.length > 0) setIssued({ title: `已创建 ${rows.length} 个用户`, rows });
    // 失败的行留在输入框里，改完可以直接再提交
    setBatch(failed.join("\n"));
    setCreateErrors(errors);
    if (failed.length === 0) setShowCreate(false);
    await reload();
    setCreating(false);
  };

  const act = (user: AdminUser, action: Action, confirmText?: string) => {
    if (pending !== null || creating) return;
    if (confirmText && !confirm(confirmText)) return;
    setPending(user.id);
    setRowError(null);
    api
      .adminAction(user.id, action)
      .then((r) => {
        if (r.initial_password) {
          setIssued({
            title: `已重置 ${user.username} 的密码`,
            rows: [{ username: user.username, password: r.initial_password }],
          });
        }
      })
      .catch((e) => setRowError(`${user.username}：${errorText(e)}`))
      .finally(async () => {
        await reload();
        setPending(null);
      });
  };

  const rename = async (user: AdminUser) => {
    if (!editing || editing.id !== user.id || pending !== null || creating) return;
    const username = editing.username.trim();
    if (!username || username === user.username) return;
    setPending(user.id);
    setRowError(null);
    try {
      const result = await api.adminRenameUser(user.id, username);
      setIssued((current) =>
        current
          ? {
              ...current,
              rows: current.rows.map((row) =>
                row.username === user.username ? { ...row, username: result.user.username } : row,
              ),
            }
          : null,
      );
      setEditing(null);
      await reload();
      if (user.id === selfId) router.refresh();
    } catch (e) {
      setRowError(`${user.username}：${errorText(e)}`);
    } finally {
      setPending(null);
    }
  };

  const remove = async (user: AdminUser) => {
    if (pending !== null || creating) return;
    if (
      !confirm(
        `删除 ${user.username}？该用户的账号、产品数据、学习进度和活动成绩将一并清除，活动的历史参与人数和演练次数保留。此操作不可撤销。`,
      )
    ) {
      return;
    }
    setPending(user.id);
    setRowError(null);
    try {
      await api.adminDeleteUser(user.id);
      setIssued((current) => {
        if (!current) return null;
        const rows = current.rows.filter((row) => row.username !== user.username);
        return rows.length > 0 ? { ...current, rows } : null;
      });
      if (expandedId === user.id) setExpandedId(null);
      await reload();
    } catch (e) {
      setRowError(`${user.username}：${errorText(e)}`);
    } finally {
      setPending(null);
    }
  };

  const runBulk = async (action: BulkAction) => {
    if (pending !== null || creating || !users) return;
    const targets = users.filter((user) => selected.has(user.id) && user.id !== selfId);
    if (!targets.length) return;
    const details =
      action === "delete"
        ? "账号、产品数据、学习进度和个人活动成绩会被清除，活动的历史参与人数和演练次数保留。删除不可撤销。"
        : action === "disable"
          ? "所选账号的登录会话将立即失效，历史数据保留。"
          : "所选账号将可以重新登录。";
    if (!confirm(`批量${BULK_LABELS[action]}所选的 ${targets.length} 个账号？\n${details}`)) return;
    setPending(0);
    setEditing(null);
    setExpandedId(null);
    setRowError(null);
    setBulkResult(null);
    setBulkProgress({ done: 0, total: targets.length, action });
    const failed = new Set<number>();
    const errors: string[] = [];
    const deletedNames = new Set<string>();
    try {
      for (const [index, user] of targets.entries()) {
        try {
          if (action === "delete") {
            await api.adminDeleteUser(user.id);
            deletedNames.add(user.username);
          } else await api.adminAction(user.id, action);
        } catch (error) {
          failed.add(user.id);
          errors.push(`${user.username}：${errorText(error)}`);
        }
        setBulkProgress({ done: index + 1, total: targets.length, action });
      }
      setIssued((current) => {
        if (!current) return null;
        const rows = current.rows.filter((row) => !deletedNames.has(row.username));
        return rows.length ? { ...current, rows } : null;
      });
      setSelected(failed);
      setBulkResult({
        message: `已${BULK_LABELS[action]} ${targets.length - failed.size} 个账号${failed.size ? `，${failed.size} 个失败，已保留勾选，可处理后重试` : ""}。`,
        errors,
      });
      await reload();
    } finally {
      setBulkProgress(null);
      setPending(null);
    }
  };

  const adminCount = users?.filter((u) => u.is_admin && !u.disabled).length ?? 0;
  const query = search.trim().toLowerCase();
  const visibleUsers = users?.filter((user) => user.username.toLowerCase().includes(query));
  const userPage = usePagination(visibleUsers ?? [], 20, query);
  const lineCount = parseLines(batch).length;
  const busy = pending !== null || creating;
  const selectable = userPage.items.filter(
    (user) => user.id !== selfId && !(user.is_admin && !user.disabled && adminCount <= 1),
  );
  const allSelected = selectable.length > 0 && selectable.every((user) => selected.has(user.id));
  const toggleSelected = (id: number, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  const linkBtn = "py-2 text-ink-2 hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed";
  const dangerBtn = "py-2 text-ink-2 hover:text-danger disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <AdminFrame
      active="users"
      meta={meta}
      title="用户管理"
      actions={
        <button
          type="button"
          className="btn-primary"
          aria-expanded={showCreate}
          aria-controls="create-users"
          disabled={busy}
          onClick={() => setShowCreate(!showCreate)}
        >
          <Icon name={showCreate ? "x" : "plus"} size={14} />
          {showCreate ? "收起" : "创建用户"}
        </button>
      }
    >
      {issued && <IssuedPanel issued={issued} onClose={() => setIssued(null)} />}

      {showCreate && (
        <section id="create-users" className="card p-5 mb-5">
          <label htmlFor="new-usernames" className="text-[14px] font-semibold text-ink">
            用户名 <span className="text-[12px] font-normal text-muted">每行一个</span>
          </label>
          <textarea
            id="new-usernames"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            rows={3}
            placeholder={"learner01\nlearner02"}
            disabled={busy}
            className="field mt-3 font-mono"
          />
          {createErrors.length > 0 && (
            <ul role="alert" className="mt-2 space-y-0.5 text-[12px] text-danger">
              {createErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-center justify-between gap-3">
            <label className="flex items-center gap-1.5 text-[13px] text-ink-2">
              <input type="checkbox" checked={asAdmin} disabled={busy} onChange={(e) => setAsAdmin(e.target.checked)} />
              设为管理员
            </label>
            <button type="button" onClick={create} disabled={busy || lineCount === 0} className="btn-primary">
              {creating ? "创建中…" : lineCount > 1 ? `创建 ${lineCount} 个用户` : "创建用户"}
            </button>
          </div>
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-[280px]">
            <Icon
              name="search"
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              aria-label="搜索用户名"
              placeholder="搜索用户名"
              value={search}
              disabled={busy}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelected(new Set());
              }}
              className="field h-9 pl-9"
            />
          </div>
          {users && (
            <div className="text-[12px] text-muted">
              {query ? `${visibleUsers?.length ?? 0} / ${users.length} 个用户` : `共 ${users.length} 个用户`}
            </div>
          )}
        </div>
        {selected.size > 0 && (
          <div className="px-5 py-3 border-b border-line bg-sunken/40 flex flex-wrap items-center gap-3 text-[13px]">
            <span className="mr-auto">已选择 {selected.size} 个账号</span>
            {(["enable", "disable", "delete"] as const).map((action) => (
              <button
                key={action}
                type="button"
                className={`btn btn-sm ${action === "delete" ? "text-danger" : ""}`}
                disabled={busy}
                onClick={() => void runBulk(action)}
              >
                批量{BULK_LABELS[action]}
              </button>
            ))}
            <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => setSelected(new Set())}>
              取消选择
            </button>
          </div>
        )}
        {bulkProgress && (
          <p role="status" className="px-5 py-3 text-[13px] border-b border-line">
            正在{BULK_LABELS[bulkProgress.action]}：{bulkProgress.done}/{bulkProgress.total}
          </p>
        )}
        {bulkResult && (
          <div role="status" className="px-5 py-3 text-[13px] border-b border-line">
            <p>{bulkResult.message}</p>
            {bulkResult.errors.length > 0 && (
              <ul className="mt-2 text-danger text-[12px] space-y-1">
                {bulkResult.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {rowError && (
          <div role="alert" className="px-5 py-2 text-[12px] text-danger border-b border-line">
            {rowError}
          </div>
        )}
        {loadError ? (
          <div className="px-5 py-8 text-center text-[13px] text-danger">{loadError}</div>
        ) : users === null ? (
          <div className="px-5 py-8 text-center text-[13px] text-muted">加载中…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-muted bg-sunken/60">
                  <th scope="col" className="pl-5 pr-1 py-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="全选当前页中的可操作账号"
                      checked={allSelected}
                      disabled={busy || selectable.length === 0}
                      ref={(node) => {
                        if (node) node.indeterminate = !allSelected && selectable.some((user) => selected.has(user.id));
                      }}
                      onChange={(event) =>
                        setSelected((current) => {
                          const next = new Set(current);
                          for (const user of selectable) {
                            if (event.target.checked) next.add(user.id);
                            else next.delete(user.id);
                          }
                          return next;
                        })
                      }
                    />
                  </th>
                  <th className="px-5 py-2 font-medium">用户名</th>
                  <th className="px-3 py-2 font-medium">状态</th>
                  <th className="px-3 py-2 font-medium">最近登录</th>
                  <th className="px-5 py-2 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers?.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-muted">
                      {query ? "没有匹配的用户" : "暂无用户"}
                    </td>
                  </tr>
                )}
                {userPage.items.map((u) => {
                  const self = u.id === selfId;
                  const lastAdmin = u.is_admin && !u.disabled && adminCount <= 1;
                  const isEditing = editing?.id === u.id;
                  const isExpanded = expandedId === u.id;
                  return (
                    <Fragment key={u.id}>
                      <tr className={`border-t border-line ${u.disabled ? "text-muted" : ""}`}>
                        <td className="pl-5 pr-1 py-2.5">
                          <input
                            type="checkbox"
                            aria-label={`选择 ${u.username}`}
                            checked={selected.has(u.id)}
                            disabled={busy || self || lastAdmin}
                            onChange={(event) => toggleSelected(u.id, event.target.checked)}
                          />
                        </td>
                        <td className="px-5 py-2.5">
                          {isEditing ? (
                            <form
                              id={`rename-user-${u.id}`}
                              onSubmit={(event) => {
                                event.preventDefault();
                                void rename(u);
                              }}
                            >
                              <input
                                ref={usernameInput}
                                aria-label="新用户名"
                                value={editing.username}
                                onChange={(event) => setEditing({ id: u.id, username: event.target.value })}
                                onKeyDown={(event) => {
                                  if (event.key === "Escape" && !busy) setEditing(null);
                                }}
                                required
                                minLength={2}
                                maxLength={32}
                                autoComplete="off"
                                disabled={busy}
                                className="field h-9 min-w-[160px] max-w-[220px] font-mono"
                              />
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className={`font-mono ${u.disabled ? "" : "text-ink font-medium"}`}>
                                {u.username}
                              </span>
                              {u.is_admin && <Tag tone="brand">管理员</Tag>}
                              {self && <span className="text-[11px] text-muted">（我）</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge user={u} />
                        </td>

                        <td className="px-3 py-2.5 text-[12px] text-muted whitespace-nowrap">
                          {formatTime(u.last_login_at)}
                        </td>
                        <td className="px-5 py-2.5">
                          <div className="flex items-center justify-end gap-3 text-[12px] whitespace-nowrap">
                            {isEditing ? (
                              <>
                                <button
                                  type="submit"
                                  form={`rename-user-${u.id}`}
                                  disabled={busy || !editing.username.trim() || editing.username.trim() === u.username}
                                  className="btn-primary btn-sm"
                                >
                                  {pending === u.id ? "保存中…" : "保存"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  className={linkBtn}
                                  onClick={() => setEditing(null)}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  className={linkBtn}
                                  onClick={() => {
                                    setEditing({ id: u.id, username: u.username });
                                    setExpandedId(null);
                                    setRowError(null);
                                  }}
                                >
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || self || lastAdmin}
                                  title={self ? "不能删除当前用户" : lastAdmin ? "需保留至少一位可用管理员" : undefined}
                                  className={dangerBtn}
                                  onClick={() => void remove(u)}
                                >
                                  删除
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-expanded={isExpanded}
                                  aria-controls={`user-actions-${u.id}`}
                                  className={`${linkBtn} flex items-center gap-1`}
                                  onClick={() => setExpandedId(isExpanded ? null : u.id)}
                                >
                                  {pending === u.id ? "处理中…" : "更多"}
                                  <Icon name={isExpanded ? "chevron-up" : "chevron-down"} size={12} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr id={`user-actions-${u.id}`} className="bg-sunken/50 border-t border-line">
                          <td colSpan={5} className="px-5 py-1.5">
                            <div className="flex flex-wrap items-center justify-end gap-x-5 text-[12px]">
                              <button
                                type="button"
                                disabled={busy}
                                className={linkBtn}
                                onClick={() =>
                                  act(
                                    u,
                                    "reset_password",
                                    `重置 ${u.username} 的密码？其当前登录会失效，并生成新的初始密码。`,
                                  )
                                }
                              >
                                重置密码
                              </button>
                              {!self && (
                                <button
                                  type="button"
                                  disabled={busy || lastAdmin}
                                  className={linkBtn}
                                  onClick={() =>
                                    u.is_admin
                                      ? act(u, "revoke_admin", `取消 ${u.username} 的管理员身份？`)
                                      : act(u, "grant_admin", `将 ${u.username} 设为管理员？`)
                                  }
                                >
                                  {u.is_admin ? "取消管理员" : "设为管理员"}
                                </button>
                              )}
                              {!self && (
                                <button
                                  type="button"
                                  disabled={busy || lastAdmin}
                                  className={u.disabled ? linkBtn : dangerBtn}
                                  onClick={() =>
                                    u.disabled
                                      ? act(u, "enable")
                                      : act(u, "disable", `停用 ${u.username}？其当前登录会立即失效。`)
                                  }
                                >
                                  {u.disabled ? "启用" : "停用"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...userPage} disabled={busy} label="用户" />
      </section>
      <RegistrationCard initial={registration} />
      <AnswerAccess initial={answersVisible} />
    </AdminFrame>
  );
}
