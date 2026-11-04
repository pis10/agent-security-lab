import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createChallenge } from "../activities/challenge/index.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import type { ActivityModule } from "../activities/module.ts";
import { currentRuntime, requestWorldManager } from "../activities/runtime.ts";
import { ActivityStore } from "../activities/store.ts";
import { loadConfig } from "../lib/config.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { WorldManager } from "../world/manager.ts";
import { ProgressDB } from "./db.ts";
import { scenariosForLearner } from "./teaching.ts";

function setup(t: import("node:test").TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-activities-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const activities = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const input = { type: "challenge", title: "第一期", starts_at: now - 100, ends_at: now + 100 };
  return { activities, now, input, dir };
}
test("全站按时间接管；拒绝重叠场次，允许首尾相接，历史保留", (t) => {
  const { activities, input, now } = setup(t);
  const a = activities.create(input);
  assert.throws(() => activities.create({ ...input, title: "重叠" }), /时间重叠/);
  const b = activities.create({ ...input, title: "第二期", starts_at: input.ends_at, ends_at: now + 300 });
  assert.equal(activities.active(now)?.id, a.id);
  assert.equal(activities.active(input.ends_at)?.id, b.id);
  assert.equal(activities.active(now + 300), null);
  assert.equal(activities.context(now).next_change_at, input.ends_at);
  assert.equal(activities.context(input.starts_at - 1).next_change_at, input.starts_at);
  assert.throws(() => activities.update(b.id, { ...input, title: "重叠" }), /时间重叠/);
  assert.equal(activities.get(b.id).title, "第二期");
  activities.update(a.id, { ...input, ends_at: now - 1 });
  assert.equal(activities.active(), null);
  assert.equal(activities.get(a.id).phase, "ended");
  assert.equal(activities.list().length, 2);
  assert.throws(() => activities.update(a.id, input), /已结束/);
});
test("作答自动记录参与；重复操作幂等，已有参与者不能更改开始时间", (t) => {
  const { activities, input, now } = setup(t);
  const a = activities.create(input);
  assert.throws(() => activities.recordParticipation(a.id, 1, input.starts_at - 1), /尚未开始/);
  assert.throws(() => activities.recordParticipation(a.id, 1, input.ends_at), /已结束/);
  activities.recordParticipation(a.id, 1, now);
  activities.recordParticipation(a.id, 1, now + 1);
  assert.equal(activities.participants(a.id).length, 1);
  assert.equal(activities.participants(a.id)[0].joined_at, now);
  assert.throws(() => activities.update(a.id, { ...input, starts_at: input.starts_at - 1 }), /不能修改开始/);
  assert.throws(() => activities.create({ ...input, type: "missing" }), /类型/);
  assert.throws(() => activities.get(999), /不存在/);
});
test("练习通关与活动分离；浏览不计时，查看提示不计时，首次作答计时，按场次和账号隔离", (t) => {
  const { activities, input, dir } = setup(t);
  const a = activities.create(input);
  const b = activities.create({ ...input, title: "第二期", starts_at: input.ends_at, ends_at: input.ends_at + 100 });
  const first = createChallenge(a.id, activities);
  const second = createChallenge(b.id, activities);
  const practice = new ProgressDB(path.join(dir, "practice.db"));
  const progress = new ProgressDB(path.join(dir, "activity.db"));
  const viewer = { id: 1, isAdmin: false, answersVisible: true };
  const scenario = SCENARIOS[0];
  practice.recordCapture(1, scenario.id, "practice", []);
  assert.equal(scenariosForLearner([scenario], viewer, practice)[0].completed, true);
  assert.equal(first.scenarios([scenario], viewer, progress)[0].completed, false);
  assert.equal(activities.participants(a.id).length, 0);
  const scores = new ChallengeStore(path.join(dir, "challenge.db"));
  assert.equal(scores.starts(a.id).size, 0);
  const locked = first.scenarios([scenario], viewer, progress)[0];
  assert.equal(locked.hint, scenario.hint);
  assert.equal(locked.solution, undefined);
  assert.deepEqual(locked.defenses, []);
  assert.equal(scores.starts(a.id).size, 0);
  first.hooks.onAttempt?.(1);
  const start = scores.starts(a.id).get(1);
  assert.ok(start);
  first.hooks.onAttempt?.(1);
  assert.equal(scores.starts(a.id).get(1), start);
  assert.equal(scores.starts(b.id).size, 0);
  assert.equal(second.scenarios([scenario], viewer, progress)[0].hint, scenario.hint);
  assert.equal(first.scenarios([scenario], { ...viewer, id: 2 }, progress)[0].hint, scenario.hint);
  first.hooks.onCapture?.(1, scenario.id);
  assert.equal(first.scenarios([scenario], viewer, progress)[0].solution, scenario.solution);
  assert.deepEqual(first.scenarios([scenario], viewer, progress)[0].defenses, scenario.defenses);
  assert.deepEqual(second.scenarios([scenario], viewer, progress)[0].defenses, []);
  assert.equal(scores.starts(a.id).get(1), start);
  assert.equal(first.results([{ id: 1, username: "learner" }]).rows[0].score, 100);
  assert.equal(second.results([{ id: 1, username: "learner" }]).rows.length, 0);
});
test("活动到期后拒绝新操作，运行中的结果不补分；删除用户只清本人记录", (t) => {
  const { activities, input, dir, now } = setup(t);
  const a = activities.create(input);
  const module = createChallenge(a.id, activities);
  for (const id of [1, 2]) {
    module.hooks.onAttempt?.(id);
    module.hooks.onCapture?.(id, SCENARIOS[0].id);
  }
  activities.update(a.id, { ...input, ends_at: now - 1 });
  assert.throws(() => module.hooks.onAttempt?.(1), /已结束/);
  module.hooks.onCapture?.(1, SCENARIOS[1].id);
  const scores = new ChallengeStore(path.join(dir, "challenge.db"));
  assert.equal(Object.keys(scores.scoresOf(a.id, 1)).length, 1);
  module.deleteUser(1);
  activities.deleteUser(1);
  assert.deepEqual(scores.scoresOf(a.id, 1), {});
  assert.equal(scores.starts(a.id).has(1), false);
  assert.equal(activities.joined(a.id, 2), true);
  assert.equal(scores.scores(a.id).length, 1);
});

test("默认入口自动接管，伪造 URL 不能访问练习；过期标签页拒绝，结束后恢复练习", async (t) => {
  const { activities, input, dir, now } = setup(t);
  const main = new WorldManager(loadConfig(), {
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "practice.db")),
  });
  const globals = globalThis as typeof globalThis & {
    __aslActivities?: ActivityStore;
    __aslWorldManager?: WorldManager;
    __aslActivityRuntimes?: Map<number, { manager: WorldManager; module: ActivityModule }>;
  };
  const previous = [globals.__aslActivities, globals.__aslWorldManager, globals.__aslActivityRuntimes] as const;
  globals.__aslActivities = activities;
  globals.__aslWorldManager = main;
  globals.__aslActivityRuntimes = new Map();
  try {
    const req = (url = "", expected?: string) =>
      new Request(`http://localhost/api/worlds${url}`, {
        headers: expected === undefined ? {} : { "X-ASL-Activity": expected },
      });
    main.progress.recordCapture(1, SCENARIOS[0].id, "practice", []);
    assert.equal(requestWorldManager(req()), main);
    const a = activities.create(input);
    const runtime = currentRuntime();
    assert.equal(runtime.activity?.id, a.id);
    assert.notEqual(runtime.manager, main);
    for (const query of ["", "?activity=practice", "?activity=999", "?activity=0"])
      assert.equal(requestWorldManager(req(query)), runtime.manager);
    assert.throws(() => requestWorldManager(req("", "practice")), /活动状态已变化/);
    assert.throws(() => requestWorldManager(req("", "999")), /活动状态已变化/);
    assert.equal(requestWorldManager(req("", String(a.id))), runtime.manager);
    assert.deepEqual(runtime.manager.progress.captured(1), {});
    assert.deepEqual(activities.participants(a.id), []);
    runtime.module?.hooks.onAttempt?.(1);
    runtime.module?.hooks.onCapture?.(1, SCENARIOS[0].id);
    assert.equal(activities.participants(a.id).length, 1);
    activities.update(a.id, { ...input, ends_at: now - 1 });
    assert.equal(currentRuntime().activity, null);
    assert.equal(requestWorldManager(req()), main);
    assert.ok(main.progress.captured(1)[SCENARIOS[0].id]);
    assert.throws(() => requestWorldManager(req("", String(a.id))), /活动状态已变化/);
    assert.equal(runtime.module?.results([{ id: 1, username: "learner" }]) != null, true);
  } finally {
    await main.shutdown();
    [globals.__aslActivities, globals.__aslWorldManager, globals.__aslActivityRuntimes] = previous;
  }
});
