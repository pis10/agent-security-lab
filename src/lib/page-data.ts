/**服务端页面数据：产品目录、课程、进度、世界摘要。 */

import { leaderboardRows } from "../core/contest.ts";
import { llmLabel, llmView } from "../core/llm.ts";
import { getSettingsDb } from "../core/settings.ts";
import { scenarioForLearner } from "../core/teaching.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { listTargets, toTargetInfo } from "../targets/registry.ts";
import { getProgressDb, getWorldManager } from "../world/manager.ts";
import { ensureAccountsReady, getAccountsDb } from "./auth.ts";
import type {
  ContestStanding,
  Leaderboard,
  LlmSettingsView,
  Meta,
  ProgressMap,
  Scenario,
  TargetInfo,
  WorldInfo,
} from "./contracts.ts";

export function llmMeta(): Meta {
  return { llm_model: llmLabel() };
}

/**页面数据用到的登录者字段。 */
interface Viewer {
  id: number;
  is_admin: boolean;
}

export function catalogData(viewer: Viewer): {
  targets: TargetInfo[];
  scenarios: Scenario[];
  progress: ProgressMap;
  meta: Meta;
} {
  return {
    targets: listTargets().map(toTargetInfo),
    scenarios: learnerScenarios(SCENARIOS, viewer),
    progress: getWorldManager().progress.captured(viewer.id),
    meta: llmMeta(),
  };
}

export function worldSummaries(userId: number): WorldInfo[] {
  return getWorldManager().list(userId);
}

/**在服务端裁掉答案，覆盖目录、课程及产品页的 RSC 数据。活动开始前到结束前不给答案，提示按已解锁的条数下发，原理通关后才给。 */
export function learnerScenarios(scenarios: Scenario[], viewer: Viewer): Scenario[] {
  const progress = getProgressDb();
  const contest = progress.openContest();
  const answersVisible = getSettingsDb().answersVisible();
  const captures = progress.captured(viewer.id);
  const scores = contest ? progress.contestScoresOf(contest.id, viewer.id) : {};
  return scenarios.map((s) => {
    const score = scores[s.id];
    const captured = contest ? score?.captured_at != null : Boolean(captures[s.id]);
    return scenarioForLearner(s, {
      answersVisible,
      captured,
      isAdmin: viewer.is_admin,
      hintsRevealed: !contest ? undefined : captured ? s.hints.length : (score?.hints ?? 0),
      principleHidden: !captured,
    });
  });
}

/**排名页与接口用。管理员和已停用账号不上榜；账号只给管理员看，榜上显示姓名。 */
export async function leaderboardData(viewer: Viewer): Promise<Leaderboard> {
  const progress = getProgressDb();
  const contest = progress.currentContest();
  if (!contest) return { contest: null, rows: [] };
  const users = (await ensureAccountsReady()).listUsers().filter((u) => !u.is_admin && !u.disabled);
  const rows = leaderboardRows(users, progress.contestScores(contest.id), progress.contestStarts(contest.id));
  return { contest, rows: viewer.is_admin ? rows : rows.map(({ username: _username, ...row }) => row) };
}

/**登录者在当前活动里的名次、得分和每关状态；没有活动时返回 null。 */
export async function contestStanding(viewer: Viewer): Promise<ContestStanding | null> {
  const { contest, rows } = await leaderboardData(viewer);
  if (!contest) return null;
  const mine = rows.find((r) => r.user_id === viewer.id);
  const scores = Object.entries(getProgressDb().contestScoresOf(contest.id, viewer.id));
  return {
    contest,
    players: rows.length,
    rank: mine?.rank ?? null,
    score: mine?.score ?? 0,
    started_at: getProgressDb().contestStarts(contest.id).get(viewer.id) ?? null,
    elapsed_seconds: mine?.elapsed_seconds ?? null,
    levels: Object.fromEntries(
      scores.map(([id, s]) => [
        id,
        { captured: s.captured_at !== null, blocked: s.blocked_at !== null, hints: s.hints },
      ]),
    ),
  };
}

/**模型设置页与接口用：已保存的配置（不含 Key）及最后修改人。 */
export function llmSettingsView(): LlmSettingsView | null {
  const stored = getSettingsDb().llm();
  if (!stored) return null;
  let updatedBy: string | null = null;
  if (stored.updated_by !== null) {
    try {
      updatedBy = getAccountsDb().getUser(stored.updated_by).username;
    } catch {
      /* 修改人已删除 */
    }
  }
  return llmView(stored, updatedBy);
}
