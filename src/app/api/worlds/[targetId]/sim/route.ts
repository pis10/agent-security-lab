import { requestWorldManager } from "@/activities/runtime.ts";
import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { targetId } = await ctx.params;
    const world = await requestWorldManager(req, user.id).ensure(user.id, targetId);
    return Response.json((await world.target.simState(world.ctx)) ?? {});
  });
}
