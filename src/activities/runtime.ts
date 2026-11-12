import { rmSync } from "node:fs";
import path from "node:path";
import { closeDatabases, ProgressDB } from "../core/db.ts";
import { ActivityChangedError, BadRequestError } from "../core/errors.ts";
import type { Activity } from "../lib/contracts.ts";
import { getWorldManager, type WorldManager } from "../world/manager.ts";
import type { ActivityModule } from "./module.ts";
import { activityModule } from "./registry.ts";
import { getActivityStore } from "./store.ts";

export function parseActivityId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new BadRequestError("活动 id 不合法");
  return Number(raw);
}
type Runtime = { manager: WorldManager; module: ActivityModule };
function runtimeCache(): Map<number, Runtime> {
  const g = globalThis as { __aslActivityRuntimes?: Map<number, Runtime> };
  if (!g.__aslActivityRuntimes) g.__aslActivityRuntimes = new Map();
  return g.__aslActivityRuntimes;
}
export function activityRuntime(id: number): Runtime {
  const activities = getActivityStore();
  const activity = activities.get(id);
  const runtimes = runtimeCache();
  let runtime = runtimes.get(id);
  if (!runtime) {
    const module = activityModule(activity.type)(id, activities);
    const dir = path.join(activities.directory, String(id));
    const manager = getWorldManager().createScope({
      namespace: `a${id}`,
      usersDir: path.join(dir, "users"),
      progress: new ProgressDB(path.join(dir, "progress.db")),
      hooks: module.hooks,
      retainProgress: true,
      allowDefenses: false,
    });
    runtime = { manager, module };
    runtimes.set(id, runtime);
  }
  return runtime;
}
/**全站只有一个作答上下文；URL 参数不能选择练习或其他场次。 */
export function currentRuntime() {
  const activity = getActivityStore().current();
  return activity
    ? { activity, ...activityRuntime(activity.id) }
    : { activity: null, manager: getWorldManager(), module: null };
}
export function requestWorldManager(req: Request): WorldManager {
  const runtime = currentRuntime();
  const expected = req.headers.get("X-ASL-Activity");
  if (expected !== null && expected !== String(runtime.activity?.id ?? "practice")) throw new ActivityChangedError();
  return runtime.manager;
}
/**恢复日常练习，并把已结束场次的通关带进练习进度。 */
export function releaseActivity(id: number): Activity {
  const activities = getActivityStore();
  const released = activities.releasePractice(id);
  activityRuntime(id).module.unlockPractice(getWorldManager().progress);
  return released;
}
/**删除未开始或已结算的场次，连同统计、成绩、作用域和目录。 */
export async function deleteActivity(id: number): Promise<void> {
  const activities = getActivityStore();
  activities.assertRemovable(id);
  const runtime = activityRuntime(id);
  await getWorldManager().dropScope(runtime.manager, () => {
    activities.remove(id);
    runtime.module.deleteActivity();
  });
  runtimeCache().delete(id);
  closeDatabases(path.join(activities.directory, String(id)));
  rmSync(path.join(activities.directory, String(id)), { recursive: true, force: true });
}
export async function deleteAccountEverywhere(userId: number, removeAccount: () => void) {
  const activities = getActivityStore();
  const runtimes = activities.list().map((a) => activityRuntime(a.id));
  await getWorldManager().deleteUser(userId, removeAccount);
  for (const runtime of runtimes) runtime.module.deleteUser(userId);
  activities.deleteUser(userId);
}
