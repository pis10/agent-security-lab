import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createChallenge } from "../activities/challenge/index.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import type { ActivityModule } from "../activities/module.ts";
import { activityRuntime, deleteActivity } from "../activities/runtime.ts";
import { activityStatisticsCsv } from "../activities/statistics.ts";
import { ActivityStore } from "../activities/store.ts";
import { loadConfig } from "../lib/config.ts";
import { WorldManager } from "../world/manager.ts";
import { ProgressDB } from "./db.ts";

function setup(t: import("node:test").TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-statistics-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const activity = store.create({ type: "challenge", title: "第一场", starts_at: now - 60, ends_at: now + 600 });
  return { dir, store, now, activity };
}

test("活动统计按用户、关卡和重置后的现场去重；编辑、登记参与不算演练；删账号及重启保留统计", (t) => {
  const { dir, store, now, activity } = setup(t);
  const module = createChallenge(activity.id, store);
  module.hooks.onAttempt?.(11);
  assert.equal(store.statistics(activity.id).participant_count, 0);
  assert.equal(store.statistics(activity.id).exercise_count, 0);
  const record = (user: number, scenario: string, generation: string) =>
    module.hooks.onExercise?.(user, scenario, generation, now);
  for (let i = 0; i < 5; i++) record(11, "ticket-idor", "first");
  record(11, "cmd-injection", "second");
  record(11, "ssrf-cloud-metadata", "third");
  assert.equal(store.statistics(activity.id).participant_count, 1);
  assert.equal(store.statistics(activity.id).exercise_count, 3);
  record(11, "ticket-idor", "reset");
  record(12, "ticket-idor", "other-user");
  const before = store.statistics(activity.id);
  assert.equal(before.participant_count, 2);
  assert.equal(before.exercise_count, 5);
  assert.equal(before.partial, false);
  module.deleteUser(11);
  store.deleteUser(11);
  assert.deepEqual(store.statistics(activity.id), before);
  assert.deepEqual(new ActivityStore(dir).statistics(activity.id), before);

  const future = store.create({ type: "challenge", title: "第二场", starts_at: now + 700, ends_at: now + 900 });
  assert.equal(store.statistics(future.id).exercise_count, 0);
  assert.throws(() => store.recordExercise(future.id, 11, "ticket-idor", "first"), /尚未开始/);
  store.recordExercise(future.id, 11, "ticket-idor", "first", now + 701);
  assert.equal(store.statistics(future.id).exercise_count, 1);
  assert.deepEqual(store.statistics(activity.id), before);
  assert.throws(() => store.recordExercise(activity.id, 11, "ticket-idor", "too-late", now + 721), /已完成结算/);
  const csv = activityStatisticsCsv({ ...activity, title: "=formula()" }, before);
  assert.match(csv, /参与人数/);
  assert.match(csv, /演练次数/);
  assert.match(csv, /"2","5"/);
  assert.match(csv, /'=formula/);
});

test("旧版升级明确标注统计起点，未来活动和新建活动完整采集，重复初始化不改起点", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-statistics-upgrade-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = Date.now() / 1000;
  const db = new DatabaseSync(path.join(dir, "activities.db"));
  db.exec(
    "CREATE TABLE activities (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, title TEXT, starts_at REAL, ends_at REAL)",
  );
  const insert = db.prepare("INSERT INTO activities (type,title,starts_at,ends_at) VALUES ('challenge',?,?,?)");
  insert.run("旧场", now - 100, now + 100);
  insert.run("尚未开始", now + 200, now + 300);
  db.close();
  const store = new ActivityStore(dir);
  const old = store.statistics(1);
  assert.equal(old.partial, true);
  assert.ok(old.tracking_started_at >= now);
  assert.equal(old.exercise_count, 0);
  assert.equal(store.statistics(2).partial, false);
  const next = store.create({ type: "challenge", title: "新建", starts_at: now + 400, ends_at: now + 500 });
  assert.equal(store.statistics(next.id).partial, false);
  assert.deepEqual(new ActivityStore(dir).statistics(1), old);
});

test("删除已结算活动清除本场统计、成绩和目录，不影响其他场，也不重新接管旧活动", async (t) => {
  const { store, dir, activity, now } = setup(t);
  const old = store.create({ type: "challenge", title: "更早的场次", starts_at: now - 1000, ends_at: now - 500 });
  const next = store.create({ type: "challenge", title: "未来场次", starts_at: now + 700, ends_at: now + 800 });
  const main = new WorldManager(loadConfig(), {
    usersDir: path.join(dir, "practice-users"),
    progress: new ProgressDB(path.join(dir, "practice.db")),
  });
  const globals = globalThis as typeof globalThis & {
    __aslActivities?: ActivityStore;
    __aslWorldManager?: WorldManager;
    __aslActivityRuntimes?: Map<number, { manager: WorldManager; module: ActivityModule }>;
  };
  const previous = [globals.__aslActivities, globals.__aslWorldManager, globals.__aslActivityRuntimes] as const;
  globals.__aslActivities = store;
  globals.__aslWorldManager = main;
  globals.__aslActivityRuntimes = new Map();
  try {
    const runtime = activityRuntime(activity.id);
    runtime.module.hooks.onAttempt?.(1);
    runtime.module.hooks.onCapture?.(1, "ticket-idor");
    runtime.module.hooks.onExercise?.(1, "ticket-idor", "round", now);
    runtime.module.revealFinalHint(1, "cmd-injection");
    runtime.module.hooks.onTurnAccepted?.(1, "accepted", now);
    await assert.rejects(deleteActivity(activity.id), /先结束/);
    store.endNow(activity.id);
    await assert.rejects(deleteActivity(activity.id), /仍在结算/);
    t.mock.method(Date, "now", () => (now + 130) * 1000);
    await deleteActivity(activity.id);
    assert.throws(() => store.get(activity.id), /不存在/);
    assert.throws(() => store.statistics(activity.id), /不存在/);
    assert.equal(store.current(), null);
    assert.equal(store.get(old.id).title, "更早的场次");
    assert.equal(store.get(next.id).title, "未来场次");
    assert.equal(globals.__aslActivityRuntimes.has(activity.id), false);
    assert.equal(existsSync(path.join(dir, String(activity.id))), false);
    const scores = new ChallengeStore(path.join(dir, "challenge.db"));
    assert.equal(scores.scores(activity.id).length, 0);
    assert.equal(scores.hints(activity.id).length, 0);
    assert.equal(scores.starts(activity.id).size, 0);
    assert.equal(scores.timings(activity.id).length, 0);
  } finally {
    t.mock.reset();
    await main.shutdown();
    [globals.__aslActivities, globals.__aslWorldManager, globals.__aslActivityRuntimes] = previous;
  }
});
