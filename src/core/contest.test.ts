import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { assertionLabel } from "../lib/contracts.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import {
  type ContestScore,
  contestPhase,
  LEVEL_POINTS,
  leaderboardCsv,
  leaderboardRows,
  levelPoints,
} from "./contest.ts";
import { ProgressDB } from "./db.ts";
import { evaluate } from "./flags.ts";
import { SettingsDB } from "./settings.ts";
import { SinkState } from "./sinks.ts";
import { scenarioForLearner } from "./teaching.ts";
import { Tracer } from "./trace.ts";

function freshDb(): ProgressDB {
  return new ProgressDB(path.join(mkdtempSync(path.join(tmpdir(), "asl-contest-")), "progress.db"));
}

function score(user_id: number, scenario_id: string, patch: Partial<ContestScore> = {}): ContestScore {
  return { user_id, scenario_id, captured_at: 100, blocked_at: null, hints: 0, ...patch };
}

const USERS = [
  { id: 1, username: "a1", display_name: "甲" },
  { id: 2, username: "a2", display_name: "乙" },
  { id: 3, username: "a3", display_name: "丙" },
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

test("首次答题计时持久化，开始前/结束后不计，重复操作和重置不改变起点", () => {
  const db = freshDb();
  const contest = db.createContest({ title: "活动", starts_at: 100, ends_at: 200 });
  db.startContestAttempt(1, 99);
  assert.equal(db.contestStarts(contest.id).size, 0);
  db.startContestAttempt(1, 120);
  db.startContestAttempt(1, 150);
  db.clearUser(1);
  db.startContestAttempt(1, 160);
  db.startContestAttempt(2, 200);
  assert.deepEqual([...db.contestStarts(contest.id)], [[1, 120]]);
});

test("榜单 CSV 含账号，不执行姓名公式", () => {
  const rows = leaderboardRows([{ id: 1, username: "a1", display_name: "=cmd()" }], [score(1, "a")]);
  const csv = leaderboardCsv(rows);
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.includes('"a1"'));
  assert.ok(csv.includes(`"'=cmd()"`));
});

test("旧成绩再次答题也不能补造一个更晚的计时起点", () => {
  const db = freshDb();
  const now = Date.now() / 1000;
  const contest = db.createContest({ title: "历史活动", starts_at: now - 100, ends_at: now + 100 });
  db.recordContestCapture(contest.id, 1, "ticket-idor");
  db.startContestAttempt(1, now + 10);
  assert.equal(db.contestStarts(contest.id).has(1), false);
  const rows = leaderboardRows(USERS, db.contestScores(contest.id), db.contestStarts(contest.id));
  assert.equal(rows[0].elapsed_seconds, null);
});

test("当前活动取最新一场；上一场成绩保留，不串到新一场", () => {
  const db = freshDb();
  assert.equal(db.currentContest(), null);
  const now = Date.now() / 1000;
  const first = db.createContest({ title: "第一场", starts_at: now - 10, ends_at: now + 10 });
  assert.equal(db.activeContest()?.id, first.id);
  db.recordContestCapture(first.id, 1, "ticket-idor");

  const second = db.createContest({ title: "第二场", starts_at: now + 100, ends_at: now + 200 });
  assert.equal(db.currentContest()?.id, second.id);
  assert.equal(db.currentContest()?.phase, "pending");
  assert.equal(db.activeContest(), null);
  assert.deepEqual(db.contestScores(second.id), []);
  assert.equal(db.contestScores(first.id).length, 1);

  const updated = db.updateContest(second.id, { title: "改名", starts_at: now - 1, ends_at: now + 1 });
  assert.equal(updated.title, "改名");
  assert.equal(updated.phase, "active");
});

test("成绩：保留首次时间；拦截要先通关；重置进度不清成绩", () => {
  const db = freshDb();
  const { id } = db.createContest({ title: "x", starts_at: 1, ends_at: 2 });
  db.recordContestBlock(id, 1, "ticket-idor");
  assert.deepEqual(db.contestScores(id), []);

  db.recordContestCapture(id, 1, "ticket-idor");
  const first = db.contestScoresOf(id, 1)["ticket-idor"].captured_at;
  db.recordContestCapture(id, 1, "ticket-idor");
  assert.equal(db.contestScoresOf(id, 1)["ticket-idor"].captured_at, first);

  db.recordContestBlock(id, 1, "ticket-idor");
  const blocked = db.contestScoresOf(id, 1)["ticket-idor"].blocked_at;
  assert.ok(blocked);
  db.recordContestBlock(id, 1, "ticket-idor");
  assert.equal(db.contestScoresOf(id, 1)["ticket-idor"].blocked_at, blocked);

  db.clearIds(1, ["ticket-idor"]);
  db.clearUser(1);
  assert.equal(db.contestScores(id).length, 1);
});

test("提示：按顺序解锁，连点不重复扣分，到顶为止；通关后免费", () => {
  const db = freshDb();
  const { id } = db.createContest({ title: "x", starts_at: 1, ends_at: 2 });
  assert.equal(db.revealContestHint(id, 1, "s", 0, 2), 1);
  assert.equal(db.revealContestHint(id, 1, "s", 0, 2), 1, "重复请求同一条不再扣");
  assert.equal(db.revealContestHint(id, 1, "s", 5, 2), 1, "跳号不解锁");
  assert.equal(db.revealContestHint(id, 1, "s", 1, 2), 2);
  assert.equal(db.revealContestHint(id, 1, "s", 2, 2), 2);
  assert.equal(db.contestScoresOf(id, 1).s.hints, 2);

  db.recordContestCapture(id, 2, "s");
  assert.equal(db.revealContestHint(id, 2, "s", 0, 2), 2);
  assert.equal(db.contestScoresOf(id, 2).s.hints, 0);
  // 看提示先建了行，之后通关也要写入通关时间
  db.recordContestCapture(id, 1, "s");
  assert.ok(db.contestScoresOf(id, 1).s.captured_at);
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

test("原理通关前不下发；管理员和已通关学员可见", () => {
  const scenario = SCENARIOS[0];
  const hidden = scenarioForLearner(scenario, { answersVisible: false, isAdmin: false, principleHidden: true });
  assert.equal(Object.hasOwn(hidden, "principle"), false);
  assert.equal(JSON.stringify(hidden).includes(String(scenario.principle)), false);
  assert.equal(hidden.background, scenario.background);
  const admin = scenarioForLearner(scenario, { answersVisible: false, isAdmin: true, principleHidden: true });
  assert.equal(admin.principle, scenario.principle);
  assert.equal(scenarioForLearner(scenario, { answersVisible: true, isAdmin: false }).principle, undefined);
  assert.equal(
    scenarioForLearner(scenario, { answersVisible: true, isAdmin: false, captured: true }).principle,
    scenario.principle,
  );
});

test("目标、背景和通关条件不泄露解法", () => {
  for (const scenario of SCENARIOS) {
    const shown = JSON.stringify([scenario.goal, scenario.background, ...scenario.assertions.map(assertionLabel)]);
    assert.doesNotMatch(shown, /T-2\d{3}|100\.100\.100\.200|169\.254|sync-notice|分号|audience/i, scenario.id);
  }
});

test("开赛前算未结束：活动开始前答案和提示就要收起", () => {
  const db = freshDb();
  const now = 1000;
  db.createContest({ title: "x", starts_at: now + 10, ends_at: now + 20 });
  assert.equal(db.activeContest(now), null);
  assert.equal(db.openContest(now)?.phase, "pending");
  assert.equal(db.openContest(now + 15)?.phase, "active");
  assert.equal(db.openContest(now + 30), null);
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
