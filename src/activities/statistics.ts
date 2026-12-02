import { csvTable } from "../core/csv.ts";
import type { Activity, ActivityStatistics } from "../lib/contracts.ts";
import { formatBeijingTime } from "../lib/time.ts";

export function activityStatisticsCsv(activity: Activity, statistics: ActivityStatistics): string {
  return csvTable([
    ["活动ID", "活动名称", "开始时间（北京时间）", "结束时间（北京时间）", "参与人数", "演练次数"],
    [
      String(activity.id),
      activity.title,
      formatBeijingTime(activity.starts_at),
      formatBeijingTime(activity.ends_at),
      String(statistics.participant_count),
      String(statistics.exercise_count),
    ],
  ]);
}
