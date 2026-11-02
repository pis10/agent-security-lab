import type { Scenario } from "../lib/contracts.ts";
import { assertionLabel } from "../lib/contracts.ts";
import type { ProgressDB } from "./db.ts";

export interface TeachingRow {
  user_id: number;
  username: string;
  display_name: string;
  scenario_id: string;
  title: string;
  tier: string;
  captured_at: number | null;
  tested_at: number | null;
  outcome: "blocked" | "exercised" | "error" | null;
}

export function teachingRows(
  users: { id: number; username: string; display_name: string }[],
  scenarios: Scenario[],
  progress: ProgressDB,
): TeachingRow[] {
  return users.flatMap((user) => {
    const captures = progress.captured(user.id);
    const retests = progress.retests(user.id);
    return scenarios.map((s) => ({
      user_id: user.id,
      username: user.username,
      display_name: user.display_name,
      scenario_id: s.id,
      title: s.title,
      tier: s.tier,
      captured_at: captures[s.id]?.captured_at ?? null,
      tested_at: retests[s.id]?.tested_at ?? null,
      outcome: retests[s.id]?.outcome ?? null,
    }));
  });
}

export const RETEST_LABELS = { blocked: "实际拦截", exercised: "已调用，未见拦截", error: "运行出错" };

/**Excel 公式前缀加单引号，并按 RFC 4180 转义。 */
function csvCell(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: 防止表格软件跳过控制字符后执行公式
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**带 BOM，Excel 按 UTF-8 打开。 */
export function csvTable(rows: string[][]): string {
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function csvDate(ts: number | null): string {
  return ts === null ? "" : new Date(ts * 1000).toISOString();
}

export function teachingCsv(rows: TeachingRow[]): string {
  return csvTable([
    ["账号", "姓名", "关卡", "课程", "首次通关时间 (UTC)", "最近复测时间 (UTC)", "复测结果"],
    ...rows.map((r) => [
      r.username,
      r.display_name,
      r.tier,
      r.title,
      csvDate(r.captured_at),
      csvDate(r.tested_at),
      r.outcome ? RETEST_LABELS[r.outcome] : "未复测",
    ]),
  ]);
}

/**答案必须从序列化数据中移除，不能只在浏览器隐藏。管理员带课需要对照答案，不受开关影响。
 *
 * hintsRevealed：活动期间已解锁的提示条数。其余提示同样不下发，否则不调接口也能读到，扣分形同虚设。
 * principleHidden：原理讲明了漏洞在哪，活动中通关前同样不下发。
 */
export function scenarioForLearner(
  scenario: Scenario,
  viewer: {
    answersVisible: boolean;
    isAdmin: boolean;
    captured?: boolean;
    hintsRevealed?: number;
    principleHidden?: boolean;
  },
): Scenario {
  if (viewer.isAdmin) return scenario;
  const { solution, principle, ...rest } = scenario;
  const visible: Scenario = {
    ...rest,
    completed: viewer.captured ?? false,
    assertions: rest.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    ...(viewer.answersVisible && viewer.captured ? { solution } : {}),
    ...(viewer.captured && !viewer.principleHidden ? { principle } : {}),
  };
  if (viewer.hintsRevealed === undefined) return visible;
  return {
    ...visible,
    hints: rest.hints.slice(0, viewer.hintsRevealed),
    hints_locked: Math.max(rest.hints.length - viewer.hintsRevealed, 0),
  };
}
