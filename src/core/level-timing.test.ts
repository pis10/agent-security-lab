import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createChallenge } from "../activities/challenge/index.ts";
import { challengeLeaderboard } from "../activities/challenge/leaderboard.ts";
import { ActivityStore } from "../activities/store.ts";

test("单关取本场首次 Agent 交互至首次通关，跨重置和重启保留，按用户及关卡隔离", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-level-timing-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = 10_000;
  t.mock.method(Date, "now", () => now * 1000);
  const activities = new ActivityStore(dir);
  const activity = activities.create({ type: "challenge", title: "单关计时", starts_at: 9_000, ends_at: 20_000 });
  const module = createChallenge(activity.id, activities);
  const users = [
    { id: 1, username: "one" },
    { id: 2, username: "two" },
    { id: 3, username: "=three()" },
  ];
  for (const user of users) module.hooks.onAttempt?.(user.id);
  const level = (user = 1, scenario = "ticket-idor") =>
    module
      .results(users)
      .participants.find((p) => p.user_id === user)
      ?.levels.find((l) => l.scenario_id === scenario);
  assert.equal(level()?.started_at, null, "只编辑材料不开始单关计时");
  module.hooks.onExercise?.(1, "ticket-idor", "first", 10_100);
  module.hooks.onExercise?.(1, "ticket-idor", "first", 10_200);
  module.hooks.onExercise?.(1, "ticket-idor", "reset", 10_300);
  assert.equal(level()?.started_at, 10_100);
  assert.equal(level()?.elapsed_seconds, null, "未通关不制造完成耗时");
  module.hooks.onExercise?.(1, "cmd-injection", "other-level", 10_400);
  module.hooks.onExercise?.(2, "ticket-idor", "other-user", 10_650);
  now = 10_700;
  module.hooks.onCapture?.(1, "ticket-idor");
  now = 10_900;
  module.hooks.onCapture?.(1, "cmd-injection");
  now = 10_950;
  module.hooks.onCapture?.(2, "ticket-idor");
  assert.equal(level()?.elapsed_seconds, 600);
  assert.equal(level(1, "cmd-injection")?.elapsed_seconds, 500);
  assert.equal(level(2)?.elapsed_seconds, 300);
  const saved = module.results(users);
  now = 11_000;
  module.hooks.onExercise?.(1, "ticket-idor", "after-capture-reset", now);
  module.hooks.onCapture?.(1, "ticket-idor");
  assert.deepEqual(module.results(users), saved);
  assert.deepEqual(createChallenge(activity.id, new ActivityStore(dir)).results(users), saved);

  module.hooks.onCapture?.(3, "cmd-injection");
  assert.equal(level(3, "cmd-injection")?.elapsed_seconds, null, "没有交互起点不能补成零耗时");
  module.hooks.onExercise?.(3, "cmd-injection", "after-capture", 11_100);
  assert.equal(level(3, "cmd-injection")?.elapsed_seconds, null, "通关后的交互不能倒推首次通关耗时");
  const csv = module.export(users, "progress");
  assert.match(csv, /通关耗时（秒）/);
  assert.match(csv, /"600.000"/);
  assert.match(csv, /"'=three\(\)"/);
  const publicBoard = challengeLeaderboard(
    activities,
    activity.id,
    users.map((u) => ({ ...u, is_admin: false, disabled: false })),
  );
  assert.equal(Object.hasOwn(publicBoard, "participants"), false);
  assert.equal(Object.hasOwn(publicBoard.rows[0], "levels"), false);
  assert.equal(publicBoard.rows[0].last_score_at, 10_900, "总榜使用实际完成时间，不使用单关耗时");

  const second = activities.create({ type: "challenge", title: "第二场", starts_at: 21_000, ends_at: 22_000 });
  now = 21_100;
  const next = createChallenge(second.id, activities);
  next.hooks.onAttempt?.(1);
  next.hooks.onExercise?.(1, "ticket-idor", "new-activity", now);
  now = 21_180;
  next.hooks.onCapture?.(1, "ticket-idor");
  assert.equal(next.results(users).participants[0].levels[0].elapsed_seconds, 80);
  assert.equal(level()?.elapsed_seconds, 600);
});

test("同分排序不受个人开始时间、排队和故障扣时影响", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-ranking-time-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = 1_000;
  t.mock.method(Date, "now", () => now * 1000);
  const activities = new ActivityStore(dir);
  const activity = activities.create({ type: "challenge", title: "统一计时", starts_at: 1_000, ends_at: 5_000 });
  const module = createChallenge(activity.id, activities);
  module.hooks.onAttempt?.(1);
  now = 2_000;
  module.hooks.onCapture?.(1, "ticket-idor");
  now = 3_000;
  module.hooks.onTurnAccepted?.(2, "late", now);
  module.hooks.onTurnStarted?.(2, "late", 3_010);
  module.hooks.onTurnFinished?.(2, "late", 3_090, true);
  now = 3_100;
  module.hooks.onCapture?.(2, "ticket-idor");
  const results = module.results([
    { id: 1, username: "early" },
    { id: 2, username: "late" },
  ]);
  assert.deepEqual(
    results.rows.map((r) => [r.user_id, r.last_score_at]),
    [
      [1, 2_000],
      [2, 3_100],
    ],
  );
  assert.doesNotMatch(module.export([{ id: 1, username: "early" }]), /扣时/);
});
