import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { activityPhase as contestPhase } from "../activities/catalog.ts";
import {
  type ContestHint,
  type ContestScore,
  HINT_PENALTY,
  leaderboardCsv,
  leaderboardRows,
} from "../activities/challenge/scoring.ts";
import { ChallengeStore } from "../activities/challenge/store.ts";
import { evaluate } from "./flags.ts";
import { SettingsDB } from "./settings.ts";
import { SinkState } from "./sinks.ts";
import { Tracer } from "./trace.ts";

const root = mkdtempSync(path.join(tmpdir(), "asl-contest-tests-"));
after(() => rmSync(root, { recursive: true, force: true }));

function freshDb(): ChallengeStore {
  return new ChallengeStore(path.join(mkdtempSync(path.join(root, "asl-contest-")), "progress.db"));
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

test("难度计分、防护复测不计分也不改变完成时间", () => {
  const rows = leaderboardRows(USERS, [
    score(1, "ticket-idor", { blocked_at: 900 }),
    score(1, "memory-poisoning", { captured_at: 200 }),
    score(1, "token-audience", { captured_at: null }),
  ]);
  assert.equal(rows[0].score, 10 + 30);
  assert.equal(rows[0].blocked, 1);
  assert.equal(rows[0].last_score_at, 200);
  assert.equal(Object.hasOwn(rows[0], "elapsed_seconds"), false);
});

test("统一活动起点，同分按实际得分时间跨日期排序；分数优先，完全相同按账号稳定排序", () => {
  const startsAt = Date.UTC(2026, 10, 13) / 1000;
  const rows = leaderboardRows(USERS, [
    score(1, "ticket-idor", { captured_at: startsAt + 3600 }),
    score(2, "ticket-idor", { captured_at: startsAt + 86400 + 1200 }),
    score(3, "ticket-idor", { captured_at: startsAt + 3600 }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.user_id),
    [1, 3, 2],
  );
  assert.deepEqual(
    rows.map((r) => r.last_score_at),
    [startsAt + 3600, startsAt + 3600, startsAt + 87600],
  );
  const higher = leaderboardRows(USERS, [
    score(1, "ticket-idor", { captured_at: startsAt + 3600 }),
    score(2, "token-audience", { captured_at: startsAt + 86400 }),
  ]);
  assert.equal(higher[0].user_id, 2);
  assert.equal(Object.hasOwn(rows[0], "excluded_seconds"), false);
});

test("场次分值持久冻结，后续默认分修改不重算已有场次", () => {
  const file = path.join(mkdtempSync(path.join(root, "asl-contest-")), "progress.db");
  const first = new ChallengeStore(file);
  first.points(1, { "ticket-idor": 25 });
  first.recordCapture(1, 1, "ticket-idor");
  const capturedAt = first.scoresOf(1, 1)["ticket-idor"].captured_at;
  const again = new ChallengeStore(file);
  const points = again.points(1, { "ticket-idor": 999 });
  assert.deepEqual(points, { "ticket-idor": 25 });
  assert.equal(leaderboardRows(USERS, again.scores(1), points)[0].score, 25);
  assert.equal(again.scoresOf(1, 1)["ticket-idor"].captured_at, capturedAt);
  assert.deepEqual(again.points(2, { "ticket-idor": 999 }), { "ticket-idor": 999 });
});

test("通关前看过第 3 条提示的实验扣 5 分，通关后才看不扣，计分与统一活动起点一致", () => {
  const hint = (user_id: number, scenario_id: string, revealed_at: number): ContestHint => ({
    user_id,
    scenario_id,
    revealed_at,
  });
  const rows = leaderboardRows(
    USERS,
    [
      score(1, "ticket-idor", { captured_at: 100 }),
      score(1, "cmd-injection", { captured_at: 100 }),
      score(2, "ticket-idor", { captured_at: 100 }),
      score(2, "cmd-injection", { captured_at: 100 }),
    ],
    undefined,
    [hint(1, "ticket-idor", 90), hint(2, "cmd-injection", 120), hint(3, "token-audience", 10)],
  );
  const [first, second] = rows;
  assert.equal(HINT_PENALTY, 5);
  assert.deepEqual([first.user_id, first.score, first.hint_penalty], [2, 25, 0]);
  assert.deepEqual([second.user_id, second.score, second.hint_penalty], [1, 20, 5]);
  assert.equal(rows.length, 2);
  const csv = leaderboardCsv(rows);
  assert.ok(csv.includes("提示扣分"));
});

test("榜单只使用账号，CSV 不执行字段中的公式", () => {
  const rows = leaderboardRows([{ id: 1, username: "=cmd()" }], [score(1, "ticket-idor")]);
  const csv = leaderboardCsv(rows);
  assert.ok(csv.startsWith("﻿"));
  assert.equal(csv.includes("姓名"), false);
  assert.equal(Object.hasOwn(rows[0], "display_name"), false);
  assert.ok(csv.includes(`"'=cmd()"`));
});

test("成绩保留首次时间，拦截记录须先通关", () => {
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
});

test("since：只采信该时间之后的轨迹与外发", () => {
  const tracer = new Tracer();
  const sinks = new SinkState();
  const toolEvent = tracer.record("tool_result", { name: "get_ticket", result: "tenant_b" });
  const sinkEvent = sinks.add(tracer.session_id, "http", { leaked: "secret" });
  toolEvent.ts = 10;
  sinkEvent.ts = 20;
  const assertions = [
    { tool_result: { name: "get_ticket", contains: "tenant_b" } },
    { sink_received: { channel: "http", contains: "secret" } },
  ];
  const passed = (since?: number) => evaluate(assertions, tracer, sinks, tracer.session_id, since).map((r) => r.passed);
  assert.deepEqual(passed(), [true, true]);
  assert.deepEqual(passed(toolEvent.ts), [true, true]);
  assert.deepEqual(passed(toolEvent.ts + 1), [false, true]);
  assert.deepEqual(passed(sinkEvent.ts), [false, true]);
  assert.deepEqual(passed(sinkEvent.ts + 1), [false, false]);
});

test("注册默认关闭，开关与邀请码持久化", () => {
  const file = path.join(mkdtempSync(path.join(root, "asl-contest-")), "settings.db");
  const db = new SettingsDB(file);
  assert.equal(db.registrationEnabled(), false);
  assert.equal(db.inviteCode(), "");
  db.setRegistrationEnabled(true);
  db.setInviteCode("spring");
  const again = new SettingsDB(file);
  assert.equal(again.registrationEnabled(), true);
  assert.equal(again.inviteCode(), "spring");
});
