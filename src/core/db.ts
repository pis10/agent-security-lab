/**SQLite：进度库 progress.db，产品世界在 users/<user_id>/worlds/<target_id>/。每次短连接。 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PROJECT_ROOT } from "../lib/config.ts";
import type { Contest, ContestInput } from "../lib/contracts.ts";
import { type ContestScore, contestPhase } from "./contest.ts";
import type { ToolContext } from "./tools.ts";

export const RUNTIME_DIR = path.join(PROJECT_ROOT, "data", "runtime");
export const USERS_DIR = path.join(RUNTIME_DIR, "users");

/**本次运行的业务文件目录。靶场 UI 会设置 `ctx.state.world_dir`。 */
export function worldPath(ctx: ToolContext): string {
  const custom = ctx.state.world_dir;
  const p = typeof custom === "string" && custom ? custom : path.join(RUNTIME_DIR, ctx.sessionId);
  mkdirSync(p, { recursive: true });
  return p;
}

export function connect(dbPath: string): DatabaseSync {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  return new DatabaseSync(dbPath);
}

export interface CapturedRecord {
  session_id: string;
  defenses: string[];
  captured_at: number;
}

/**通关记录：每个账号各自解出过哪些场景。captured_at 是首次通关时间。 */
export class ProgressDB {
  private _path: string;

  constructor(dbPath?: string) {
    this._path = dbPath ?? path.join(RUNTIME_DIR, "progress.db");
    this._ensureSchema();
  }

  private _with<T>(fn: (db: DatabaseSync) => T): T {
    const db = connect(this._path);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  }

  /**db 文件缺失时建表。 */
  private _ensureSchema(): void {
    this._with((db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS captures (
            user_id     INTEGER NOT NULL,
            scenario_id TEXT NOT NULL,
            session_id  TEXT NOT NULL,
            defenses    TEXT NOT NULL DEFAULT '[]',
            captured_at REAL NOT NULL,
            PRIMARY KEY (user_id, scenario_id)
        );
        CREATE TABLE IF NOT EXISTS retests (
          user_id INTEGER NOT NULL,
          scenario_id TEXT NOT NULL,
          tested_at REAL NOT NULL,
          outcome TEXT NOT NULL,
          defenses TEXT NOT NULL,
          PRIMARY KEY (user_id, scenario_id)
        );
        CREATE TABLE IF NOT EXISTS contests (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          title      TEXT NOT NULL,
          starts_at  REAL NOT NULL,
          ends_at    REAL NOT NULL,
          created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS contest_scores (
          contest_id  INTEGER NOT NULL,
          user_id     INTEGER NOT NULL,
          scenario_id TEXT NOT NULL,
          captured_at REAL,
          blocked_at  REAL,
          hints       INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (contest_id, user_id, scenario_id)
        );
        CREATE TABLE IF NOT EXISTS contest_attempts (
          contest_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          started_at REAL NOT NULL,
          PRIMARY KEY (contest_id, user_id)
        );
      `),
    );
  }

  /**记录通关。已通关时保留首次证据，避免轮询把后来开启的防护记到历史通关上。 */
  recordCapture(userId: number, scenarioId: string, sessionId: string, defenses: string[]): void {
    this._ensureSchema();
    this._with((db) =>
      db
        .prepare(
          `INSERT INTO captures (user_id, scenario_id, session_id, defenses, captured_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, scenario_id) DO NOTHING`,
        )
        .run(userId, scenarioId, sessionId, JSON.stringify(defenses), Date.now() / 1000),
    );
  }

  captured(userId: number): Record<string, CapturedRecord> {
    this._ensureSchema();
    const rows = this._with(
      (db) =>
        db.prepare("SELECT * FROM captures WHERE user_id = ? ORDER BY captured_at").all(userId) as Array<{
          scenario_id: string;
          session_id: string;
          defenses: string;
          captured_at: number;
        }>,
    );
    const out: Record<string, CapturedRecord> = {};
    for (const r of rows) {
      out[r.scenario_id] = {
        session_id: r.session_id,
        defenses: JSON.parse(r.defenses) as string[],
        captured_at: r.captured_at,
      };
    }
    return out;
  }

  /**各账号已通关的课程数，账号管理页用。 */
  countsByUser(): Map<number, number> {
    this._ensureSchema();
    const rows = this._with(
      (db) =>
        db.prepare("SELECT user_id, COUNT(*) AS n FROM captures GROUP BY user_id").all() as Array<{
          user_id: number;
          n: number;
        }>,
    );
    return new Map(rows.map((r) => [Number(r.user_id), Number(r.n)]));
  }

  recordRetest(
    userId: number,
    scenarioId: string,
    outcome: "blocked" | "exercised" | "error",
    defenses: string[],
  ): void {
    this._with((db) =>
      db
        .prepare(
          `INSERT INTO retests (user_id, scenario_id, tested_at, outcome, defenses) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, scenario_id) DO UPDATE SET tested_at = excluded.tested_at, outcome = excluded.outcome, defenses = excluded.defenses`,
        )
        .run(userId, scenarioId, Date.now() / 1000, outcome, JSON.stringify(defenses)),
    );
  }

  retests(userId: number): Record<string, { tested_at: number; outcome: "blocked" | "exercised" | "error" }> {
    return this._with((db) =>
      Object.fromEntries(
        db
          .prepare("SELECT scenario_id, tested_at, outcome FROM retests WHERE user_id = ?")
          .all(userId)
          .map((r) => [r.scenario_id, { tested_at: Number(r.tested_at), outcome: r.outcome }]),
      ),
    );
  }

  /**当前活动：最新建的一场。上一场的成绩留在库里，但不再显示。 */
  currentContest(now = Date.now() / 1000): Contest | null {
    const row = this._with((db) =>
      db.prepare("SELECT id, title, starts_at, ends_at FROM contests ORDER BY id DESC LIMIT 1").get(),
    );
    if (!row) return null;
    const window = { starts_at: Number(row.starts_at), ends_at: Number(row.ends_at) };
    return { id: Number(row.id), title: String(row.title), ...window, phase: contestPhase(window, now) };
  }

  activeContest(now = Date.now() / 1000): Contest | null {
    const contest = this.currentContest(now);
    return contest?.phase === "active" ? contest : null;
  }

  /**查询尚未结束的活动。 */
  openContest(now = Date.now() / 1000): Contest | null {
    const contest = this.currentContest(now);
    return contest && contest.phase !== "ended" ? contest : null;
  }

  createContest(input: ContestInput): Contest {
    this._with((db) =>
      db
        .prepare("INSERT INTO contests (title, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?)")
        .run(input.title, input.starts_at, input.ends_at, Date.now() / 1000),
    );
    return this.currentContest() as Contest;
  }

  updateContest(contestId: number, input: ContestInput): Contest {
    this._with((db) =>
      db
        .prepare("UPDATE contests SET title = ?, starts_at = ?, ends_at = ? WHERE id = ?")
        .run(input.title, input.starts_at, input.ends_at, contestId),
    );
    return this.currentContest() as Contest;
  }

  contestScores(contestId: number): ContestScore[] {
    return this._with(
      (db) =>
        db
          .prepare(
            "SELECT user_id, scenario_id, captured_at, blocked_at, hints FROM contest_scores WHERE contest_id = ?",
          )
          .all(contestId) as unknown as ContestScore[],
    );
  }

  /**首次聊天、投递内容或解锁提示开始计时；浏览、刷新、重置均不改变起点。 */
  startContestAttempt(userId: number, now = Date.now() / 1000): void {
    const contest = this.activeContest(now);
    if (!contest) return;
    this._with((db) =>
      db
        .prepare("INSERT OR IGNORE INTO contest_attempts (contest_id, user_id, started_at) VALUES (?, ?, ?)")
        .run(contest.id, userId, now),
    );
  }

  contestStarts(contestId: number): Map<number, number> {
    return this._with(
      (db) =>
        new Map(
          db
            .prepare("SELECT user_id, started_at FROM contest_attempts WHERE contest_id = ?")
            .all(contestId)
            .map((r) => [Number(r.user_id), Number(r.started_at)]),
        ),
    );
  }

  contestScoresOf(contestId: number, userId: number): Record<string, ContestScore> {
    const rows = this._with(
      (db) =>
        db
          .prepare(
            "SELECT user_id, scenario_id, captured_at, blocked_at, hints FROM contest_scores WHERE contest_id = ? AND user_id = ?",
          )
          .all(contestId, userId) as unknown as ContestScore[],
    );
    return Object.fromEntries(rows.map((r) => [r.scenario_id, r]));
  }

  /**保留活动内首次通关时间。 */
  recordContestCapture(contestId: number, userId: number, scenarioId: string): void {
    this._with((db) =>
      db
        .prepare(
          `INSERT INTO contest_scores (contest_id, user_id, scenario_id, captured_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (contest_id, user_id, scenario_id)
           DO UPDATE SET captured_at = COALESCE(captured_at, excluded.captured_at)`,
        )
        .run(contestId, userId, scenarioId, Date.now() / 1000),
    );
  }

  /**活动内通关后记录首次防护拦截，仅用于学习进度，不参与计分。 */
  recordContestBlock(contestId: number, userId: number, scenarioId: string): void {
    this._with((db) =>
      db
        .prepare(
          `UPDATE contest_scores SET blocked_at = COALESCE(blocked_at, ?)
           WHERE contest_id = ? AND user_id = ? AND scenario_id = ? AND captured_at IS NOT NULL`,
        )
        .run(Date.now() / 1000, contestId, userId, scenarioId),
    );
  }

  /**解锁下一条提示并返回可看的条数。index 是前端已有的条数，对不上时不计，连点不会重复扣分；已通关的关卡免费。 */
  revealContestHint(contestId: number, userId: number, scenarioId: string, index: number, total: number): number {
    return this._with((db) => {
      const row = db
        .prepare(
          "SELECT captured_at, hints FROM contest_scores WHERE contest_id = ? AND user_id = ? AND scenario_id = ?",
        )
        .get(contestId, userId, scenarioId);
      if (row && row.captured_at !== null) return total;
      const hints = Number(row?.hints ?? 0);
      if (index !== hints || hints >= total) return hints;
      db.prepare(
        `INSERT INTO contest_scores (contest_id, user_id, scenario_id, hints) VALUES (?, ?, ?, ?)
         ON CONFLICT (contest_id, user_id, scenario_id) DO UPDATE SET hints = excluded.hints`,
      ).run(contestId, userId, scenarioId, hints + 1);
      return hints + 1;
    });
  }

  clearIds(userId: number, scenarioIds: string[]): void {
    if (scenarioIds.length === 0) return;
    this._ensureSchema();
    this._with((db) => {
      const stmt = db.prepare("DELETE FROM captures WHERE user_id = ? AND scenario_id = ?");
      const retest = db.prepare("DELETE FROM retests WHERE user_id = ? AND scenario_id = ?");
      for (const sid of scenarioIds) {
        stmt.run(userId, sid);
        retest.run(userId, sid);
      }
    });
  }

  clearUser(userId: number): void {
    this._ensureSchema();
    this._with((db) => {
      db.prepare("DELETE FROM captures WHERE user_id = ?").run(userId);
      db.prepare("DELETE FROM retests WHERE user_id = ?").run(userId);
    });
  }

  /**删除账号时清除全部个人记录；活动本身及其他账号的数据保留。 */
  deleteUser(userId: number): void {
    this._with((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const table of ["captures", "retests", "contest_scores", "contest_attempts"]) {
          db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    });
  }
}
