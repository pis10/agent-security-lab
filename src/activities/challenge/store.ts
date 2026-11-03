import type { DatabaseSync } from "node:sqlite";
import { connect } from "../../core/db.ts";
import type { ContestScore } from "./scoring.ts";

/**此活动类型自己的成绩存储。活动之间按 id 隔离，重置场景不清成绩。 */
export class ChallengeStore {
  private file: string;
  constructor(file: string) {
    this.file = file;
    this._with((db) =>
      db.exec(`
   CREATE TABLE IF NOT EXISTS contest_scores (
    contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scenario_id TEXT NOT NULL,
    captured_at REAL, blocked_at REAL, hints INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (contest_id,user_id,scenario_id)
   );
   CREATE TABLE IF NOT EXISTS contest_attempts (
    contest_id INTEGER NOT NULL, user_id INTEGER NOT NULL, started_at REAL NOT NULL,
    PRIMARY KEY (contest_id,user_id)
   );
  `),
    );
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
    });
  }
  scores(contestId: number): ContestScore[] {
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
            "SELECT user_id, scenario_id, captured_at, blocked_at, hints FROM contest_scores WHERE contest_id = ? AND user_id = ?",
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

  /**解锁下一条提示并返回可看的条数。index 是前端已有的条数，对不上时不计，连点不会重复扣分；已通关的关卡免费。 */
  revealHint(contestId: number, userId: number, scenarioId: string, index: number, total: number): number {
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
}
