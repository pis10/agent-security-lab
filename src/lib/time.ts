const beijing = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/**固定北京时间，不受服务器或浏览器的默认时区影响。 */
export function formatBeijingTime(ts: number): string {
  const p = Object.fromEntries(beijing.formatToParts(new Date(ts * 1000)).map((part) => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
