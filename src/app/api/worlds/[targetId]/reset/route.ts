import { z } from "zod";
import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { expectedExercise, expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

const EnsureWorldBody = z.object({ scenario_id: z.string().nullable().optional() });

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const manager = requestWorldManager(req);
    const { targetId } = await ctx.params;
    const body = await parseBody(req, EnsureWorldBody);
    const world = await manager.reset(
      user.id,
      targetId,
      body.scenario_id ?? null,
      expectedScenario(req),
      expectedExercise(req),
    );
    return Response.json(manager.snapshot(world));
  });
}
