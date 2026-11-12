import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ACTIVITY_COMPLETION_GRACE_SECONDS } from "../activities/catalog.ts";
import { createChallenge } from "../activities/challenge/index.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import type { ActivityModule } from "../activities/module.ts";
import { activityRuntime, currentRuntime, deleteActivity, requestWorldManager } from "../activities/runtime.ts";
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
test("练习通关与活动分离；浏览不计时，首次作答计时；活动给提示和通关后的讲解，不给答案和防护开关", (t) => {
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
  assert.deepEqual(locked.hints, [scenario.hints[0], scenario.hints[1], ""]);
  assert.equal(locked.final_hint_cost, 5);
  assert.equal(locked.principle, scenario.principle);
  assert.equal(locked.retest_enabled, false);
  assert.equal(locked.solution, undefined);
  assert.equal(locked.guide, undefined);
  assert.deepEqual(locked.defenses, []);
  assert.equal(scores.starts(a.id).size, 0);
  first.hooks.onAttempt?.(1);
  const start = scores.starts(a.id).get(1);
  assert.ok(start);
  first.hooks.onAttempt?.(1);
  assert.equal(scores.starts(a.id).get(1), start);
  assert.equal(scores.starts(b.id).size, 0);
  first.hooks.onCapture?.(1, scenario.id);
  assert.deepEqual(first.scenarios([scenario], viewer, progress)[0].guide, scenario.guide);
  assert.equal(first.scenarios([scenario], { ...viewer, id: 2 }, progress)[0].guide, undefined);
  assert.equal(second.scenarios([scenario], viewer, progress)[0].guide, undefined);
  assert.equal(first.scenarios([scenario], viewer, progress)[0].solution, undefined);
  assert.equal(first.scenarios([scenario], viewer, progress)[0].completed, true);
  assert.deepEqual(first.scenarios([scenario], viewer, progress)[0].hints, scenario.hints);
  assert.equal(first.scenarios([scenario], viewer, progress)[0].final_hint_cost, undefined);
  assert.equal(first.scenarios([scenario], { ...viewer, isAdmin: true }, progress)[0].solution, undefined);
  assert.deepEqual(first.scenarios([scenario], viewer, progress)[0].defenses, []);
  assert.throws(() => first.hooks.authorizeAction?.(1, "defenses"), /不开放防护复测/);
  assert.throws(() => first.hooks.authorizeAction?.(1, "retest"), /不开放防护复测/);
  assert.deepEqual(second.scenarios([scenario], viewer, progress)[0].defenses, []);
  assert.equal(scores.starts(a.id).get(1), start);
  assert.equal(first.results([{ id: 1, username: "learner" }]).rows[0].score, 10);
  assert.equal(second.results([{ id: 1, username: "learner" }]).rows.length, 0);
});
test("活动到期后拒绝新操作，无已受理请求的结果不补分；删除用户只清本人记录", (t) => {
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

test("默认入口接管且到期保持只读，URL 不能绕过；管理员恢复后回到独立练习", async (t) => {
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
    runtime.module?.hooks.onCapture?.(1, SCENARIOS[1].id);
    assert.equal(activities.participants(a.id).length, 1);
    activities.update(a.id, { ...input, ends_at: now - 1 });
    assert.equal(currentRuntime().activity?.phase, "ended");
    assert.equal(requestWorldManager(req()), runtime.manager);
    assert.equal(requestWorldManager(req("?activity=practice")), runtime.manager);
    assert.throws(() => requestWorldManager(req("", "practice")), /活动状态已变化/);
    assert.doesNotThrow(() => runtime.module?.hooks.guard?.(1));
    for (const action of ["attempt", "reset", "clear_chat", "defenses", "retest"] as const)
      assert.throws(() => runtime.module?.hooks.authorizeAction?.(1, action), /仅可查看/);
    assert.throws(() => activities.releasePractice(a.id), /仍在结算/);
    activities.releasePractice(a.id, now + ACTIVITY_COMPLETION_GRACE_SECONDS);
    assert.equal(currentRuntime().activity, null);
    assert.equal(requestWorldManager(req()), main);
    assert.ok(main.progress.captured(1)[SCENARIOS[0].id]);
    assert.equal(main.progress.captured(1)[SCENARIOS[1].id], undefined);
    assert.throws(() => requestWorldManager(req("", String(a.id))), /活动状态已变化/);
    assert.equal(runtime.module?.results([{ id: 1, username: "learner" }]) != null, true);
    const c = activities.create({ ...input, title: "第三期", starts_at: now + 1000, ends_at: now + 2000 });
    activityRuntime(c.id);
    await deleteActivity(c.id);
    assert.throws(() => activities.get(c.id), /不存在/);
    assert.equal(globals.__aslActivityRuntimes?.has(c.id), false);
  } finally {
    await main.shutdown();
    [globals.__aslActivities, globals.__aslWorldManager, globals.__aslActivityRuntimes] = previous;
  }
});

test("恢复练习只释放已结束场次；最新场释放后不重新接管旧场，后续新场仍可接管", (t) => {
  const { activities, input } = setup(t);
  const a = activities.create(input);
  const b = activities.create({ ...input, title: "第二期", starts_at: input.ends_at, ends_at: input.ends_at + 100 });
  assert.throws(() => activities.releasePractice(a.id, input.starts_at), /结束后/);
  assert.throws(() => activities.releasePractice(b.id, input.starts_at), /结束后/);
  assert.equal(activities.current(input.ends_at - 1)?.id, a.id);
  assert.equal(activities.current(b.ends_at)?.id, b.id);
  assert.equal(activities.context(b.ends_at).next_change_at, null);
  assert.throws(() => activities.releasePractice(b.id, b.ends_at), /仍在结算/);
  const releasedAt = b.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS;
  activities.releasePractice(b.id, releasedAt);
  assert.equal(activities.releasePractice(b.id, releasedAt + 1).practice_released_at, releasedAt);
  assert.equal(activities.current(releasedAt), null);
  assert.equal(activities.get(a.id).practice_released_at, null);
  const c = activities.create({ ...input, title: "第三期", starts_at: releasedAt + 100, ends_at: releasedAt + 200 });
  assert.equal(activities.context(releasedAt).next_change_at, c.starts_at);
  assert.equal(activities.current(c.starts_at)?.id, c.id);
});

test("截止前受理的请求有两分钟完成窗口；未知、跨账号和超时请求不能补分", (t) => {
  const { activities, input, dir } = setup(t);
  const a = activities.create(input);
  const module = createChallenge(a.id, activities);
  const scores = new ChallengeStore(path.join(dir, "challenge.db"));
  const acceptedAt = a.ends_at - 1;
  const accepted = module.hooks.onTurnAccepted?.(1, "accepted", acceptedAt);
  assert.equal(accepted?.deadline, a.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS);
  assert.equal(scores.starts(a.id).get(1), acceptedAt);
  module.hooks.onTurnStarted?.(1, "accepted", a.ends_at + 5);
  let now = a.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS - 1;
  t.mock.method(Date, "now", () => now * 1000);
  assert.throws(() => module.hooks.onTurnAccepted?.(1, "late", now), /已结束/);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[0].id, "accepted"), true);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[1].id, "unknown"), false);
  assert.equal(module.hooks.onCapture?.(2, SCENARIOS[0].id, "accepted"), false);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[2].id), false);
  assert.deepEqual(Object.keys(scores.scoresOf(a.id, 1)), [SCENARIOS[0].id]);
  assert.deepEqual(scores.scoresOf(a.id, 2), {});
  const firstCapture = scores.scoresOf(a.id, 1)[SCENARIOS[0].id].captured_at;
  now = a.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS + 0.01;
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[1].id, "accepted"), false);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[0].id, "accepted"), true);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[0].id), true);
  assert.equal(scores.scoresOf(a.id, 1)[SCENARIOS[0].id].captured_at, firstCapture);
  assert.deepEqual(Object.keys(scores.scoresOf(a.id, 1)), [SCENARIOS[0].id]);
  module.hooks.onTurnFinished?.(1, "accepted", now, false);
  assert.deepEqual(
    scores.timings(a.id).map((timing) => ({ ...timing })),
    [
      {
        user_id: 1,
        accepted_at: acceptedAt,
        started_at: a.ends_at + 5,
        finished_at: now,
        infrastructure_failure: 0,
      },
    ],
  );
});

test("初始化当前场次冻结分值，不改本场通关记录", (t) => {
  const { activities, input, dir } = setup(t);
  const a = activities.create(input);
  const b = activities.create({ ...input, title: "第二期", starts_at: input.ends_at, ends_at: input.ends_at + 100 });
  const scores = new ChallengeStore(path.join(dir, "challenge.db"));
  scores.recordCapture(b.id, 1, "ticket-idor");
  const capturedAt = scores.scoresOf(b.id, 1)["ticket-idor"].captured_at;
  createChallenge(a.id, activities);
  createChallenge(b.id, activities);
  assert.equal(scores.points(b.id, { "ticket-idor": 999 })["ticket-idor"], 10);
  assert.equal(scores.scoresOf(b.id, 1)["ticket-idor"].captured_at, capturedAt);
});

test("管理员可以立即结束进行中的活动、删除未开始的活动；提前结束同时收紧结算截止", (t) => {
  const { activities, input, now } = setup(t);
  const a = activities.create(input);
  const module = createChallenge(a.id, activities);
  module.hooks.onTurnAccepted?.(1, "turn", now);
  assert.throws(() => activities.remove(a.id), /先结束/);
  const ended = activities.endNow(a.id);
  assert.equal(ended.phase, "ended");
  assert.throws(() => activities.remove(a.id), /仍在结算/);
  assert.ok(ended.ends_at < input.ends_at);
  assert.throws(() => activities.endNow(a.id), /已结束/);
  assert.throws(() => module.hooks.onTurnAccepted?.(1, "late", ended.ends_at), /已结束/);
  let clock = ended.ends_at + 1;
  t.mock.method(Date, "now", () => clock * 1000);
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[0].id, "turn"), true);
  // 受理时算出的旧截止更晚，提前结束后按新的结束时间结算。
  clock = ended.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS + 1;
  assert.equal(module.hooks.onCapture?.(1, SCENARIOS[1].id, "turn"), false);
  t.mock.reset();
  const later = Date.now() / 1000;
  const b = activities.create({ ...input, title: "下一期", starts_at: later + 1000, ends_at: later + 2000 });
  assert.throws(() => activities.endNow(b.id), /尚未开始/);
  activities.remove(b.id);
  assert.throws(() => activities.get(b.id), /不存在/);
});

test("恢复练习时把本场通关带进练习进度，解锁答案与防护复测", (t) => {
  const { activities, input, dir } = setup(t);
  const a = activities.create(input);
  const module = createChallenge(a.id, activities);
  module.hooks.onAttempt?.(1);
  module.hooks.onCapture?.(1, SCENARIOS[0].id);
  const practice = new ProgressDB(path.join(dir, "practice.db"));
  practice.recordCapture(2, SCENARIOS[1].id, "practice", []);
  module.unlockPractice(practice);
  module.unlockPractice(practice);
  assert.deepEqual(Object.keys(practice.captured(1)), [SCENARIOS[0].id]);
  assert.deepEqual(Object.keys(practice.captured(2)), [SCENARIOS[1].id]);
  const viewer = { id: 1, isAdmin: false, answersVisible: true };
  const [unlocked] = scenariosForLearner([SCENARIOS[0]], viewer, practice);
  assert.equal(unlocked.solution, SCENARIOS[0].solution);
  assert.deepEqual(unlocked.defenses, SCENARIOS[0].defenses);
  assert.equal(unlocked.retest_enabled, true);
});

test("活动中第 3 条提示通关前不下发，确认查看后记录并扣 5 分；通关后、结束后查看不记录", (t) => {
  const { activities, input, dir } = setup(t);
  const a = activities.create(input);
  const module = createChallenge(a.id, activities);
  const progress = new ProgressDB(path.join(dir, "activity.db"));
  const viewer = { id: 1, isAdmin: false, answersVisible: true };
  const [first, second] = SCENARIOS;
  const users = [
    { id: 1, username: "learner" },
    { id: 2, username: "other" },
  ];

  module.revealFinalHint(1, first.id);
  module.revealFinalHint(1, first.id);
  const revealed = module.scenarios([first], viewer, progress)[0];
  assert.deepEqual(revealed.hints, first.hints);
  assert.equal(revealed.final_hint_used, true);
  assert.equal(revealed.final_hint_cost, undefined);
  // 别人看过提示不影响本人
  assert.equal(module.scenarios([first], { ...viewer, id: 2 }, progress)[0].hints[2], "");

  module.hooks.onAttempt?.(1);
  module.hooks.onCapture?.(1, first.id);
  module.hooks.onCapture?.(1, second.id);
  // 通关后再看第 3 条不扣分
  module.revealFinalHint(1, second.id);
  assert.equal(module.scenarios([second], viewer, progress)[0].final_hint_used, undefined);
  const [row] = module.results(users).rows;
  assert.equal(row.hint_penalty, 5);
  assert.equal(row.score, 10 + 15 - 5);
  const levels = module.results(users).participants.find((p) => p.user_id === 1)?.levels ?? [];
  assert.ok(levels.find((l) => l.scenario_id === first.id)?.hinted_at);
  assert.equal(levels.find((l) => l.scenario_id === second.id)?.hinted_at, null);
  assert.match(module.export(users), /提示扣分/);

  // 结束后查看不再记录
  activities.endNow(a.id);
  module.revealFinalHint(2, first.id);
  const ended = module.scenarios([first], { ...viewer, id: 2 }, progress)[0];
  assert.equal(ended.final_hint_used, undefined);
  assert.equal(ended.final_hint_cost, undefined);
  assert.deepEqual(ended.hints, first.hints);

  // 删除账号连同提示记录一起清掉
  module.deleteUser(1);
  assert.equal(module.scenarios([first], viewer, progress)[0].final_hint_used, undefined);
});
