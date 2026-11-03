"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Meta } from "../types";
import { Icon } from "./Icon";
import { PageHeader, Shell } from "./Shell";

export type AdminSection = "users" | "model";

const ITEMS: { id: AdminSection; href: string; label: string; icon: string; hint: string }[] = [
  { id: "users", href: "/admin", label: "用户管理", icon: "users", hint: "用户、权限、注册设置" },
  { id: "model", href: "/admin/model", label: "模型设置", icon: "cpu", hint: "服务、Key、测试连接" },
];

/**管理后台：顶栏下方左侧导航，右侧内容。 */
export function AdminFrame({
  active,
  meta,
  title,
  description,
  actions,
  children,
}: {
  active: AdminSection;
  meta: Meta;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Shell active="admin" meta={meta}>
      <div className="mx-auto max-w-[1280px] px-6 py-8 grid gap-6 grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="管理" className="sticky top-20 self-start">
          <div className="eyebrow px-3 mb-2 block">管理</div>
          <ul className="flex flex-col gap-1">
            {ITEMS.map((item) => {
              const on = item.id === active;
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 transition-colors ${
                      on
                        ? "bg-surface border border-line shadow-raise text-ink"
                        : "text-ink-2 hover:bg-sunken hover:text-ink"
                    }`}
                  >
                    <Icon name={item.icon} size={15} className={on ? "text-brand" : "text-muted"} />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium">{item.label}</span>
                      <span className="block text-[11px] text-muted">{item.hint}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="min-w-0">
          <PageHeader title={title} description={description} actions={actions} />
          {children}
        </main>
      </div>
    </Shell>
  );
}
