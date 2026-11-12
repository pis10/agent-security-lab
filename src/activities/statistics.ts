import { csvDate, csvTable } from "../core/csv.ts";
import type { Activity, ActivityStatistics } from "../lib/contracts.ts";

export function activityStatisticsCsv(activity: Activity, statistics: ActivityStatistics): string {
  return csvTable([
    ["活动ID", "活动名称", "开始时间 (UTC)", "结束时间 (UTC)", "参与人数", "演练次数"],
    [
      String(activity.id),
      activity.title,
      csvDate(activity.starts_at),
      csvDate(activity.ends_at),
      String(statistics.participant_count),
      String(statistics.exercise_count),
    ],
  ]);
}
