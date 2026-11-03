import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SCENARIOS } from "../scenarios/index.ts";
import { ProgressDB } from "./db.ts";
import { SettingsDB } from "./settings.ts";
import { scenarioForLearner, scenariosForLearner } from "./teaching.ts";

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
      assert.equal(
        scenarioForLearner(scenario, { answersVisible: true, isAdmin: false }).principle,
        scenario.principle,
      );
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

test("每关都声明复测工具", () => {
  for (const scenario of SCENARIOS) assert.ok(scenario.retest_tools.length > 0, scenario.id);
});

test("普通练习只按本人通关记录开放答案与提示", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-learning-"));
  try {
    const db = new ProgressDB(path.join(dir, "progress.db"));
    const scenario = SCENARIOS[0];
    const viewer = { id: 1, isAdmin: false, answersVisible: true };
    assert.equal(scenariosForLearner([scenario], viewer, db)[0].solution, undefined);
    db.recordCapture(1, scenario.id, "practice", []);
    const [visible] = scenariosForLearner([scenario], viewer, db);
    assert.equal(visible.solution, scenario.solution);
    assert.deepEqual(visible.hints, scenario.hints);
    assert.equal(visible.hints_locked, undefined);
    assert.equal(scenariosForLearner([scenario], { ...viewer, id: 2 }, db)[0].solution, undefined);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
