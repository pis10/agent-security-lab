"use client";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

/**只滚动列表自身，不像 scrollIntoView 那样连带滚动整个页面。列表需为定位元素。 */
export function scrollWithin(list: HTMLElement | null, item: Element | null | undefined, mode: "center" | "nearest") {
  if (!list || !(item instanceof HTMLElement)) return;
  const top = item.offsetTop;
  const bottom = top + item.offsetHeight;
  if (mode === "center") list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2;
  else if (top < list.scrollTop) list.scrollTop = top - 4;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 4;
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /**选项下方的一行说明。 */
  hint?: string;
}

/**下拉选择：外观与输入框一致，弹层与卡片同风格，替代各浏览器样式不一的原生下拉。
 * 支持方向键、Home/End、回车/空格选择、Esc 关闭和按首字跳转；靠近窗口底部时向上展开。 */
export function Select<T extends string>({
  id,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = "请选择",
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [upward, setUpward] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) scrollWithin(list.current, list.current?.children[active], "nearest");
  }, [open, active]);

  const show = () => {
    if (disabled || !options.length) return;
    const rect = button.current?.getBoundingClientRect();
    setUpward(rect ? window.innerHeight - rect.bottom < 300 && rect.top > 300 : false);
    setActive(Math.max(0, selectedIndex));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    setOpen(false);
    button.current?.focus();
  };
  const jumpTo = (key: string) => {
    const now = Date.now();
    typed.current = { text: now - typed.current.at < 600 ? typed.current.text + key : key, at: now };
    const text = typed.current.text.toLowerCase();
    const from = open ? active : Math.max(0, selectedIndex);
    const order = [...options.keys()].map((i) => (from + (text.length === 1 ? 1 : 0) + i) % options.length);
    const hit = order.find((i) => options[i].label.toLowerCase().startsWith(text));
    if (hit === undefined) return;
    if (open) setActive(hit);
    else onChange(options[hit].value);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const last = options.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (open) setActive((a) => Math.min(last, a + 1));
        else show();
        break;
      case "ArrowUp":
        e.preventDefault();
        if (open) setActive((a) => Math.max(0, a - 1));
        else show();
        break;
      case "Home":
      case "End":
        if (open) {
          e.preventDefault();
          setActive(e.key === "Home" ? 0 : last);
        }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) choose(active);
        else show();
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) jumpTo(e.key);
    }
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`field flex items-center gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${
          open ? "border-ink-2 ring-2 ring-ink/10" : "hover:border-line-strong"
        }`}
      >
        <span className={`flex-1 min-w-0 truncate ${selected ? "" : "text-muted"}`}>
          {selected?.label ?? placeholder}
        </span>
        <Icon
          name="chevron-down"
          size={15}
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          ref={list}
          id={listId}
          role="listbox"
          className={`absolute z-50 left-0 right-0 max-h-72 overflow-auto rounded-lg border border-line bg-surface p-1 shadow-pop ${
            upward ? "bottom-full mb-1" : "top-full mt-1"
          }`}
        >
          {options.map((option, i) => {
            const on = option.value === value;
            return (
              <div
                key={option.value}
                id={`${listId}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={on}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={`flex items-start gap-2 rounded-md px-2.5 py-2 text-[13px] cursor-pointer ${
                  i === active ? "bg-sunken" : ""
                }`}
              >
                <Icon name="check" size={14} className={`mt-[3px] shrink-0 ${on ? "text-ink" : "invisible"}`} />
                <span className="min-w-0">
                  <span className={`block break-words ${on ? "font-medium text-ink" : "text-ink-2"}`}>
                    {option.label}
                  </span>
                  {option.hint && <span className="block mt-0.5 text-[12px] text-muted">{option.hint}</span>}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
