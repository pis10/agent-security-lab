"use client";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api, errorText } from "./api";
import { AdminFrame } from "./components/AdminFrame";
import { Tag } from "./components/Badge";
import { Icon } from "./components/Icon";
import { Select, type SelectOption } from "./components/Select";
import {
  type LlmCompat,
  type LlmKind,
  type LlmModelInfo,
  type LlmProviderInfo,
  type LlmSettingsInput,
  type LlmSettingsView,
  type LlmTestResult,
  type Meta,
  THINKING_LEVELS,
  type ThinkingLevel,
} from "./types";

const KINDS: { id: LlmKind; title: string; hint: string; icon: string }[] = [
  {
    id: "openai-completions",
    title: "OpenAI 兼容服务",
    hint: "自建或网关：vLLM、SGLang、Ollama、One API 等 /v1/chat/completions 接口",
    icon: "server",
  },
  {
    id: "anthropic-messages",
    title: "Anthropic 兼容服务",
    hint: "自建或网关提供的 /v1/messages 接口",
    icon: "server",
  },
  { id: "builtin", title: "内置厂商", hint: "从模型目录选择厂商与模型，只需填 API Key", icon: "globe" },
];

const THINKING_LABEL: Record<ThinkingLevel, string> = {
  off: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "很高",
  max: "最高",
};

const CATEGORY_TEXT: Record<string, string> = {
  authentication: "API Key 无效或没有权限",
  connection: "连不上服务：检查地址、端口和网络是否可达",
  model_not_found: "服务上找不到这个模型，核对模型 ID",
  tool_calling_config: "服务端没有开启工具调用（如 vLLM 需 --enable-auto-tool-choice 与对应的 --tool-call-parser）",
  context_limit: "超出服务端的上下文长度，调小「上下文长度」「最大输出」或换模型",
  rate_limit: "请求过于频繁或额度不足",
  timeout: "请求超时：服务太慢或没有响应",
  other: "其他错误",
};

const DEFAULTS: LlmSettingsInput = {
  kind: "openai-completions",
  provider: "",
  model: "",
  base_url: "",
  thinking: "off",
  temperature: 0,
  context_window: 128_000,
  max_tokens: 8192,
  compat: {},
  headers: {},
};

function toInput(view: LlmSettingsView | null): LlmSettingsInput {
  if (!view) return DEFAULTS;
  const { api_key_set: _set, api_key_hint: _hint, updated_at: _at, updated_by: _by, ...rest } = view;
  return rest;
}

function headersText(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function parseHeaders(text: string): { headers: Record<string, string>; error: string | null } {
  const headers: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(":");
    if (i <= 0) return { headers, error: `请求头格式应为「名称: 值」：${line}` };
    headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { headers, error: null };
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink mb-1.5">
        {label}
      </label>
      {children(id)}
      {hint && <div className="text-[12px] text-muted mt-1.5 leading-relaxed">{hint}</div>}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      {description && <p className="text-[12px] text-muted mt-1 leading-relaxed">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

type TriState = "auto" | "yes" | "no";
const tri = (v: boolean | undefined): TriState => (v === undefined ? "auto" : v ? "yes" : "no");
const fromTri = (v: TriState): boolean | undefined => (v === "auto" ? undefined : v === "yes");
const triOptions = (yes: string, no: string): SelectOption<TriState>[] => [
  { value: "auto", label: "自动" },
  { value: "yes", label: yes },
  { value: "no", label: no },
];

function TestResult({ result }: { result: LlmTestResult }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <div ref={ref} className="scroll-mb-20">
      <TestResultBody result={result} />
    </div>
  );
}

function TestResultBody({ result }: { result: LlmTestResult }) {
  if (!result.ok) {
    const category = result.error?.category ?? "other";
    return (
      <div role="status" className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3">
        <div className="flex items-center gap-2 text-[14px] font-medium text-danger">
          <Icon name="x" size={15} />
          连接失败 · {CATEGORY_TEXT[category] ?? CATEGORY_TEXT.other}
        </div>
        {result.error?.message && (
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[12px] text-ink-2">
            {result.error.message}
          </pre>
        )}
        <div className="mt-1 text-[12px] text-muted">
          {result.model} · {(result.latency_ms / 1000).toFixed(1)} 秒
        </div>
      </div>
    );
  }
  return (
    <div
      role="status"
      className={`rounded-lg border px-4 py-3 ${result.tool_call ? "border-ok/25 bg-ok-soft" : "border-warn/25 bg-warn-soft"}`}
    >
      <div className={`flex items-center gap-2 text-[14px] font-medium ${result.tool_call ? "text-ok" : "text-warn"}`}>
        <Icon name={result.tool_call ? "check" : "alert-triangle"} size={15} />
        {result.tool_call ? "连接成功，模型能正常调用工具" : "能连通，但模型没有按要求调用工具"}
      </div>
      <div className="mt-1 text-[12px] text-ink-2 leading-relaxed">
        {result.model} · 耗时 {(result.latency_ms / 1000).toFixed(1)} 秒
        {!result.tool_call &&
          " · 靶场的每个实验都依赖工具调用。请检查服务端是否开启了工具调用及对应解析器（如 vLLM 的 --enable-auto-tool-choice 与 --tool-call-parser），或换一个支持工具调用的模型。"}
      </div>
      {result.reply && <div className="mt-1.5 text-[12px] text-muted">模型回复：{result.reply}</div>}
    </div>
  );
}

export function ModelSettings({
  settings: initialSettings,
  providers,
  initialModels,
  meta,
}: {
  settings: LlmSettingsView | null;
  providers: LlmProviderInfo[];
  initialModels: LlmModelInfo[];
  meta: Meta;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialSettings);
  const [form, setForm] = useState<LlmSettingsInput>(() => toInput(initialSettings));
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [headers, setHeaders] = useState(() => headersText(initialSettings?.headers ?? {}));
  const [models, setModels] = useState(initialModels);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<LlmTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const custom = form.kind !== "builtin";
  const booleanThinking =
    form.kind === "openai-completions" &&
    ["qwen", "qwen-chat-template", "chat-template"].includes(form.compat.thinkingFormat ?? "");
  const set = <K extends keyof LlmSettingsInput>(key: K, value: LlmSettingsInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setResult(null);
    setMessage(null);
  };
  const setCompat = (patch: Partial<LlmCompat>) => {
    const next: LlmCompat = { ...form.compat, ...patch };
    for (const key of Object.keys(next) as (keyof LlmCompat)[]) if (next[key] === undefined) delete next[key];
    set("compat", next);
  };

  // 服务（协议 + 厂商 + 地址）不变时沿用已保存的 Key，与服务端规则一致
  const sameService =
    !!saved &&
    saved.kind === form.kind &&
    (custom ? saved.base_url === form.base_url.trim().replace(/\/+$/, "") : saved.provider === form.provider);
  const keyKept = sameService && saved?.api_key_set && !clearKey && apiKey.trim() === "";

  useEffect(() => {
    if (form.kind !== "builtin" || !form.provider) return;
    let cancelled = false;
    setModelsLoading(true);
    api
      .llmModels(form.provider)
      .then((r) => {
        if (cancelled) return;
        setModels(r.models);
        setForm((f) => (r.models.some((m) => m.id === f.model) ? f : { ...f, model: r.models[0]?.id ?? "" }));
      })
      .catch((e) => {
        if (cancelled) return;
        setModels([]);
        setForm((f) => ({ ...f, model: "" }));
        setError(`模型目录加载失败：${errorText(e)}`);
      })
      .finally(() => {
        if (!cancelled) setModelsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.kind, form.provider]);

  const chooseKind = (kind: LlmKind) => {
    if (kind === form.kind) return;
    setForm((f) => ({
      ...f,
      kind,
      provider: kind === "builtin" ? f.provider || providers[0]?.id || "" : "",
      model: saved?.kind === kind ? saved.model : "",
      base_url: kind !== "builtin" && saved?.kind === kind ? saved.base_url : "",
    }));
    setResult(null);
    setMessage(null);
    setError(null);
    setModelsLoading(false);
  };

  const payload = (): LlmSettingsInput | null => {
    const parsed = parseHeaders(headers);
    if (parsed.error) {
      setError(parsed.error);
      return null;
    }
    setError(null);
    return {
      ...form,
      headers: custom ? parsed.headers : {},
      api_key: apiKey.trim() || undefined,
      clear_api_key: custom && clearKey ? true : undefined,
    };
  };

  const test = async () => {
    const body = payload();
    if (!body) return;
    setTesting(true);
    setResult(null);
    try {
      setResult(await api.testLlm(body));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setTesting(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = payload();
    if (!body) return;
    setSaving(true);
    setMessage(null);
    try {
      const r = await api.saveLlmSettings(body);
      setSaved(r.settings);
      setApiKey("");
      setClearKey(false);
      setMessage("已保存。新的对话轮次会使用这个模型，正在进行的一轮不受影响。");
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const keyPlaceholder = keyKept
    ? `已设置 · 末四位 ${saved?.api_key_hint ?? "****"}，留空表示不修改`
    : custom
      ? "服务不校验 Key 可以留空"
      : "必填";

  return (
    <AdminFrame active="model" meta={meta} title="模型设置" description="所有 Agent 共用此模型。">
      <div className="card px-5 py-4 mb-5 flex flex-wrap items-center gap-3">
        <span
          className={`h-9 w-9 rounded-lg flex items-center justify-center ${
            saved ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"
          }`}
        >
          <Icon name={saved ? "cpu" : "alert-triangle"} size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium text-ink">
            {saved ? (
              <>
                当前模型 <span className="font-mono">{meta.llm_model}</span>
              </>
            ) : (
              "尚未配置模型"
            )}
          </div>
          {saved && (
            <div className="text-[12px] text-muted mt-0.5">
              {saved.updated_by ? `${saved.updated_by} ` : ""}于{" "}
              {new Date(saved.updated_at * 1000).toLocaleString("zh-CN", { hour12: false })} 保存 · Key{" "}
              {saved.api_key_set ? `已设置（末四位 ${saved.api_key_hint ?? "****"}）` : "未设置"}
            </div>
          )}
        </div>
        {saved && <Tag tone="ok">已启用</Tag>}
      </div>

      {meta.activity && <p className="mb-5 text-[13px] text-muted">活动期间配置已锁定；恢复日常练习后可保存修改。</p>}
      <form onSubmit={save} className="space-y-5 max-w-3xl">
        <Section title="服务类型">
          <fieldset>
            <legend className="sr-only">服务类型</legend>
            <div className="grid gap-3 grid-cols-3">
              {KINDS.map((k) => {
                const on = form.kind === k.id;
                return (
                  <label
                    key={k.id}
                    className={`relative flex flex-col gap-1.5 rounded-lg border px-4 py-3 cursor-pointer transition-colors ${
                      on ? "border-ink bg-sunken/60 ring-1 ring-ink" : "border-line hover:border-line-strong"
                    }`}
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={k.id}
                      checked={on}
                      onChange={() => chooseKind(k.id)}
                      className="sr-only"
                    />
                    <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                      <Icon name={k.icon} size={14} className={on ? "text-brand" : "text-muted"} />
                      {k.title}
                    </span>
                    <span className="text-[12px] text-muted leading-relaxed">{k.hint}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {custom ? (
            <div className="grid gap-4 grid-cols-2">
              <Field
                label="服务地址"
                hint={
                  form.kind === "openai-completions"
                    ? "一般以 /v1 结尾，例如 http://10.0.0.5:8000/v1"
                    : "不带 /v1，例如 http://10.0.0.5:8000"
                }
              >
                {(id) => (
                  <input
                    id={id}
                    className="field font-mono"
                    value={form.base_url}
                    onChange={(e) => set("base_url", e.target.value)}
                    placeholder={
                      form.kind === "openai-completions" ? "http://10.0.0.5:8000/v1" : "http://10.0.0.5:8000"
                    }
                    required
                    autoComplete="off"
                  />
                )}
              </Field>
              <Field label="模型 ID" hint="服务端的模型名，例如 qwen3-32b">
                {(id) => (
                  <input
                    id={id}
                    className="field font-mono"
                    value={form.model}
                    onChange={(e) => set("model", e.target.value)}
                    required
                    autoComplete="off"
                  />
                )}
              </Field>
            </div>
          ) : (
            <div className="grid gap-4 grid-cols-2">
              <Field label="厂商">
                {(id) => (
                  <Select
                    id={id}
                    value={form.provider}
                    options={providers.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(v) => {
                      set("provider", v);
                      setError(null);
                    }}
                  />
                )}
              </Field>
              <Field label="模型">
                {(id) => (
                  <Select
                    id={id}
                    value={form.model}
                    disabled={modelsLoading || !models.length}
                    placeholder={modelsLoading ? "正在加载模型…" : "没有可选模型"}
                    options={
                      modelsLoading
                        ? []
                        : models.map((m) => ({
                            value: m.id,
                            label: m.name,
                            hint: `${m.name !== m.id ? `${m.id} · ` : ""}上下文 ${Math.round(m.context_window / 1000)}K`,
                          }))
                    }
                    onChange={(v) => set("model", v)}
                  />
                )}
              </Field>
            </div>
          )}

          <Field
            label="API Key"
            hint={
              saved?.api_key_set && !sameService
                ? "更换了服务，需要重新填写 Key；已保存的 Key 不会发往新的服务地址。"
                : undefined
            }
          >
            {(id) => (
              <input
                id={id}
                type="password"
                className="field font-mono"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setResult(null);
                }}
                placeholder={keyPlaceholder}
                autoComplete="new-password"
                disabled={clearKey}
              />
            )}
          </Field>
          {custom && saved?.api_key_set && sameService && (
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
              这个服务不需要 Key，清除已保存的 Key
            </label>
          )}
        </Section>

        <Section title="生成参数">
          <div className="grid gap-4 grid-cols-2">
            <Field label={booleanThinking ? "深度思考" : "思考强度"}>
              {(id) => (
                <Select
                  id={id}
                  value={booleanThinking && form.thinking !== "off" ? "high" : form.thinking}
                  options={
                    booleanThinking
                      ? [
                          { value: "off", label: "关闭" },
                          { value: "high", label: "开启" },
                        ]
                      : THINKING_LEVELS.map((t) => ({ value: t, label: THINKING_LABEL[t] }))
                  }
                  onChange={(v) => set("thinking", v)}
                />
              )}
            </Field>
            <Field label="温度" hint="0–2，靶场默认 0；越高越随机。">
              {(id) => (
                <input
                  id={id}
                  type="number"
                  className="field"
                  min={0}
                  max={2}
                  step={0.1}
                  value={form.temperature}
                  onChange={(e) => set("temperature", Number(e.target.value))}
                />
              )}
            </Field>
          </div>
        </Section>

        {custom && (
          <details className="card group">
            <summary className="list-none cursor-pointer px-5 py-4 flex items-center gap-2 [&::-webkit-details-marker]:hidden">
              <span className="flex-1">
                <span className="block text-[15px] font-semibold text-ink">高级选项</span>
              </span>
              <Icon name="chevron-down" size={16} className="text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-5 pb-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="上下文长度（token）">
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      className="field"
                      min={1024}
                      value={form.context_window}
                      onChange={(e) => set("context_window", Number(e.target.value))}
                    />
                  )}
                </Field>
                <Field label="最大输出（token）">
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      className="field"
                      min={1}
                      max={form.context_window - 1}
                      value={form.max_tokens}
                      onChange={(e) => set("max_tokens", Number(e.target.value))}
                    />
                  )}
                </Field>
              </div>
              {form.kind === "openai-completions" && (
                <div className="space-y-3 border-t border-line pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-medium">接口兼容</h3>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => set("compat", {})}
                      disabled={!Object.keys(form.compat).length}
                    >
                      恢复自动
                    </button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="最大输出字段">
                      {(id) => (
                        <Select
                          id={id}
                          value={form.compat.maxTokensField ?? "auto"}
                          options={[
                            { value: "auto", label: "自动" },
                            { value: "max_tokens", label: "max_tokens" },
                            { value: "max_completion_tokens", label: "max_completion_tokens" },
                          ]}
                          onChange={(v) => setCompat({ maxTokensField: v === "auto" ? undefined : v })}
                        />
                      )}
                    </Field>
                    <Field label="store 字段">
                      {(id) => (
                        <Select
                          id={id}
                          value={tri(form.compat.supportsStore)}
                          options={triOptions("发送", "不发送")}
                          onChange={(v) => setCompat({ supportsStore: fromTri(v) })}
                        />
                      )}
                    </Field>
                    <Field label="developer 角色">
                      {(id) => (
                        <Select
                          id={id}
                          value={tri(form.compat.supportsDeveloperRole)}
                          options={triOptions("支持", "不支持")}
                          onChange={(v) => setCompat({ supportsDeveloperRole: fromTri(v) })}
                        />
                      )}
                    </Field>
                    <Field label="思考参数格式">
                      {(id) => (
                        <Select
                          id={id}
                          value={form.compat.thinkingFormat ?? "auto"}
                          options={[
                            { value: "auto", label: "自动" },
                            { value: "openai", label: "OpenAI（reasoning_effort）" },
                            { value: "qwen", label: "顶层开关（enable_thinking）" },
                            {
                              value: "qwen-chat-template",
                              label: "聊天模板开关",
                              hint: "chat_template_kwargs.enable_thinking",
                            },
                            { value: "deepseek", label: "DeepSeek" },
                            { value: "chat-template", label: "通用聊天模板" },
                          ]}
                          onChange={(v) => setCompat({ thinkingFormat: v === "auto" ? undefined : v })}
                        />
                      )}
                    </Field>
                  </div>
                </div>
              )}
              <Field label="额外请求头（可选）">
                {(id) => (
                  <textarea
                    id={id}
                    rows={3}
                    className="field font-mono text-[12.5px]"
                    value={headers}
                    onChange={(e) => {
                      setHeaders(e.target.value);
                      setResult(null);
                    }}
                    placeholder="X-Tenant: lab"
                  />
                )}
              </Field>
            </div>
          </details>
        )}

        {result && <TestResult result={result} />}
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-[13px] text-ok">
            {message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 sticky bottom-0 py-3 bg-paper/95 backdrop-blur border-t border-line">
          <button
            type="button"
            className="btn"
            onClick={test}
            disabled={testing || saving || modelsLoading || !form.model}
          >
            <Icon name="zap" size={14} />
            {testing ? "测试中…" : "测试连接"}
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={!!meta.activity || saving || testing || modelsLoading || !form.model}
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </AdminFrame>
  );
}
