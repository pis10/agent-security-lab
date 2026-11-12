import assert from "node:assert/strict";
import test from "node:test";
import type { ChallengeLeaderboard } from "../activities/challenge/contracts.ts";
import { leaderboardPage } from "../activities/challenge/public-ranking.ts";
import { recordPage } from "../world/records.ts";

test("记录分页从最新页开始、按筛选后的总数分页，越界页收敛且不漏记录", () => {
  const events = Array.from({ length: 125 }, (_, i) => ({
    ts: i,
    session_id: "test",
    kind: i % 2 ? "tool_call" : "model_msg",
    data: {},
  }));
  const first = recordPage(events, "1");
  assert.equal(first.items.length, 50);
  assert.equal(first.items[0].ts, 75);
  assert.equal(first.total, 125);
  assert.equal(recordPage(events, "999").items.length, 25);
  const tools = recordPage(events, "1", "tools");
  assert.equal(tools.total, 62);
  assert.ok(tools.items.every((item) => item.kind === "tool_call"));
  for (const page of ["0", "-1", "NaN", "1.5"]) assert.throws(() => recordPage(events, page));
});

test("500人成绩只返回一页，自己的成绩与定位不受当前页影响", () => {
  const board = {
    activity: {},
    scenario_count: 7,
    participant_count: 500,
    rows: Array.from({ length: 500 }, (_, i) => ({ user_id: i + 1, rank: i + 1, username: `u${i + 1}` })),
  } as ChallengeLeaderboard;
  const first = leaderboardPage(board, null, 499);
  assert.equal(first.rows.length, 20);
  assert.equal(first.total_rows, 500);
  assert.equal(first.my_row?.user_id, 499);
  assert.equal(first.my_page, 25);
  assert.equal(leaderboardPage(board, "mine", 499).rows[0].rank, 481);
  assert.equal(leaderboardPage(board, "99", 999).page, 25);
  assert.equal(leaderboardPage(board, "mine", 999).my_row, null);
});
