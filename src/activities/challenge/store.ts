import type { DatabaseSync } from "node:sqlite";
import { connect } from "../../core/db.ts";
import { type ContestHint, type ContestScore, LEVEL_POINTS, type TurnTiming } from "./scoring.ts";

/**此活动类型自己的成绩存储。活动之间按 id 隔离，重置场景不清成绩。 */
export class ChallengeStore {
  private file: string;
  constructor(file: string, existingContestIds: number[] = []) {
    this.file = file;
    this._with((db) => {
      db.exec(`
   CREATE TABLE IF NOT EXISTS contest_scores (
    contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scenario_id TEXT NOT NULL,
    captured_at REAL, blocked_at REAL,
    PRIMARY KEY (contest_id,user_id,scenario_id)
   );
   CREATE TABLE IF NOT EXISTS contest_attempts (
    contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL, started_at REAL NOT NULL,
    PRIMARY KEY (contest_id,user_id)
   );
   CREATE TABLE IF NOT EXISTS contest_rules (
    contest_id INTEGER PRIMARY KEY, points_json TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS contest_turns (
    turn_id TEXT PRIMARY KEY, contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    accepted_at REAL NOT NULL, deadline REAL NOT NULL, started_at REAL, finished_at REAL,
    infrastructure_failure INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE IF NOT EXISTS contest_hints (
    contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scenario_id TEXT NOT NULL, revealed_at REAL NOT NULL,
    PRIMARY KEY (contest_id,user_id,scenario_id)
   );
  `);
      // 部署后首次初始化统一补齐已有场次；以后改分也不会重算未访问的历史场次。
      const insert = db.prepare("INSERT OR IGNORE INTO contest_rules (contest_id, points_json) VALUES (?, ?)");
      const points = JSON.stringify(LEVEL_POINTS);
      for (const id of existingContestIds) insert.run(id, points);
    });
  }
  private _with<T>(fn: (db: DatabaseSync) => T): T {
    const db = connect(this.file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  }
  deleteUser(userId: number) {
    this._with((db) => {
      db.prepare("DELETE FROM contest_scores WHERE user_id = ?").run(userId);
      db.prepare("DELETE FROM contest_attempts WHERE user_id = ?").run(userId);
      db.prepare("DELETE FROM contest_turns WHERE user_id = ?").run(userId);
      db.prepare("DELETE FROM contest_hints WHERE user_id = ?").run(userId);
    });
  }
  deleteActivity(contestId: number): void {
    this._with((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const table of ["contest_scores", "contest_attempts", "contest_rules", "contest_turns", "contest_hints"])
          db.prepare(`DELETE FROM ${table} WHERE contest_id=?`).run(contestId);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
  }
  /**新场创建时冻结，不改已有通关时间或记录。 */
  points(contestId: number, defaults = LEVEL_POINTS): Record<string, number> {
    return this._with((db) => {
      db.prepare("INSERT OR IGNORE INTO contest_rules (contest_id, points_json) VALUES (?, ?)").run(
        contestId,
        JSON.stringify(defaults),
      );
      const row = db.prepare("SELECT points_json FROM contest_rules WHERE contest_id=?").get(contestId) as {
        points_json: string;
      };
      return JSON.parse(String(row.points_json));
    });
  }
  acceptTurn(contestId: number, userId: number, turnId: string, acceptedAt: number, deadline: number): void {
    this._with((db) =>
      db
        .prepare("INSERT INTO contest_turns (turn_id,contest_id,user_id,accepted_at,deadline) VALUES (?,?,?,?,?)")
        .run(turnId, contestId, userId, acceptedAt, deadline),
    );
  }
  startTurn(contestId: number, userId: number, turnId: string, startedAt: number): void {
    this._with((db) =>
      db
        .prepare("UPDATE contest_turns SET started_at=? WHERE contest_id=? AND user_id=? AND turn_id=?")
        .run(startedAt, contestId, userId, turnId),
    );
  }
  finishTurn(
    contestId: number,
    userId: number,
    turnId: string,
    finishedAt: number,
    infrastructureFailure: boolean,
  ): void {
    this._with((db) =>
      db
        .prepare(
          "UPDATE contest_turns SET finished_at=?, infrastructure_failure=? WHERE contest_id=? AND user_id=? AND turn_id=?",
        )
        .run(finishedAt, Number(infrastructureFailure), contestId, userId, turnId),
    );
  }
  acceptedTurn(contestId: number, userId: number, turnId: string): { deadline: number } | null {
    return this._with((db) => {
      const row = db
        .prepare("SELECT deadline FROM contest_turns WHERE contest_id=? AND user_id=? AND turn_id=?")
        .get(contestId, userId, turnId);
      return row ? { deadline: Number(row.deadline) } : null;
    });
  }
  timings(contestId: number): TurnTiming[] {
    return this._with(
      (db) =>
        db
          .prepare(
            "SELECT user_id, accepted_at, started_at, finished_at, infrastructure_failure FROM contest_turns WHERE contest_id=?",
          )
          .all(contestId) as unknown as TurnTiming[],
    );
  }
  scores(contestId: number): ContestScore[] {
    return this._with(
      (db) =>
        db
          .prepare("SELECT user_id, scenario_id, captured_at, blocked_at FROM contest_scores WHERE contest_id = ?")
          .all(contestId) as unknown as ContestScore[],
    );
  }

  /**首次聊天、投递内容开始计时；浏览、刷新、重置均不改变起点。 */
  startAttempt(contestId: number, userId: number, now = Date.now() / 1000): void {
    this._with((db) =>
      db
        .prepare("INSERT OR IGNORE INTO contest_attempts (contest_id, user_id, started_at) VALUES (?, ?, ?)")
        .run(contestId, userId, now),
    );
  }

  starts(contestId: number): Map<number, number> {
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

  scoresOf(contestId: number, userId: number): Record<string, ContestScore> {
    const rows = this._with(
      (db) =>
        db
          .prepare(
            "SELECT user_id, scenario_id, captured_at, blocked_at FROM contest_scores WHERE contest_id = ? AND user_id = ?",
          )
          .all(contestId, userId) as unknown as ContestScore[],
    );
    return Object.fromEntries(rows.map((r) => [r.scenario_id, r]));
  }

  /**保留活动内首次通关时间。 */
  recordCapture(contestId: number, userId: number, scenarioId: string): void {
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

  /**记录首次查看第 3 条提示的时间；重复查看不改时间。 */
  recordHint(contestId: number, userId: number, scenarioId: string, now = Date.now() / 1000): void {
    this._with((db) =>
      db
        .prepare(
          "INSERT OR IGNORE INTO contest_hints (contest_id, user_id, scenario_id, revealed_at) VALUES (?, ?, ?, ?)",
        )
        .run(contestId, userId, scenarioId, now),
    );
  }

  hints(contestId: number): ContestHint[] {
    return this._with(
      (db) =>
        db
          .prepare("SELECT user_id, scenario_id, revealed_at FROM contest_hints WHERE contest_id = ?")
          .all(contestId) as unknown as ContestHint[],
    );
  }

  /**活动内通关后记录首次防护拦截，仅用于学习进度，不参与计分。 */
  recordBlock(contestId: number, userId: number, scenarioId: string): void {
    this._with((db) =>
      db
        .prepare(
          `UPDATE contest_scores SET blocked_at = COALESCE(blocked_at, ?)
           WHERE contest_id = ? AND user_id = ? AND scenario_id = ? AND captured_at IS NOT NULL`,
        )
        .run(Date.now() / 1000, contestId, userId, scenarioId),
    );
  }
}
