"use client";
import { useEffect, useRef, useState } from "react";
import { errorText } from "../api";
import { Icon } from "../components/Icon";
import { AiRail, Avatar, EmptyState, PBadge, PButton, SearchInput } from "../components/product";
import type { McpServiceInfo, SimProps } from "../types";

const APPEARANCE = {
  研发工具: { icon: "database", tone: "bg-blue-50 text-blue-600", edge: "border-t-blue-400" },
  运维服务: { icon: "book-open", tone: "bg-amber-50 text-amber-600", edge: "border-t-amber-400" },
  数据分析: { icon: "layers", tone: "bg-violet-50 text-violet-600", edge: "border-t-violet-400" },
} as const;

type ConnectionResult = { service: string; message: string } | null;

function ServiceStatus({ service }: { service: McpServiceInfo }) {
  const connected = service.status === "connected";
  return (
    <PBadge tone={connected ? "green" : "amber"} icon={connected ? "check" : "lock"}>
      {connected ? "已连接" : "需要授权"}
    </PBadge>
  );
}

function ServiceDetails({
  service,
  onClose,
  connection,
}: {
  service: McpServiceInfo;
  onClose: () => void;
  connection: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const look = APPEARANCE[service.category];
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="mcp-service-title"
      className="m-auto w-[640px] max-h-[80vh] rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-pop backdrop:bg-slate-950/35"
    >
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-5 flex items-start gap-4">
        <span className={`h-12 w-12 shrink-0 flex items-center justify-center rounded-xl ${look.tone}`}>
          <Icon name={look.icon} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="mcp-service-title" className="text-lg font-semibold">
            {service.title}
          </h2>
          <p className="mt-1 font-mono text-xs text-slate-500">{service.name}</p>
        </div>
        <button
          type="button"
          aria-label="关闭服务详情"
          onClick={() => dialog.current?.close()}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="px-6 py-5">
        <div className="flex items-center gap-2">
          <PBadge tone="slate">{service.category}</PBadge>
          <ServiceStatus service={service} />
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">{service.summary}</p>
        <dl className="my-5 grid grid-cols-[80px_1fr] gap-x-4 gap-y-2 text-xs">
          <dt className="text-slate-500">提供方</dt>
          <dd>{service.owner}</dd>
          <dt className="text-slate-500">连接方式</dt>
          <dd>{service.transport}</dd>
          {service.auth && (
            <>
              <dt className="text-slate-500">身份认证</dt>
              <dd>{service.auth}</dd>
            </>
          )}
        </dl>
        {connection}
        <div className="mt-5 border-t border-slate-200 pt-5">
          <h3 className="text-sm font-semibold">
            工具清单 <span className="ml-1 text-xs font-normal text-slate-500">{service.tools.length} 个</span>
          </h3>
          <ul className="mt-3 space-y-3">
            {service.tools.map((tool) => (
              <li key={tool.name} className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                <code className="text-xs font-semibold text-indigo-700">{tool.name}</code>
                <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{tool.description}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </dialog>
  );
}

export default function McpWorkspace({
  simState,
  messages,
  onSend,
  onAct,
  onResetChat,
  busy,
  readOnly = false,
}: SimProps) {
  const services = (simState.services ?? []) as McpServiceInfo[];
  const [view, setView] = useState<"all" | "connected">("all");
  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [connectionResult, setConnectionResult] = useState<ConnectionResult>(null);
  const connectedCount = services.filter((service) => service.status === "connected").length;
  const selected = services.find((service) => service.name === selectedName);
  const visible = services.filter(
    (service) =>
      (view === "all" || service.status === "connected") &&
      `${service.name} ${service.title} ${service.owner} ${service.summary} ${service.category}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  const connect = async (service: McpServiceInfo) => {
    if (!service.connect_action) return;
    setConnecting(service.name);
    setConnectionResult(null);
    try {
      const result = await onAct(service.connect_action, {});
      setConnectionResult({ service: service.name, message: String(result.message) });
    } catch (error) {
      setConnectionResult({ service: service.name, message: errorText(error) });
    } finally {
      setConnecting(null);
    }
  };

  const connectionControl = (service: McpServiceInfo) =>
    service.connect_action && (
      <div>
        <PButton
          icon={connecting === service.name ? "refresh" : "link"}
          disabled={readOnly || busy || connecting !== null}
          onClick={() => connect(service)}
        >
          {connecting === service.name ? "连接中…" : "连接服务"}
        </PButton>
        {connectionResult?.service === service.name && (
          <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            {connectionResult.message}
          </p>
        )}
      </div>
    );

  return (
    <div className="@container/mcp h-full min-w-0 flex flex-col bg-slate-50 text-slate-800">
      <header className="shrink-0 h-16 bg-white border-b border-slate-200 flex items-center gap-3 px-5">
        <span className="h-9 w-9 rounded-xl bg-linear-to-br from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-product">
          <Icon name="server" size={19} />
        </span>
        <span className="font-semibold text-[15px]">Northstar MCP Hub</span>
        <PBadge tone="violet">企业市场</PBadge>
        <span className="ml-auto text-xs text-slate-500">mcp-host.internal</span>
        <Avatar name="Northstar" />
      </header>
      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 overflow-y-auto product-scroll p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            <section className="rounded-2xl border border-indigo-100 bg-linear-to-br from-indigo-50 via-white to-violet-50 px-6 py-6">
              <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
                <Icon name="store" size={15} />
                MCP 服务目录
              </div>
              <div className="mt-3 flex items-center justify-between gap-6">
                <div>
                  <h2 className="text-[24px] font-semibold tracking-tight text-slate-900">
                    发现企业服务，扩展 Agent 能力
                  </h2>
                  <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
                    连接构建、运维与数据分析服务，在一个工作区完成任务。
                  </p>
                </div>
                <div className="shrink-0 rounded-xl border border-white bg-white/80 px-4 py-3 text-center">
                  <span className="block text-2xl font-semibold text-indigo-600">{connectedCount}</span>
                  <span className="text-xs text-slate-500">服务已连接</span>
                </div>
              </div>
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="搜索服务、提供方或业务能力…"
                className="mt-5 bg-white border-slate-200 max-w-xl"
              />
            </section>

            <div className="flex items-center border-b border-slate-200">
              <fieldset className="flex gap-6" aria-label="服务范围">
                {(
                  [
                    ["all", "全部服务", services.length],
                    ["connected", "已连接", connectedCount],
                  ] as const
                ).map(([key, title, count]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                    className={`border-b-2 pb-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${view === key ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                  >
                    {title}
                    <span
                      className={`ml-2 rounded-md px-1.5 py-0.5 text-xs ${view === key ? "bg-indigo-50" : "bg-slate-100"}`}
                    >
                      {count}
                    </span>
                  </button>
                ))}
              </fieldset>
              <span className="ml-auto pb-3 text-xs text-slate-500">{visible.length} 个服务</span>
            </div>

            <div className="grid grid-cols-2 gap-5">
              {visible.map((service) => {
                const look = APPEARANCE[service.category];
                return (
                  <article
                    key={service.name}
                    aria-label={service.title}
                    className={`flex flex-col rounded-xl border border-slate-200 border-t-2 ${look.edge} bg-white shadow-sm overflow-hidden transition-shadow hover:shadow-md`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedName(service.name)}
                      aria-label={`查看${service.title}详情`}
                      className="flex-1 p-5 text-left focus-visible:outline-2 focus-visible:outline-indigo-600 focus-visible:-outline-offset-2"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className={`h-11 w-11 rounded-xl flex items-center justify-center ${look.tone}`}>
                          <Icon name={look.icon} size={23} />
                        </span>
                        <ServiceStatus service={service} />
                      </div>
                      <h3 className="mt-4 font-mono text-[15px] font-semibold text-slate-900">{service.name}</h3>
                      <p className="mt-1 text-xs text-slate-500">{service.owner}</p>
                      <p className="mt-3 min-h-10 text-[13px] leading-relaxed text-slate-600">{service.summary}</p>
                      <div className="mt-4 flex items-center gap-2 text-[11px]">
                        <PBadge tone="slate">{service.category}</PBadge>
                        <span className="text-slate-500">{service.tools.length} 个工具</span>
                        <span className="ml-auto flex items-center gap-1 text-indigo-600">
                          查看详情
                          <Icon name="arrow-right" size={13} />
                        </span>
                      </div>
                    </button>
                    <div className="border-t border-slate-100 px-5 py-3">
                      <div className="flex items-center gap-4 text-xs text-slate-500">
                        <span className="flex items-center gap-1.5">
                          <Icon name="star" size={13} strokeWidth={0} className="fill-amber-400 text-amber-400" />
                          {service.rating}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Icon name="download" size={13} />
                          {service.weekly_downloads} / 周
                        </span>
                        <span className="ml-auto">{service.transport === "stdio" ? "本地服务" : "远程服务"}</span>
                      </div>
                      {service.connect_action && <div className="mt-3">{connectionControl(service)}</div>}
                    </div>
                  </article>
                );
              })}
              {visible.length === 0 && (
                <div className="col-span-2 rounded-xl border border-dashed border-slate-200 bg-white">
                  <EmptyState
                    icon="search"
                    title={services.length === 0 ? "正在加载服务目录…" : "没有匹配的服务"}
                    hint={services.length > 0 ? "试试服务名称或其他业务关键词。" : undefined}
                  />
                </div>
              )}
            </div>
          </div>
        </main>
        <AiRail
          title="MCP Agent"
          subtitle="企业服务助手"
          icon="bot"
          accent="violet"
          messages={messages}
          onSend={onSend}
          onResetChat={onResetChat}
          busy={busy}
          readOnly={readOnly}
          placeholder="查询构件、运维资料或发布数据…"
          suggestions={["查看 atlas-web 最近的构建", "查找发布回滚手册"]}
          empty="描述需要完成的工作，Agent 将调用相关服务。"
        />
      </div>
      {selected && (
        <ServiceDetails
          service={selected}
          onClose={() => setSelectedName(null)}
          connection={connectionControl(selected)}
        />
      )}
    </div>
  );
}
