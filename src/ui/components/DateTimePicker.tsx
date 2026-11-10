"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { scrollWithin } from "./Select";

/**值沿用 datetime-local 的本地时间格式 YYYY-MM-DDTHH:mm，空串表示未选。 */
const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const STEP_MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

export function formatLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function parseLocal(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null;
}
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/**下一个整点：还没选时间时的默认值，排期一般按整点。 */
function nextHour(): Date {
  const d = new Date();
  d.setMinutes(60, 0, 0);
  return d;
}

/**当前时间向后取整到 5 分钟。 */
function nextFiveMinutes(): Date {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
  return d;
}

/**日期时间选择：日历选日、右侧两列选时分（5 分钟一档）。替代各浏览器样式不一的 datetime-local。 */
export function DateTimePicker({
  id,
  value,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
  min,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /**更早的日期置灰，例如结束时间不早于开始日期。 */
  min?: string;
}) {
  const current = parseLocal(value);
  const minDay = parseLocal(min ?? "");
  const [open, setOpen] = useState(false);
  const [upward, setUpward] = useState(false);
  const [month, setMonth] = useState(() => {
    const base = current ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hourList = useRef<HTMLDivElement>(null);
  const minuteList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // 打开时把已选的时、分滚到中间；之后改了值只在看不见时滚动
  useEffect(() => {
    if (!open) return;
    for (const list of [hourList.current, minuteList.current])
      scrollWithin(list, list?.querySelector('[aria-pressed="true"]'), "center");
  }, [open]);
  useEffect(() => {
    if (!open || !value) return;
    for (const list of [hourList.current, minuteList.current])
      scrollWithin(list, list?.querySelector('[aria-pressed="true"]'), "nearest");
  }, [open, value]);

  const show = () => {
    if (disabled) return;
    const rect = button.current?.getBoundingClientRect();
    setUpward(rect ? window.innerHeight - rect.bottom < 380 && rect.top > 380 : false);
    const base = current ?? minDay ?? new Date();
    setMonth(new Date(base.getFullYear(), base.getMonth(), 1));
    setOpen(true);
  };

  /**改日期保留时分；还没选过时间时取下一个整点。 */
  const pickDay = (day: Date) => {
    const time = current ?? nextHour();
    onChange(
      formatLocal(new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes())),
    );
  };
  const pickTime = (hours: number | null, minutes: number | null) => {
    const base = current ? new Date(current) : nextHour();
    base.setHours(hours ?? base.getHours(), minutes ?? base.getMinutes());
    onChange(formatLocal(base));
  };

  const today = new Date();
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // 周一开头
  const days = Array.from({ length: 42 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i - offset + 1));
  const minutes =
    current && !STEP_MINUTES.includes(current.getMinutes())
      ? [...STEP_MINUTES, current.getMinutes()].sort((a, b) => a - b)
      : STEP_MINUTES;
  const label = current
    ? `${current.getFullYear()}-${pad(current.getMonth() + 1)}-${pad(current.getDate())}  周${WEEKDAYS[(current.getDay() + 6) % 7]}  ${pad(current.getHours())}:${pad(current.getMinutes())}`
    : "选择日期和时间";

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        className={`field flex items-center gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${
          open ? "border-ink-2 ring-2 ring-ink/10" : invalid ? "" : "hover:border-line-strong"
        }`}
      >
        <Icon name="calendar" size={15} className="shrink-0 text-muted" />
        <span className={`flex-1 truncate tabular-nums whitespace-pre ${current ? "" : "text-muted"}`}>{label}</span>
        <Icon
          name="chevron-down"
          size={15}
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="选择日期和时间"
          className={`absolute z-50 left-0 w-[392px] rounded-lg border border-line bg-surface shadow-pop ${
            upward ? "bottom-full mb-1" : "top-full mt-1"
          }`}
        >
          <div className="flex">
            <div className="p-3 w-[268px]">
              <div className="flex items-center justify-between mb-2">
                <button
                  type="button"
                  aria-label="上个月"
                  className="btn-ghost btn-sm w-8 px-0"
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                >
                  <Icon name="chevron-left" size={15} />
                </button>
                <span className="text-[13px] font-medium text-ink tabular-nums">
                  {month.getFullYear()} 年 {month.getMonth() + 1} 月
                </span>
                <button
                  type="button"
                  aria-label="下个月"
                  className="btn-ghost btn-sm w-8 px-0"
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                >
                  <Icon name="chevron-right" size={15} />
                </button>
              </div>
              <div className="grid grid-cols-7 text-center text-[11px] text-muted mb-1">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="h-6 leading-6">
                    {w}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {days.map((day) => {
                  const inMonth = day.getMonth() === month.getMonth();
                  const selected = current !== null && dayKey(day) === dayKey(current);
                  const isToday = dayKey(day) === dayKey(today);
                  const blocked =
                    minDay !== null && day < new Date(minDay.getFullYear(), minDay.getMonth(), minDay.getDate());
                  return (
                    <button
                      key={dayKey(day)}
                      type="button"
                      disabled={blocked}
                      aria-pressed={selected}
                      aria-label={`${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日`}
                      onClick={() => {
                        pickDay(day);
                        if (!inMonth) setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
                      }}
                      className={`mx-auto h-8 w-8 rounded-md text-[13px] tabular-nums transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                        selected
                          ? "bg-ink text-white font-medium"
                          : `${inMonth ? "text-ink" : "text-muted/60"} hover:bg-sunken ${
                              isToday ? "ring-1 ring-inset ring-line-strong font-medium" : ""
                            }`
                      }`}
                    >
                      {day.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex border-l border-line">
              {[
                {
                  title: "时",
                  ref: hourList,
                  items: HOURS,
                  on: current?.getHours(),
                  pick: (n: number) => pickTime(n, null),
                },
                {
                  title: "分",
                  ref: minuteList,
                  items: minutes,
                  on: current?.getMinutes(),
                  pick: (n: number) => pickTime(null, n),
                },
              ].map((col) => (
                <div key={col.title} className="w-[61px] flex flex-col">
                  <div className="h-[46px] flex items-center justify-center text-[11px] text-muted border-b border-line">
                    {col.title}
                  </div>
                  <div ref={col.ref} className="relative h-[236px] overflow-y-auto p-1 space-y-0.5 product-scroll">
                    {col.items.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={col.on === n}
                        onClick={() => col.pick(n)}
                        className={`w-full h-7 rounded-md text-[13px] tabular-nums transition-colors ${
                          col.on === n ? "bg-ink text-white font-medium" : "text-ink-2 hover:bg-sunken"
                        }`}
                      >
                        {pad(n)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-line px-3 py-2">
            <button type="button" className="btn-ghost btn-sm" onClick={() => onChange(formatLocal(nextFiveMinutes()))}>
              现在
            </button>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => {
                setOpen(false);
                button.current?.focus();
              }}
            >
              完成
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
