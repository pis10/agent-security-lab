import { z } from "zod";
import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

const EnsureWorldBody = z.object({ scenario_id: z.string().nullable().optional() });

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const manager = requestWorldManager(req, user.id);
    const { targetId } = await ctx.params;
    const body = await parseBody(req, EnsureWorldBody);
    const world = await manager.ensure(user.id, targetId, body.scenario_id ?? null);
    return Response.json(manager.snapshot(world));
  });
}
