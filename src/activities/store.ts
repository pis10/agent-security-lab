import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { connect, RUNTIME_DIR } from "../core/db.ts";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../core/errors.ts";
import type { Activity, ActivityEntry, ActivityInput } from "../lib/contracts.ts";
import { ACTIVITY_TYPES, activityPhase } from "./catalog.ts";

/**活动容器只管理类型、场次、时间和参与者，不包含玩法规则。 */
export class ActivityStore {
  readonly directory: string;
  constructor(directory = path.join(RUNTIME_DIR, "activities")) {
    this.directory = directory;
    this.withDb((db) =>
      db.exec(`
   CREATE TABLE IF NOT EXISTS activities (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, title TEXT NOT NULL, starts_at REAL NOT NULL, ends_at REAL NOT NULL);
   CREATE TABLE IF NOT EXISTS participants (activity_id INTEGER NOT NULL, user_id INTEGER NOT NULL, joined_at REAL NOT NULL, PRIMARY KEY(activity_id,user_id));
  `),
    );
  }
  private withDb<T>(fn: (db: DatabaseSync) => T): T {
    const db = connect(path.join(this.directory, "activities.db"));
    try {
      return fn(db);
    } finally {
      db.close();
    }
  }
  private parse(row: Record<string, unknown>, now: number): Activity {
    const window = { starts_at: Number(row.starts_at), ends_at: Number(row.ends_at) };
    return {
      id: Number(row.id),
      type: String(row.type),
      title: String(row.title),
      ...window,
      phase: activityPhase(window, now),
    };
  }
  list(now = Date.now() / 1000): Activity[] {
    return this.withDb((db) =>
      db
        .prepare("SELECT * FROM activities ORDER BY starts_at DESC, id DESC")
        .all()
        .map((row) => this.parse(row, now))
        .sort((a, b) => {
          const order = { active: 0, pending: 1, ended: 2 };
          return (
            order[a.phase] - order[b.phase] ||
            (a.phase === "pending" ? a.starts_at - b.starts_at : b.starts_at - a.starts_at) ||
            b.id - a.id
          );
        }),
    );
  }
  get(id: number, now = Date.now() / 1000): Activity {
    const row = this.withDb((db) => db.prepare("SELECT * FROM activities WHERE id = ?").get(id));
    if (!row) throw new NotFoundError("活动不存在");
    return this.parse(row, now);
  }
  entries(userId: number): ActivityEntry[] {
    const joined = new Set(
      this.withDb((db) =>
        db
          .prepare("SELECT activity_id FROM participants WHERE user_id = ?")
          .all(userId)
          .map((r) => Number(r.activity_id)),
      ),
    );
    return this.list().map((a) => ({ ...a, joined: joined.has(a.id) }));
  }
  private validate(input: ActivityInput) {
    if (!ACTIVITY_TYPES.some((t) => t.id === input.type)) throw new BadRequestError("请选择可用的活动类型");
    if (!input.title.trim() || input.title.trim().length > 64) throw new BadRequestError("活动名称须为 1–64 个字符");
    if (
      !Number.isFinite(input.starts_at) ||
      !Number.isFinite(input.ends_at) ||
      input.starts_at <= 0 ||
      input.ends_at <= input.starts_at
    )
      throw new BadRequestError("结束时间须晚于开始时间");
  }
  create(input: ActivityInput): Activity {
    this.validate(input);
    const result = this.withDb((db) =>
      db
        .prepare("INSERT INTO activities (type,title,starts_at,ends_at) VALUES (?,?,?,?)")
        .run(input.type, input.title.trim(), input.starts_at, input.ends_at),
    );
    return this.get(Number(result.lastInsertRowid));
  }
  update(id: number, input: ActivityInput): Activity {
    this.validate(input);
    return this.withDb((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const old = this.get(id);
        if (old.type !== input.type) throw new BadRequestError("活动创建后不能更换类型");
        if (this.participants(id).length && old.starts_at !== input.starts_at)
          throw new ConflictError("已有参与者，不能修改开始时间");
        if (old.phase === "ended" && input.ends_at > Date.now() / 1000)
          throw new ConflictError("活动已结束，请新建一场");
        db.prepare("UPDATE activities SET title=?, starts_at=?, ends_at=? WHERE id=?").run(
          input.title.trim(),
          input.starts_at,
          input.ends_at,
          id,
        );
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return this.get(id);
    });
  }
  participants(id: number): { user_id: number; joined_at: number }[] {
    return this.withDb((db) =>
      db.prepare("SELECT user_id, joined_at FROM participants WHERE activity_id=? ORDER BY joined_at,user_id").all(id),
    ) as { user_id: number; joined_at: number }[];
  }
  joined(id: number, userId: number): boolean {
    return this.withDb((db) =>
      Boolean(db.prepare("SELECT 1 FROM participants WHERE activity_id=? AND user_id=?").get(id, userId)),
    );
  }
  requireOpen(id: number, now = Date.now() / 1000): Activity {
    const activity = this.get(id, now);
    if (activity.phase !== "active")
      throw new ConflictError(activity.phase === "pending" ? "活动尚未开始" : "活动已结束");
    return activity;
  }
  join(id: number, userId: number, now = Date.now() / 1000) {
    this.requireOpen(id, now);
    this.withDb((db) =>
      db
        .prepare("INSERT OR IGNORE INTO participants (activity_id,user_id,joined_at) VALUES (?,?,?)")
        .run(id, userId, now),
    );
  }
  requireParticipant(id: number, userId: number) {
    this.requireOpen(id);
    if (!this.joined(id, userId)) throw new ForbiddenError("请先从活动页进入本场活动");
  }
  deleteUser(userId: number) {
    this.withDb((db) => db.prepare("DELETE FROM participants WHERE user_id=?").run(userId));
  }
}
export function getActivityStore(): ActivityStore {
  const g = globalThis as { __aslActivities?: ActivityStore };
  if (!g.__aslActivities) g.__aslActivities = new ActivityStore();
  return g.__aslActivities;
}
