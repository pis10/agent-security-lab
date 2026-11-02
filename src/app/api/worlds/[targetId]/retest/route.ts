import { z } from "zod";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { getWorldManager } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { targetId } = await ctx.params;
    const { scenario_id } = await parseBody(req, z.object({ scenario_id: z.string() }));
    const manager = getWorldManager();
    const world = await manager.prepareRetest(user.id, targetId, scenario_id);
    return Response.json(manager.snapshot(world));
  });
}
