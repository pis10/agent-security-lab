/**页面绑定的实验；缺省用于内部脚本和按产品查看的观测页。 */
export function expectedScenario(req: Request): string | null | undefined {
  const value = req.headers.get("X-ASL-Scenario");
  return value === null ? undefined : value === "explore" ? null : value;
}

export function expectedExercise(req: Request): string | undefined {
  return req.headers.get("X-ASL-World") ?? undefined;
}
