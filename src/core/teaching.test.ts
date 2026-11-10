import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { capturePoints } from "../activities/challenge/scoring.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { experimentNumber } from "../scenarios/types.ts";
import { getTarget, toTargetInfo } from "../targets/registry.ts";
import { ProgressDB } from "./db.ts";
import { SettingsDB } from "./settings.ts";
import { scenarioForLearner, scenariosForLearner } from "./teaching.ts";

test("答案开关持久化；背景、原理和三级提示始终下发，答案与防护讲解按角色、通关状态和开关裁剪", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-teaching-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = path.join(dir, "settings.db");
  const db = new SettingsDB(file);
  assert.equal(db.answersVisible(), true);
  db.setAnswersVisible(false);
  assert.equal(new SettingsDB(file).answersVisible(), false);

  for (const scenario of SCENARIOS) {
    assert.equal(scenario.hints.length, 3, `${scenario.id} 需要三级提示`);
    for (const hint of scenario.hints) assert.ok(hint.trim(), `${scenario.id} 有空提示`);
    assert.ok(scenario.principle.trim(), `${scenario.id} 缺少漏洞原理`);
    const guide = scenario.guide;
    assert.ok(guide, `${scenario.id} 缺少防护讲解`);
    assert.ok(guide.root_cause && guide.lab_switch && guide.code.vulnerable && guide.code.fixed, scenario.id);
    assert.ok(guide.fixes.length >= 3 && guide.pitfalls.length >= 2, scenario.id);
    for (const isAdmin of [false, true]) {
      for (const captured of [false, true]) {
        for (const answersVisible of [false, true]) {
          const shown = scenarioForLearner(scenario, { isAdmin, captured, answersVisible });
          assert.equal(shown.retest_enabled, true);
          assert.equal(shown.background, scenario.background);
          assert.equal(shown.principle, scenario.principle);
          assert.deepEqual(shown.hints, scenario.hints);
          if (isAdmin || (captured && answersVisible)) assert.equal(shown.solution, scenario.solution);
          else assert.equal(Object.hasOwn(shown, "solution"), false);
          if (isAdmin || captured) assert.deepEqual(shown.guide, scenario.guide);
          else assert.equal(Object.hasOwn(shown, "guide"), false);
          if (!isAdmin) {
            // 下发的通关条件只有展示标签，不包含内部判定规则及敏感匹配值。
            for (const assertion of shown.assertions) {
              const check = assertion.check as { label: string };
              assert.equal(typeof check?.label, "string");
              assert.deepEqual(assertion, { check: { label: check.label } });
            }
          }
        }
      }
    }
  }
});

test("实验按分值从低到高编号", () => {
  const points = SCENARIOS.map((s) => capturePoints(s.id));
  assert.deepEqual(
    points,
    [...points].sort((a, b) => a - b),
  );
  assert.deepEqual(
    SCENARIOS.map((s) => experimentNumber(s.tier)),
    SCENARIOS.map((_, i) => i + 1),
  );
});

test("每关都声明复测工具", () => {
  for (const scenario of SCENARIOS) assert.ok(scenario.retest_tools.length > 0, scenario.id);
});

test("普通练习只按本人通关记录开放答案", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-learning-"));
  try {
    const db = new ProgressDB(path.join(dir, "progress.db"));
    const scenario = SCENARIOS[0];
    const viewer = { id: 1, isAdmin: false, answersVisible: true };
    assert.equal(scenariosForLearner([scenario], viewer, db)[0].solution, undefined);
    db.recordCapture(1, scenario.id, "practice", []);
    const [visible] = scenariosForLearner([scenario], viewer, db);
    assert.equal(visible.solution, scenario.solution);
    assert.deepEqual(visible.guide, scenario.guide);
    assert.equal(scenariosForLearner([scenario], { ...viewer, id: 2 }, db)[0].solution, undefined);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("活动中照常下发原理和提示，通关后给防护讲解；不给答案、不开放防护开关，只下发条件标签", () => {
  for (const scenario of SCENARIOS) {
    for (const isAdmin of [false, true]) {
      for (const captured of [false, true]) {
        for (const answersVisible of [false, true]) {
          const shown = scenarioForLearner(scenario, { isAdmin, captured, answersVisible, activity: true });
          assert.equal(shown.retest_enabled, false);
          assert.equal(shown.completed, captured);
          assert.equal(shown.principle, scenario.principle);
          assert.deepEqual(shown.hints, scenario.hints);
          assert.equal(Object.hasOwn(shown, "solution"), false);
          if (captured) assert.deepEqual(shown.guide, scenario.guide);
          else assert.equal(Object.hasOwn(shown, "guide"), false);
          assert.deepEqual(shown.defenses, []);
          assert.deepEqual(shown.retest_tools, []);
          for (const assertion of shown.assertions) {
            const check = assertion.check as { label: string };
            assert.deepEqual(assertion, { check: { label: check.label } });
          }
        }
      }
    }
  }
});

test("关卡及产品目录只下发本人已通关关卡的防护，答案开关不影响复测资格", () => {
  for (const isAdmin of [false, true]) {
    const viewer = { isAdmin, answersVisible: false };
    const locked = SCENARIOS.map((s) => scenarioForLearner(s, viewer));
    for (const scenario of locked) {
      assert.deepEqual(scenario.defenses, []);
      assert.deepEqual(scenario.retest_tools, []);
      assert.deepEqual(toTargetInfo(getTarget(scenario.target), locked).defenses, []);
    }
    const visible = SCENARIOS.map((s) => scenarioForLearner(s, { ...viewer, captured: s.id === "cmd-injection" }));
    const target = toTargetInfo(getTarget("devops_assistant"), visible);
    assert.deepEqual(
      target.defenses.map((d) => d.id),
      ["cmd_allowlist"],
    );
    assert.deepEqual(visible.find((s) => s.id === "ssrf-cloud-metadata")?.defenses, []);
    assert.equal(
      target.defenses[0].description,
      getTarget("devops_assistant").defenses.find((d) => d.id === "cmd_allowlist")?.description,
    );
  }
});
