import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createChallenge } from "../activities/challenge/index.ts";
import { challengeLeaderboard } from "../activities/challenge/leaderboard.ts";
import { cachedLeaderboard } from "../activities/challenge/public-ranking.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import { ActivityStore } from "../activities/store.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { AccountsDB } from "./accounts.ts";

test("缓存中的活动改为尚未开始后立即关闭公开排名", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-ranking-cache-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const activities = new ActivityStore(dir);
  const accounts = new AccountsDB({ dbPath: path.join(dir, "accounts.db") });
  const now = Date.now() / 1000;
  const input = { type: "challenge", title: "排名缓存", starts_at: now - 100, ends_at: now + 100 };
  const activity = activities.create(input);
  assert.deepEqual(cachedLeaderboard(activities, activity.id, accounts).rows, []);
  activities.update(activity.id, { ...input, starts_at: now + 200, ends_at: now + 300 });
  assert.throws(() => cachedLeaderboard(activities, activity.id, accounts), /尚未开放/);
});

test("学员榜单复用管理员计分、排除管理员和停用账号，不暴露逐题记录、不触发计时", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-leaderboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const activities = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const input = { type: "challenge", title: "排名测试", starts_at: now - 100, ends_at: now + 100 };
  const activity = activities.create(input);
  const future = activities.create({ ...input, starts_at: now + 200, ends_at: now + 300 });
  const users = [
    { id: 1, username: "learner1", is_admin: false, disabled: false },
    { id: 2, username: "learner2", is_admin: false, disabled: false },
    { id: 3, username: "newcomer", is_admin: false, disabled: false },
    { id: 4, username: "admin", is_admin: true, disabled: false },
    { id: 5, username: "disabled", is_admin: false, disabled: true },
  ];
  const module = createChallenge(activity.id, activities);
  const scores = new ChallengeStore(path.join(dir, "challenge.db"));
  assert.deepEqual(challengeLeaderboard(activities, activity.id, users).rows, []);
  assert.equal(scores.starts(activity.id).size, 0);
  assert.equal(activities.participants(activity.id).length, 0);

  for (const user of users.filter((u) => u.id !== 3)) {
    module.hooks.onAttempt?.(user.id);
    if (user.id === 1) module.revealFinalHint(user.id, "ticket-idor");
    module.hooks.onCapture?.(user.id, "ticket-idor");
    if (!user.is_admin && !user.disabled) module.hooks.onExercise?.(user.id, "ticket-idor", `world-${user.id}`, now);
  }
  const starts = scores.starts(activity.id);
  const participants = activities.participants(activity.id);
  const leaderboard = challengeLeaderboard(activities, activity.id, users);
  const expected = module.results(users.filter((u) => !u.is_admin && !u.disabled));
  assert.deepEqual(
    leaderboard.rows.map((row) => row.user_id),
    [2, 1],
  );
  assert.equal(leaderboard.rows[1].hint_penalty, 5);
  for (const [i, row] of leaderboard.rows.entries()) {
    for (const key of Object.keys(row) as (keyof typeof row)[]) assert.equal(row[key], expected.rows[i][key]);
  }
  assert.equal(leaderboard.participant_count, 2);
  assert.equal(leaderboard.scenario_count, SCENARIOS.length);
  assert.equal(Object.hasOwn(leaderboard, "participants"), false);
  assert.equal(leaderboard.rows[0].last_score_at, expected.rows[0].last_score_at);
  assert.equal(Object.hasOwn(leaderboard.rows[0], "blocked"), false);
  assert.deepEqual(scores.starts(activity.id), starts);
  assert.deepEqual(activities.participants(activity.id), participants);
  assert.throws(() => challengeLeaderboard(activities, future.id, users), /尚未开放/);
  assert.throws(() => challengeLeaderboard(activities, 999, users), /不存在/);

  activities.update(activity.id, { ...input, ends_at: now - 1 });
  const ended = challengeLeaderboard(activities, activity.id, users);
  assert.equal(ended.activity.phase, "ended");
  assert.deepEqual(ended.rows, leaderboard.rows);
  activities.releasePractice(activity.id, now + 130);
  assert.deepEqual(challengeLeaderboard(activities, activity.id, users).rows, leaderboard.rows);
});
