import { z } from "zod";
import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { expectedExercise, expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

const DefensesBody = z.object({ enabled_defenses: z.array(z.string()).default([]) });

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const manager = requestWorldManager(req);
    const { targetId } = await ctx.params;
    const body = await parseBody(req, DefensesBody);
    const world = await manager.setDefenses(
      user.id,
      targetId,
      body.enabled_defenses,
      expectedScenario(req),
      expectedExercise(req),
    );
    return Response.json(manager.snapshot(world));
  });
}
