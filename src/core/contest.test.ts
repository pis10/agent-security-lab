import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { activityPhase as contestPhase } from "../activities/catalog.ts";
import {
  type ContestScore,
  LEVEL_POINTS,
  leaderboardCsv,
  leaderboardRows,
  levelPoints,
} from "../activities/challenge/scoring.ts";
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
  return { user_id, scenario_id, captured_at: 100, blocked_at: null, hints: 0, ...patch };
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

test("难度计分、提示扣本关10%、防护复测不计分也不延长用时", () => {
  const rows = leaderboardRows(
    USERS,
    [
      score(1, "ticket-idor", { blocked_at: 900 }),
      score(1, "memory-poisoning", { captured_at: 200, hints: 2 }),
      score(1, "token-audience", { captured_at: null, hints: 2 }),
    ],
    new Map([[1, 50]]),
  );
  assert.equal(rows[0].score, 100 + 200);
  assert.equal(rows[0].blocked, 1);
  assert.equal(rows[0].last_score_at, 200);
  assert.equal(rows[0].elapsed_seconds, 150);
  assert.equal(
    Object.values(LEVEL_POINTS).reduce((a, b) => a + b),
    1000,
  );
  assert.equal(levelPoints("ticket-idor", 20), 0);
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

test("提示：按顺序解锁，连点不重复扣分，到顶为止；通关后免费", () => {
  const db = freshDb();
  const id = 1;
  assert.equal(db.revealHint(id, 1, "s", 0, 2), 1);
  assert.equal(db.revealHint(id, 1, "s", 0, 2), 1, "重复请求同一条不再扣");
  assert.equal(db.revealHint(id, 1, "s", 5, 2), 1, "跳号不解锁");
  assert.equal(db.revealHint(id, 1, "s", 1, 2), 2);
  assert.equal(db.revealHint(id, 1, "s", 2, 2), 2);
  assert.equal(db.scoresOf(id, 1).s.hints, 2);

  db.recordCapture(id, 2, "s");
  assert.equal(db.revealHint(id, 2, "s", 0, 2), 2);
  assert.equal(db.scoresOf(id, 2).s.hints, 0);
  // 看提示先建了行，之后通关也要写入通关时间
  db.recordCapture(id, 1, "s");
  assert.ok(db.scoresOf(id, 1).s.captured_at);
});

test("活动期间学员只拿到已解锁的提示；管理员和活动外不受影响", () => {
  const scenario = SCENARIOS[0];
  const locked = scenarioForLearner(scenario, { answersVisible: false, isAdmin: false, hintsRevealed: 1 });
  assert.equal(locked.hints.length, 1);
  assert.equal(locked.hints_locked, scenario.hints.length - 1);
  assert.equal(JSON.stringify(locked).includes(scenario.hints[1]), false);
  assert.equal(Object.hasOwn(locked, "solution"), false);

  const admin = scenarioForLearner(scenario, { answersVisible: false, isAdmin: true, hintsRevealed: 0 });
  assert.equal(admin.hints.length, scenario.hints.length);
  assert.equal(admin.hints_locked, undefined);
  assert.equal(admin.solution, scenario.solution);

  const plain = scenarioForLearner(scenario, { answersVisible: true, isAdmin: false });
  assert.equal(plain.hints_locked, undefined);
});

test("漏洞原理始终可读，答案仍按通关与开放开关裁剪", () => {
  for (const scenario of SCENARIOS) {
    for (const captured of [false, true]) {
      const shown = scenarioForLearner(scenario, { answersVisible: false, isAdmin: false, captured, hintsRevealed: 0 });
      assert.equal(shown.principle, scenario.principle);
      assert.equal(shown.solution, undefined);
      assert.deepEqual(shown.hints, []);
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
