import path from "node:path";
import { ProgressDB } from "../core/db.ts";
import { ActivityChangedError, BadRequestError } from "../core/errors.ts";
import { getWorldManager, type WorldManager } from "../world/manager.ts";
import type { ActivityModule } from "./module.ts";
import { activityModule } from "./registry.ts";
import { getActivityStore } from "./store.ts";

export function parseActivityId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new BadRequestError("活动 id 不合法");
  return Number(raw);
}
export function activityRuntime(id: number): { manager: WorldManager; module: ActivityModule } {
  const activities = getActivityStore();
  const activity = activities.get(id);
  const g = globalThis as { __aslActivityRuntimes?: Map<number, { manager: WorldManager; module: ActivityModule }> };
  if (!g.__aslActivityRuntimes) g.__aslActivityRuntimes = new Map();
  const runtimes = g.__aslActivityRuntimes;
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
export async function deleteAccountEverywhere(userId: number, removeAccount: () => void) {
  const activities = getActivityStore();
  const runtimes = activities.list().map((a) => activityRuntime(a.id));
  await getWorldManager().deleteUser(userId, removeAccount);
  for (const runtime of runtimes) runtime.module.deleteUser(userId);
  activities.deleteUser(userId);
}
