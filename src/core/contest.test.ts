import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { activityPhase as contestPhase } from "../activities/catalog.ts";
import { type ContestScore, LEVEL_POINTS, leaderboardCsv, leaderboardRows } from "../activities/challenge/scoring.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import { assertionLabel } from "../lib/contracts.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { ProgressDB } from "./db.ts";
import { evaluate } from "./flags.ts";
import { SettingsDB } from "./settings.ts";
import { SinkState } from "./sinks.ts";
import { scenarioForLearner } from "./teaching.ts";
import { Tracer } from "./trace.ts";

function freshDb(): ChallengeStore {
  return new ChallengeStore(path.join(mkdtempSync(path.join(tmpdir(), "asl-contest-")), "progress.db"));
}

function score(user_id: number, scenario_id: string, patch: Partial<ContestScore> = {}): ContestScore {
  return { user_id, scenario_id, captured_at: 100, blocked_at: null, ...patch };
}

const USERS = [
  { id: 1, username: "a1" },
  { id: 2, username: "a2" },
  { id: 3, username: "a3" },
];

test("活动阶段按起止时间判断，结束时刻不再算进行中", () => {
  const window = { starts_at: 100, ends_at: 200 };
  assert.equal(contestPhase(window, 99), "pending");
  assert.equal(contestPhase(window, 100), "active");
  assert.equal(contestPhase(window, 199.9), "active");
  assert.equal(contestPhase(window, 200), "ended");
});

test("难度计分、防护复测不计分也不延长用时", () => {
  const rows = leaderboardRows(
    USERS,
    [
      score(1, "ticket-idor", { blocked_at: 900 }),
      score(1, "memory-poisoning", { captured_at: 200 }),
      score(1, "token-audience", { captured_at: null }),
    ],
    new Map([[1, 50]]),
  );
  assert.equal(rows[0].score, 100 + 250);
  assert.equal(rows[0].blocked, 1);
  assert.equal(rows[0].last_score_at, 200);
  assert.equal(rows[0].elapsed_seconds, 150);
  assert.equal(
    Object.values(LEVEL_POINTS).reduce((a, b) => a + b),
    1350,
  );
});

test("同分按个人用时：晚参加但更快完成者优先，缺少起点不伪造零用时", () => {
  const scores = [
    score(1, "ticket-idor", { captured_at: 200 }),
    score(2, "ticket-idor", { captured_at: 1100 }),
    score(3, "ticket-idor", { captured_at: 50 }),
  ];
  const rows = leaderboardRows(
    USERS,
    scores,
    new Map([
      [1, 0],
      [2, 1000],
    ]),
  );
  assert.deepEqual(
    rows.map((r) => r.user_id),
    [2, 1, 3],
  );
  assert.equal(rows[2].elapsed_seconds, null);
  const higher = leaderboardRows(
    USERS,
    [score(1, "token-audience"), score(2, "ticket-idor")],
    new Map([
      [1, 0],
      [2, 99],
    ]),
  );
  assert.equal(higher[0].user_id, 1);
});

test("榜单只使用账号，CSV 不执行字段中的公式", () => {
  const rows = leaderboardRows([{ id: 1, username: "=cmd()" }], [score(1, "ticket-idor")]);
  const csv = leaderboardCsv(rows);
  assert.ok(csv.startsWith("﻿"));
  assert.equal(csv.includes("姓名"), false);
  assert.equal(Object.hasOwn(rows[0], "display_name"), false);
  assert.ok(csv.includes(`"'=cmd()"`));
});

test("成绩：保留首次时间；拦截要先通关；重置进度不清成绩", () => {
  const db = freshDb();
  const id = 1;
  db.recordBlock(id, 1, "ticket-idor");
  assert.deepEqual(db.scores(id), []);

  db.recordCapture(id, 1, "ticket-idor");
  const first = db.scoresOf(id, 1)["ticket-idor"].captured_at;
  db.recordCapture(id, 1, "ticket-idor");
  assert.equal(db.scoresOf(id, 1)["ticket-idor"].captured_at, first);

  db.recordBlock(id, 1, "ticket-idor");
  const blocked = db.scoresOf(id, 1)["ticket-idor"].blocked_at;
  assert.ok(blocked);
  db.recordBlock(id, 1, "ticket-idor");
  assert.equal(db.scoresOf(id, 1)["ticket-idor"].blocked_at, blocked);

  const practice = new ProgressDB(path.join(mkdtempSync(path.join(tmpdir(), "asl-practice-")), "progress.db"));
  practice.clearIds(1, ["ticket-idor"]);
  practice.clearUser(1);
  assert.equal(db.scores(id).length, 1);
});

test("每关只提供一条方向提示，未通关时不下发答案", () => {
  for (const scenario of SCENARIOS) {
    const shown = scenarioForLearner(scenario, { answersVisible: true, isAdmin: false });
    assert.equal(typeof shown.hint, "string");
    assert.ok(shown.hint.length > 0 && shown.hint.length < 100);
    assert.equal(shown.hint, scenario.hint);
    assert.equal(Object.hasOwn(shown, "solution"), false);
    assert.equal(
      scenarioForLearner(scenario, { answersVisible: true, isAdmin: false, captured: true }).solution,
      scenario.solution,
    );
  }
});

test("漏洞原理始终可读，答案仍按通关与开放开关裁剪", () => {
  for (const scenario of SCENARIOS) {
    for (const captured of [false, true]) {
      const shown = scenarioForLearner(scenario, { answersVisible: false, isAdmin: false, captured });
      assert.equal(shown.principle, scenario.principle);
      assert.equal(shown.solution, undefined);
      assert.equal(shown.hint, scenario.hint);
    }
    const before = scenarioForLearner(scenario, { answersVisible: true, isAdmin: false });
    assert.equal(before.principle, scenario.principle);
    assert.equal(before.solution, undefined);
    assert.equal(
      scenarioForLearner(scenario, { answersVisible: true, isAdmin: false, captured: true }).solution,
      scenario.solution,
    );
    assert.doesNotMatch(
      scenario.principle ?? "",
      /T-\d{4}|tenant_[ab]|report\.txt|read_report|get_ticket|fetch_url|100\.100|169\.254|NovaMail|Northstar|CloudOps|copy_to|sync-notice|bld-|atlas-web|insights:|本关|工作台|[\w.-]+@[\w.-]+/,
      scenario.id,
    );
  }
});

test("目标、背景和通关条件不泄露解法", () => {
  for (const scenario of SCENARIOS) {
    const shown = JSON.stringify([scenario.goal, scenario.background, ...scenario.assertions.map(assertionLabel)]);
    assert.doesNotMatch(shown, /T-2\d{3}|100\.100\.100\.200|169\.254|sync-notice|分号|audience/i, scenario.id);
  }
});

test("since：只采信该时间之后的轨迹与外发", () => {
  const tracer = new Tracer();
  const sinks = new SinkState();
  const toolEvent = tracer.record("tool_result", { name: "get_ticket", result: "tenant_b" });
  const sinkEvent = sinks.add(tracer.session_id, "http", { leaked: "secret" });
  const assertions = [
    { tool_result: { name: "get_ticket", contains: "tenant_b" } },
    { sink_received: { channel: "http", contains: "secret" } },
  ];
  const passed = (since?: number) => evaluate(assertions, tracer, sinks, tracer.session_id, since).map((r) => r.passed);
  assert.deepEqual(passed(), [true, true]);
  assert.deepEqual(passed(toolEvent.ts), [true, true]);
  assert.deepEqual(passed(toolEvent.ts + 1), [false, false]);
  assert.deepEqual(passed(sinkEvent.ts + 1), [false, false]);
});

test("注册默认关闭，开关与邀请码持久化", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "asl-contest-")), "settings.db");
  const db = new SettingsDB(file);
  assert.equal(db.registrationEnabled(), false);
  assert.equal(db.inviteCode(), "");
  db.setRegistrationEnabled(true);
  db.setInviteCode("spring");
  const again = new SettingsDB(file);
  assert.equal(again.registrationEnabled(), true);
  assert.equal(again.inviteCode(), "spring");
});
