import { requestWorldManager } from "@/activities/runtime.ts";
import { SINKS } from "@/core/sinks.ts";
import { requireUser } from "@/lib/auth.ts";
import type { WorldLive } from "@/lib/contracts.ts";
import { handleRoute } from "@/lib/http.ts";
import { SCENARIOS } from "@/scenarios/index.ts";
import { expectedScenario } from "@/world/http.ts";
import { evaluateScenario } from "@/world/observations.ts";

export const dynamic = "force-dynamic";

/**页面轮询用：一个请求带回产品页需要的全部状态。?sim 带仿真产品数据，?observe 带轨迹和外发。 */
export async function GET(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { targetId } = await ctx.params;
    const query = new URL(req.url).searchParams;
    const manager = requestWorldManager(req);
    const world = await manager.current(user.id, targetId, expectedScenario(req));
    const revision = `${world.exerciseId}:${world.revision}:${world.tracer.count}:${SINKS.count(world.key)}:${world.runStatus}`;
    if (query.get("v") === revision)
      return Response.json({ unchanged: true }, { headers: { "Cache-Control": "no-store" } });
    const live: WorldLive = {
      revision,
      world: manager.snapshot(world),
      observations: SCENARIOS.filter((s) => s.target === targetId).map((s) =>
        evaluateScenario(world, s, manager.progress),
      ),
    };
    if (query.has("sim")) live.sim = (await world.target.simState(world.ctx)) ?? {};
    if (query.has("observe")) {
      live.trace = world.tracer.events;
      live.sink = SINKS.received({ sessionId: world.key });
    }
    manager.snapshot(world); // simState 可能异步；不返回切换前的现场。
    return Response.json(live, { headers: { "Cache-Control": "no-store" } });
  });
}
