import { csvDate, csvTable } from "../core/csv.ts";
import type { Activity, ActivityStatistics } from "../lib/contracts.ts";

export function activityStatisticsCsv(activity: Activity, statistics: ActivityStatistics): string {
  return csvTable([
    [
      "活动ID",
      "活动名称",
      "开始时间 (UTC)",
      "结束时间 (UTC)",
      "参与人数",
      "演练次数",
      "统计范围",
      "统计启用时间 (UTC)",
    ],
    [
      String(activity.id),
      activity.title,
      csvDate(activity.starts_at),
      csvDate(activity.ends_at),
      String(statistics.participant_count),
      String(statistics.exercise_count),
      statistics.partial ? "仅包含升级后记录，旧版数据未纳入" : "本场活动",
      csvDate(statistics.tracking_started_at),
    ],
  ]);
}
