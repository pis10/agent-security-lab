/**SQLite：进度库 progress.db，产品世界在 users/<user_id>/worlds/<target_id>/。每次短连接。 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PROJECT_ROOT } from "../lib/config.ts";
import type { ToolContext } from "./tools.ts";

export const RUNTIME_DIR = path.join(PROJECT_ROOT, "data", "runtime");
export const USERS_DIR = path.join(RUNTIME_DIR, "users");

/**世界管理器显式分配的业务文件目录。 */
export function worldPath(ctx: ToolContext): string {
  const dir = ctx.state.world_dir;
  if (typeof dir !== "string" || !path.isAbsolute(dir) || dir.includes("\0")) {
    throw new Error("业务世界必须配置有效的绝对目录");
  }
  mkdirSync(dir, { recursive: true });
  return dir;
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
        for (const table of ["captures", "retests"]) {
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
