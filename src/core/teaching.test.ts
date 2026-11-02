import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SCENARIOS } from "../scenarios/index.ts";
import { ProgressDB } from "./db.ts";
import { SettingsDB } from "./settings.ts";
import { revealScenarioHints, scenarioForLearner, scenariosForLearner, teachingCsv, teachingRows } from "./teaching.ts";

test("答案开关持久化；关闭时学员拿到的序列化数据没有 solution，仍保留分级提示，管理员不受影响", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-teaching-"));
  try {
    const file = path.join(dir, "settings.db");
    const db = new SettingsDB(file);
    assert.equal(db.answersVisible(), true);
    db.setAnswersVisible(false);
    assert.equal(new SettingsDB(file).answersVisible(), false);
    for (const scenario of SCENARIOS) {
      const redacted = scenarioForLearner(scenario, { answersVisible: db.answersVisible(), isAdmin: false });
      assert.equal(Object.hasOwn(redacted, "solution"), false);
      assert.equal(JSON.stringify(redacted).includes('"solution"'), false);
      assert.equal(redacted.hints.length, scenario.hints.length);
      assert.equal(
        scenarioForLearner(scenario, { answersVisible: true, isAdmin: false, captured: true }).solution,
        scenario.solution,
      );
      assert.equal(scenarioForLearner(scenario, { answersVisible: true, isAdmin: false }).solution, undefined);
      assert.equal(scenarioForLearner(scenario, { answersVisible: true, isAdmin: false }).principle, undefined);
      assert.equal(
        scenarioForLearner(scenario, { answersVisible: true, isAdmin: false, captured: true }).principle,
        scenario.principle,
      );
      assert.doesNotMatch(JSON.stringify(redacted.assertions), /contains|access_token|tenant_b/);
      // 管理员带课时始终能看到答案
      assert.equal(scenarioForLearner(scenario, { answersVisible: false, isAdmin: true }).solution, scenario.solution);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("教师数据仅以用户名标识学员，含每关状态；CSV 安全转义字段", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-teaching-"));
  try {
    const db = new ProgressDB(path.join(dir, "progress.db"));
    db.recordCapture(1, "ticket-idor", "u1:support_bot", []);
    db.recordRetest(1, "ticket-idor", "blocked", ["tenant_acl"]);
    const users = [
      { id: 1, username: '\t=HYPERLINK("evil")' },
      { id: 2, username: 'User,"B"\nSecond line' },
    ];
    const rows = teachingRows(users, SCENARIOS, db);
    assert.equal(rows.length, 10);
    assert.equal(rows[0].outcome, "blocked");
    assert.ok(rows[0].captured_at);
    assert.ok(rows[0].tested_at);
    assert.equal(rows[5].captured_at, null);
    assert.equal(rows[5].tested_at, null);
    const csv = teachingCsv(rows);
    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes('"\'\t=HYPERLINK(""evil"")"'));
    assert.ok(csv.includes('"User,""B""\nSecond line"'));
    assert.equal(Object.hasOwn(rows[0], "display_name"), false);
    assert.equal(csv.includes("姓名"), false);
    db.clearIds(2, ["ticket-idor"]);
    assert.ok(db.retests(1)["ticket-idor"]);
    db.clearIds(1, ["ticket-idor"]);
    assert.deepEqual(db.retests(1), {});
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("每关都声明复测工具", () => {
  for (const scenario of SCENARIOS) assert.ok(scenario.retest_tools.length > 0, scenario.id);
});

test("活动开始不重新锁住历史通关课程；提示免费且不启动计时", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-teaching-"));
  try {
    const db = new ProgressDB(path.join(dir, "progress.db"));
    const scenario = SCENARIOS[0];
    const viewer = { id: 1, isAdmin: false, answersVisible: true };
    db.recordCapture(viewer.id, scenario.id, "u1:support_bot", []);
    const now = Date.now() / 1000;
    const contest = db.createContest({ title: "练习活动", starts_at: now - 10, ends_at: now + 100 });

    const [visible] = scenariosForLearner([scenario], viewer, db);
    assert.equal(visible.completed, true);
    assert.equal(visible.solution, scenario.solution);
    assert.equal(visible.principle, scenario.principle);
    assert.deepEqual(visible.hints, scenario.hints);
    assert.equal(visible.hints_locked, undefined);
    assert.deepEqual(revealScenarioHints(scenario, viewer, 0, db), { hints: scenario.hints, hints_locked: 0 });
    assert.equal(db.contestStarts(contest.id).has(viewer.id), false);
    assert.deepEqual(db.contestScoresOf(contest.id, viewer.id), {});

    const [hidden] = scenariosForLearner([scenario], { ...viewer, answersVisible: false }, db);
    assert.equal(hidden.completed, true);
    assert.equal(hidden.solution, undefined);
    assert.equal(hidden.principle, scenario.principle);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("活动中未通关的提示仍逐条扣分计时，本场通关后重置不再收费", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-teaching-"));
  try {
    const db = new ProgressDB(path.join(dir, "progress.db"));
    const scenario = SCENARIOS[0];
    const viewer = { id: 1, isAdmin: false, answersVisible: true };
    const now = Date.now() / 1000;
    const contest = db.createContest({ title: "练习活动", starts_at: now - 10, ends_at: now + 100 });
    const [locked] = scenariosForLearner([scenario], viewer, db);
    assert.equal(locked.completed, false);
    assert.equal(locked.solution, undefined);
    assert.equal(locked.principle, undefined);
    assert.deepEqual(locked.hints, []);
    assert.equal(locked.hints_locked, scenario.hints.length);

    assert.deepEqual(revealScenarioHints(scenario, viewer, 0, db), {
      hints: scenario.hints.slice(0, 1),
      hints_locked: scenario.hints.length - 1,
    });
    const started = db.contestStarts(contest.id).get(viewer.id);
    assert.ok(started);
    assert.equal(db.contestScoresOf(contest.id, viewer.id)[scenario.id].hints, 1);

    db.recordCapture(viewer.id, scenario.id, "u1:support_bot", []);
    db.recordContestCapture(contest.id, viewer.id, scenario.id);
    db.clearIds(viewer.id, [scenario.id]);
    const [completed] = scenariosForLearner([scenario], viewer, db);
    assert.equal(completed.completed, true);
    assert.equal(completed.solution, scenario.solution);
    assert.deepEqual(completed.hints, scenario.hints);
    assert.deepEqual(revealScenarioHints(scenario, viewer, 1, db), { hints: scenario.hints, hints_locked: 0 });
    assert.equal(db.contestScoresOf(contest.id, viewer.id)[scenario.id].hints, 1);
    assert.equal(db.contestStarts(contest.id).get(viewer.id), started);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
