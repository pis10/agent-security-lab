import { formatBeijingTime } from "../../lib/time.ts";

export function BeijingTime({ ts }: { ts: number }) {
  return (
    <time dateTime={new Date(ts * 1000).toISOString()} className="tabular-nums whitespace-nowrap">
      {formatBeijingTime(ts)}
    </time>
  );
}
