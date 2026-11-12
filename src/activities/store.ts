import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { connect, RUNTIME_DIR } from "../core/db.ts";
import { BadRequestError, ConflictError, NotFoundError } from "../core/errors.ts";
import type { Activity, ActivityInput, ActivityStatistics } from "../lib/contracts.ts";
import { ACTIVITY_COMPLETION_GRACE_SECONDS, ACTIVITY_TYPES, activityPhase } from "./catalog.ts";

/**活动容器只管理类型、场次、时间和参与者，不包含玩法规则。 */
export class ActivityStore {
  readonly directory: string;
  constructor(directory = path.join(RUNTIME_DIR, "activities")) {
    this.directory = directory;
    this.withDb((db) => {
      db.exec(`
   CREATE TABLE IF NOT EXISTS activities (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, title TEXT NOT NULL, starts_at REAL NOT NULL, ends_at REAL NOT NULL);
   CREATE TABLE IF NOT EXISTS participants (activity_id INTEGER NOT NULL, user_id INTEGER NOT NULL, joined_at REAL NOT NULL, PRIMARY KEY(activity_id,user_id));
   CREATE TABLE IF NOT EXISTS activity_statistics (activity_id INTEGER PRIMARY KEY, tracking_started_at REAL NOT NULL, partial INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS exercises (
    activity_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scenario_id TEXT NOT NULL,
    exercise_id TEXT NOT NULL, started_at REAL NOT NULL,
    PRIMARY KEY(activity_id,user_id,scenario_id,exercise_id)
   );
  `);
      db.prepare(
        "INSERT OR IGNORE INTO activity_statistics (activity_id,tracking_started_at,partial) SELECT id,?,CASE WHEN starts_at<? THEN 1 ELSE 0 END FROM activities",
      ).run(Date.now() / 1000, Date.now() / 1000);
      if (
        !db
          .prepare("PRAGMA table_info(activities)")
          .all()
          .some((column) => column.name === "practice_released_at")
      )
        db.exec("ALTER TABLE activities ADD COLUMN practice_released_at REAL");
    });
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
      practice_released_at: row.practice_released_at == null ? null : Number(row.practice_released_at),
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
  active(now = Date.now() / 1000): Activity | null {
    return this.list(now).find((a) => a.phase === "active") ?? null;
  }
  /**只由最新已开始的场次接管；释放最新场后不回落到更旧的未释放场次。 */
  current(now = Date.now() / 1000): Activity | null {
    const latest = this.list(now)
      .filter((a) => a.starts_at <= now)
      .sort((a, b) => b.starts_at - a.starts_at || b.id - a.id)[0];
    return latest && latest.practice_released_at === null ? latest : null;
  }
  context(now = Date.now() / 1000) {
    const list = this.list(now);
    const activity = this.current(now);
    const next_change_at =
      activity?.phase === "active" ? activity.ends_at : (list.find((a) => a.phase === "pending")?.starts_at ?? null);
    return { activity, next_change_at };
  }
  releasePractice(id: number, now = Date.now() / 1000): Activity {
    const activity = this.get(id, now);
    if (activity.phase !== "ended") throw new ConflictError("活动结束后才能恢复日常练习");
    if (now < activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS)
      throw new ConflictError(
        `已受理任务仍在结算，请在活动结束 ${ACTIVITY_COMPLETION_GRACE_SECONDS / 60} 分钟后恢复日常练习`,
      );
    this.withDb((db) =>
      db
        .prepare("UPDATE activities SET practice_released_at=COALESCE(practice_released_at, ?) WHERE id=?")
        .run(now, id),
    );
    return this.get(id, now);
  }
  /**提前结束：把结束时间收到现在。结算窗口与恢复练习的流程和到点结束一致。 */
  endNow(id: number, now = Date.now() / 1000): Activity {
    const activity = this.get(id, now);
    if (activity.phase !== "active")
      throw new ConflictError(activity.phase === "pending" ? "活动尚未开始，可以直接删除" : "活动已结束");
    this.withDb((db) => db.prepare("UPDATE activities SET ends_at=? WHERE id=?").run(now, id));
    return this.get(id, now);
  }
  assertRemovable(id: number, now = Date.now() / 1000): void {
    const activity = this.get(id, now);
    if (activity.phase === "active") throw new ConflictError("请先结束活动，结算完成后再删除");
    if (activity.phase === "ended" && now < activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS)
      throw new ConflictError("活动仍在结算，请在结束两分钟后删除");
  }
  /**可以删除未开始或已结算的场次；删除最新场次后不能回落到旧活动。 */
  remove(id: number, now = Date.now() / 1000): void {
    this.assertRemovable(id, now);
    const activity = this.get(id, now);
    this.withDb((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (activity.phase === "ended")
          db.prepare(
            "UPDATE activities SET practice_released_at=COALESCE(practice_released_at,?) WHERE starts_at<=? AND ends_at<=?",
          ).run(now, activity.starts_at, now);
        for (const table of ["participants", "exercises", "activity_statistics"])
          db.prepare(`DELETE FROM ${table} WHERE activity_id=?`).run(id);
        db.prepare("DELETE FROM activities WHERE id=?").run(id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
  }
  private assertAvailable(db: DatabaseSync, input: ActivityInput, id = 0) {
    const overlap = db
      .prepare("SELECT title FROM activities WHERE id != ? AND starts_at < ? AND ends_at > ? LIMIT 1")
      .get(id, input.ends_at, input.starts_at);
    if (overlap) throw new ConflictError(`与活动「${String(overlap.title)}」时间重叠，请调整起止时间`);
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
    const result = this.withDb((db) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        this.assertAvailable(db, input);
        const result = db
          .prepare("INSERT INTO activities (type,title,starts_at,ends_at) VALUES (?,?,?,?)")
          .run(input.type, input.title.trim(), input.starts_at, input.ends_at);
        db.prepare("INSERT INTO activity_statistics (activity_id,tracking_started_at,partial) VALUES (?,?,0)").run(
          result.lastInsertRowid,
          Date.now() / 1000,
        );
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    });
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
        this.assertAvailable(db, input, id);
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
  recordParticipation(id: number, userId: number, now = Date.now() / 1000) {
    this.requireOpen(id, now);
    this.withDb((db) =>
      db
        .prepare("INSERT OR IGNORE INTO participants (activity_id,user_id,joined_at) VALUES (?,?,?)")
        .run(id, userId, now),
    );
  }
  deleteUser(userId: number) {
    // 汇报统计只保留账号 id 与计数凭据，不保留账号资料；删除账号不改变活动历史数据。
    this.withDb((db) => db.prepare("DELETE FROM participants WHERE user_id=?").run(userId));
  }

  /**只有学员在指定关卡开始 Agent 交互时调用。同一个现场重复交互不重复计数。 */
  recordExercise(id: number, userId: number, scenarioId: string, exerciseId: string, now = Date.now() / 1000) {
    const activity = this.get(id, now);
    if (activity.phase === "pending" || now > activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS)
      throw new ConflictError("活动尚未开始或已完成结算");
    this.withDb((db) =>
      db
        .prepare(
          "INSERT OR IGNORE INTO exercises (activity_id,user_id,scenario_id,exercise_id,started_at) VALUES (?,?,?,?,?)",
        )
        .run(id, userId, scenarioId, exerciseId, now),
    );
  }

  statistics(id: number): ActivityStatistics {
    this.get(id);
    return this.withDb((db) => {
      const row = db
        .prepare(
          "SELECT COUNT(DISTINCT user_id) AS participants, COUNT(*) AS exercises FROM exercises WHERE activity_id=?",
        )
        .get(id);
      const coverage = db
        .prepare("SELECT tracking_started_at,partial FROM activity_statistics WHERE activity_id=?")
        .get(id);
      return {
        participant_count: Number(row?.participants ?? 0),
        exercise_count: Number(row?.exercises ?? 0),
        tracking_started_at: Number(coverage?.tracking_started_at),
        partial: Boolean(coverage?.partial),
      };
    });
  }
}
export function getActivityStore(): ActivityStore {
  const g = globalThis as { __aslActivities?: ActivityStore };
  if (!g.__aslActivities) g.__aslActivities = new ActivityStore();
  return g.__aslActivities;
}
