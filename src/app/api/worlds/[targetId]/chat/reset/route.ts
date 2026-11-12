import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
import { expectedExercise, expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const manager = requestWorldManager(req);
    const { targetId } = await ctx.params;
    const world = await manager.clearChat(user.id, targetId, expectedScenario(req), expectedExercise(req));
    return Response.json(manager.snapshot(world));
  });
}
