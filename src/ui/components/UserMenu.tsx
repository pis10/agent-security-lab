"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { useSessionUser } from "../session";
import { Icon } from "./Icon";

const ITEM =
  "w-full flex items-center gap-2.5 px-3 h-9 rounded-md text-left text-[13px] text-ink-2 hover:bg-sunken hover:text-ink focus-visible:bg-sunken focus-visible:outline-2 focus-visible:outline-info";

function MenuLink({ href, icon, children }: { href: string; icon: string; children: ReactNode }) {
  return (
    <Link href={href} role="menuitem" tabIndex={-1} className={ITEM}>
      <Icon name={icon} size={14} className="text-muted" />
      {children}
    </Link>
  );
}

/**顶栏账号菜单：改密、重置本人进度、退出。管理入口在主导航。 */
export function UserMenu({ inActivity = false }: { inActivity?: boolean }) {
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const menuId = useId();
  const close = () => setOpen(false);
  const navigateMenu = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      event.key === "ArrowDown"
        ? (index + 1) % items.length
        : event.key === "ArrowUp"
          ? (index - 1 + items.length) % items.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (items?.length) items[focusLast.current ? items.length - 1 : 0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  const resetMine = () => {
    setOpen(false);
    if (!confirm("重置日常练习？你在各产品中的数据和通关记录都会清除，活动成绩不受影响。")) return;
    api
      .resetAll()
      .then(() => {
        window.location.href = "/";
      })
      .catch((e) => alert(e instanceof Error ? e.message : String(e)));
  };

  const logout = () => {
    api.logout().finally(() => {
      window.location.href = "/login";
    });
  };

  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        id={`${menuId}-trigger`}
        type="button"
        className="flex items-center gap-2 h-9 pl-1 pr-2 rounded-lg hover:bg-sunken transition-colors"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-label={`账号菜单：${user.username}`}
        onClick={() => {
          focusLast.current = false;
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            focusLast.current = e.key === "ArrowUp";
            setOpen(true);
          }
        }}
      >
        <span className="h-7 w-7 rounded-full bg-ink text-white text-[12px] font-semibold flex items-center justify-center">
          {user.username.slice(0, 1).toUpperCase()}
        </span>
        <span className="block max-w-28 truncate text-[13px] text-ink">{user.username}</span>
        <Icon name="chevron-down" size={14} className="text-muted" />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-labelledby={`${menuId}-trigger`}
          className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-2rem)] card shadow-pop p-1.5 z-50"
          onKeyDown={navigateMenu}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== trigger.current) close();
          }}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('[role="menuitem"]')) close();
          }}
        >
          <div className="px-3 pt-2 pb-3 border-b border-line mb-1.5">
            <div className="text-[14px] font-medium text-ink truncate">{user.username}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
              <span>{user.is_admin ? "管理员" : "学员"}</span>
            </div>
          </div>
          <MenuLink href="/account/password" icon="key">
            修改密码
          </MenuLink>
          {!inActivity && (
            <button type="button" role="menuitem" tabIndex={-1} className={ITEM} onClick={resetMine}>
              <Icon name="refresh" size={14} className="text-muted" />
              重置日常练习
            </button>
          )}
          <div className="border-t border-line my-1.5" />
          <button type="button" role="menuitem" tabIndex={-1} className={ITEM} onClick={logout}>
            <Icon name="log-out" size={14} className="text-muted" />
            退出登录
          </button>
        </div>
      )}
    </div>
  );
}
