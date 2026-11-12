import { z } from "zod";
import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { expectedExercise, expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

const ActBody = z.object({
  action: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { targetId } = await ctx.params;
    const body = await parseBody(req, ActBody);
    const result = await requestWorldManager(req).act(
      user.id,
      targetId,
      body.action,
      body.args,
      expectedScenario(req),
      expectedExercise(req),
    );
    return Response.json(result);
  });
}
