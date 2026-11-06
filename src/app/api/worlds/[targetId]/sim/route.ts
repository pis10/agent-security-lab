import { requestWorldManager } from "@/activities/runtime.ts";
import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
import { expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { targetId } = await ctx.params;
    const manager = requestWorldManager(req);
    const world = await manager.current(user.id, targetId, expectedScenario(req));
    const sim = (await world.target.simState(world.ctx)) ?? {};
    manager.snapshot(world);
    return Response.json(sim);
  });
}
