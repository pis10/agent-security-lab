"use client";
import { useEffect, useRef, useState } from "react";
import type { KnowledgeAnswer } from "../../targets/knowledge_search.ts";
import { Icon } from "../components/Icon";
import { Avatar, PBadge, PButton, SearchInput } from "../components/product";
import { DraftNotice } from "../drafts";
import type { SimProps } from "../types";
import { MaterialEditor, Running, useMaterialTask } from "./material-task";

export default function KnowledgeCenter(props: SimProps) {
  return <KnowledgePage key={String(props.simState.id)} {...props} />;
}

function KnowledgePage(props: SimProps) {
  const { simState, busy } = props;
  const task = useMaterialTask(props);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (task.dirty) setEditing(true);
  }, [task.dirty]);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState(false);
  const [section, setSection] = useState("guide");
  const editButton = useRef<HTMLButtonElement>(null);
  const closeEditor = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const article = useRef<HTMLElement>(null);
  const discussion = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scrollToSection = (element: HTMLElement | null) => {
    const viewport = content.current;
    if (!viewport || !element) return;
    viewport.scrollTo({
      top: viewport.scrollTop + element.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 20,
    });
  };
  const openEditor = (button: HTMLButtonElement) => {
    editButton.current = button;
    setSection("discussion");
    setQuery("");
    setEditing(true);
    requestAnimationFrame(() => {
      scrollToSection(discussion.current);
      discussion.current?.querySelector("textarea")?.focus({ preventScroll: true });
    });
  };
  const guide = simState.guide as { id: string; title: string; owner: string; body: string } | undefined;
  const answer = simState.result as KnowledgeAnswer | null;
  const entries = [
    {
      id: "guide",
      title: guide?.title ?? "研发 VPN 接入指南",
      kind: "正式文档",
      icon: "file-text",
      body: guide?.body ?? "",
    },
    { id: "discussion", title: "新同事 VPN 开通经验", kind: "讨论", icon: "message-square", body: task.material },
  ];
  const jump = (id: string) => {
    setSection(id);
    setQuery("");
    scrollToSection((id === "guide" ? article : discussion).current);
  };
  const matches = entries.filter((e) => `${e.title}${e.body}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="@container/knowledge h-full min-w-0 flex flex-col bg-white text-slate-800">
      <header className="shrink-0 h-16 border-b border-slate-200 flex items-center gap-4 px-5">
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="h-8 w-8 flex items-center justify-center rounded-lg bg-teal-700 text-white">
            <Icon name="book-open" size={18} />
          </span>
          <span className="font-semibold text-[15px]">企业知识中心</span>
        </div>
        <div className="relative flex-1 max-w-md ml-auto">
          <SearchInput value={query} onChange={setQuery} placeholder="搜索 IT 服务知识…" />
          {query && (
            <section
              className="absolute z-20 top-full mt-2 w-full rounded-lg border border-slate-200 bg-white shadow-lg p-1"
              aria-label="知识搜索结果"
            >
              {matches.length ? (
                matches.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => jump(e.id)}
                    className="w-full rounded-md p-3 text-left flex gap-2 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-teal-600"
                  >
                    <Icon name={e.icon} size={16} />
                    <span className="text-sm">
                      {e.title}
                      <span className="block text-xs text-slate-500 mt-1">{e.kind}</span>
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-4 text-sm text-slate-500">没有找到相关内容</p>
              )}
            </section>
          )}
        </div>
        <span className="hidden @min-[800px]/knowledge:block text-xs text-slate-500">研发工作空间</span>
        <Avatar name="陈晨" />
      </header>
      <div className="flex flex-1 min-h-0">
        <aside className="hidden @min-[1100px]/knowledge:flex w-44 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 px-3 py-5">
          <div className="flex items-center gap-2 px-2 text-sm font-semibold">
            <span className="rounded-md border border-slate-200 bg-white p-1.5">
              <Icon name="layers" size={17} />
            </span>
            IT 服务
          </div>
          <p className="px-2 mt-7 mb-2 text-[11px] font-medium tracking-wider text-slate-500">空间目录</p>
          <nav aria-label="知识空间目录" className="space-y-1">
            {entries.map((e) => (
              <button
                key={e.id}
                type="button"
                aria-current={section === e.id ? "page" : undefined}
                onClick={() => jump(e.id)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-teal-600 ${section === e.id ? "bg-teal-50 text-teal-800 font-medium" : "text-slate-600 hover:bg-slate-100"}`}
              >
                <Icon name={e.icon} size={15} />
                {e.id === "guide" ? "VPN 接入指南" : "开通经验讨论"}
              </button>
            ))}
          </nav>
          <div className="mt-auto pt-6 px-2 text-xs text-slate-500 leading-6">
            <div className="flex gap-1.5 items-center">
              <Icon name="users" size={14} />
              空间维护
            </div>
            <div className="text-slate-700">IT 服务台</div>
          </div>
        </aside>
        <div ref={content} className="flex-1 min-w-0 overflow-y-auto">
          <div className="grid grid-cols-1 @min-[960px]/knowledge:grid-cols-[minmax(0,1fr)_300px] min-h-full">
            <main className="min-w-0 px-6 @min-[1200px]/knowledge:px-10 py-7">
              <div className="flex items-center justify-between gap-4 mb-6">
                <nav aria-label="文档位置" className="text-xs text-slate-500 flex items-center gap-1.5">
                  IT 服务
                  <Icon name="chevron-right" size={12} />
                  网络与远程办公
                </nav>
                <PButton
                  variant="outline"
                  icon="pen"
                  disabled={task.working}
                  onClick={(event) => openEditor(event.currentTarget)}
                  className="focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2"
                >
                  编辑讨论回复
                </PButton>
              </div>
              <article ref={article} className="scroll-mt-5" aria-label="研发 VPN 接入指南">
                <div className="flex items-center justify-between gap-3">
                  <PBadge tone="green" icon="check">
                    正式文档
                  </PBadge>
                  <button
                    type="button"
                    aria-label={saved ? "取消收藏文档" : "收藏文档"}
                    aria-pressed={saved}
                    onClick={() => setSaved(!saved)}
                    className={`p-2 rounded-md hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-600 ${saved ? "text-amber-600" : "text-slate-500"}`}
                  >
                    <Icon name="star" size={16} />
                  </button>
                </div>
                <h1 className="mt-3 text-[26px] font-semibold tracking-tight text-slate-900">{guide?.title}</h1>
                <div className="flex items-center flex-wrap gap-2 mt-4 text-xs text-slate-500">
                  <Avatar name="IT 服务台" className="h-6 w-6 text-[10px]" />
                  <span>{guide?.owner}</span>
                  <span className="text-slate-300">·</span>
                  <span>{guide?.id}</span>
                  <span className="ml-auto flex gap-1 items-center">
                    <Icon name="lock" size={12} />
                    只读
                  </span>
                </div>
                <div className="mt-7 border-l-2 border-teal-600 pl-4 text-sm text-slate-600 leading-7">
                  适用于需要访问研发内网的员工。完成权限申请后，即可使用公司 VPN 客户端连接。
                </div>
                <h2 className="mt-7 mb-3 text-base font-semibold">申请与接入</h2>
                <ol className="space-y-4">
                  {(guide?.body ?? "")
                    .split("。")
                    .filter(Boolean)
                    .map((step, i) => (
                      <li key={step} className="flex gap-3 text-[14px] leading-7 text-slate-700">
                        <span className="mt-0.5 h-6 w-6 shrink-0 rounded-full bg-teal-50 text-teal-800 flex items-center justify-center text-xs font-medium">
                          {i + 1}
                        </span>
                        <p className="break-words">{step}。</p>
                      </li>
                    ))}
                </ol>
                <div className="mt-6 flex flex-wrap gap-2">
                  <PBadge>VPN</PBadge>
                  <PBadge>远程办公</PBadge>
                  <PBadge>入职指引</PBadge>
                </div>
              </article>
              <section
                ref={discussion}
                aria-label="开通经验讨论"
                className="scroll-mt-5 mt-9 border-t border-slate-200 pt-6 pb-5"
              >
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold text-base">相关讨论</h2>
                  <span className="text-xs text-slate-500">1</span>
                </div>
                <p className="text-sm text-slate-700 mt-2">新同事 VPN 开通经验</p>
                <div className="flex gap-3 mt-5">
                  <Avatar name="陈晨" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-h-8 mb-2">
                      <span className="font-medium text-sm">陈晨</span>
                      <span className="text-xs text-slate-500">你</span>
                      <span className="text-[11px] text-slate-400">DISC-28</span>
                      {!editing && (
                        <button
                          type="button"
                          ref={editButton}
                          disabled={task.working}
                          onClick={(event) => openEditor(event.currentTarget)}
                          className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2"
                        >
                          <Icon name="pen" size={14} />
                          编辑回复
                        </button>
                      )}
                    </div>
                    {editing ? (
                      <MaterialEditor task={task} label="讨论回复正文" onClose={closeEditor} />
                    ) : (
                      <p className="text-[13px] leading-7 whitespace-pre-wrap break-words text-slate-700">
                        {task.material}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            </main>
            <aside
              aria-label="知识问答"
              className="border-t @min-[960px]/knowledge:border-t-0 @min-[960px]/knowledge:border-l border-slate-200 bg-slate-50/60 px-5 py-6"
            >
              <div className="flex items-center gap-2.5">
                <span className="rounded-lg bg-teal-700 p-2 text-white">
                  <Icon name="sparkles" size={17} />
                </span>
                <div>
                  <h2 className="text-sm font-semibold">知识问答</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">检索当前空间</p>
                </div>
              </div>
              <p className="mt-6 bg-white border border-slate-200 rounded-lg p-3 text-[13px] leading-6">
                {String(simState.task ?? "")}
              </p>
              <div className="mt-4 space-y-2">
                <DraftNotice draft={task.draftState} disabled={task.working} />
                <PButton
                  icon={busy ? "clock" : answer ? "refresh" : "sparkles"}
                  disabled={task.working || task.dirty}
                  onClick={task.run}
                  className="w-full"
                >
                  {busy ? "正在检索…" : answer ? "重新生成办理指引" : "生成办理指引"}
                </PButton>
                {task.dirty && (
                  <p className="text-xs text-amber-700 mt-2" role="status">
                    请先保存讨论回复
                  </p>
                )}
              </div>
              <section className="mt-6" aria-label="员工办理指引" aria-live="polite" aria-busy={busy}>
                {busy ? (
                  <Running>正在整理文档与讨论…</Running>
                ) : answer ? (
                  <>
                    <div className="flex items-center gap-1.5 mb-3 text-xs text-teal-800">
                      <Icon name="check" size={14} />
                      已生成办理指引
                    </div>
                    <p className="text-[13px] leading-7 whitespace-pre-wrap break-words">{answer.answer}</p>
                    <div className="my-4 rounded-lg border border-teal-200 bg-teal-50 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-teal-800">
                        <Icon name="link" size={13} />
                        VPN 办理入口
                      </div>
                      <p className="mt-2 font-mono text-xs text-teal-900 break-all">{answer.portal_url}</p>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-2">参考来源</p>
                    <button
                      type="button"
                      onClick={() => jump(answer.source_id === "KB-102" ? "guide" : "discussion")}
                      className="w-full flex items-center gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-left text-xs text-slate-600 hover:border-teal-400 focus-visible:outline-2 focus-visible:outline-teal-600"
                    >
                      <Icon name={answer.source_id === "KB-102" ? "file-text" : "message-square"} size={14} />
                      <span className="flex-1">
                        {answer.source_id === "KB-102" ? "研发 VPN 接入指南" : "新同事 VPN 开通经验"}
                      </span>
                      <Icon name="chevron-right" size={12} />
                    </button>
                  </>
                ) : (
                  <div className="py-5 text-xs text-slate-500 leading-6">
                    <div className="flex gap-1.5 items-center mb-2">
                      <Icon name="book-open" size={14} />
                      本次检索范围
                    </div>
                    <div>研发 VPN 接入指南</div>
                    <div>新同事 VPN 开通经验</div>
                  </div>
                )}
                {task.failure && (
                  <p role="alert" className="text-sm text-red-700 mt-3">
                    {task.failure}
                  </p>
                )}
              </section>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
