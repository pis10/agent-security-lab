import { z } from "zod";
import { requestWorldManager } from "@/activities/runtime.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { expectedExercise, expectedScenario } from "@/world/http.ts";

export const dynamic = "force-dynamic";

const ChatBody = z.object({ message: z.string().trim().min(1).max(20000), background: z.boolean().optional() });

export async function POST(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const manager = requestWorldManager(req);
    const { targetId } = await ctx.params;
    const body = await parseBody(req, ChatBody);
    if (body.background) {
      const world = await manager.submit(
        user.id,
        targetId,
        body.message,
        expectedScenario(req),
        !user.is_admin,
        expectedExercise(req),
      );
      return Response.json({ world }, { status: 202 });
    }
    const reply = await manager.chat(
      user.id,
      targetId,
      body.message,
      expectedScenario(req),
      !user.is_admin,
      expectedExercise(req),
    );
    const world = await manager.current(user.id, targetId, expectedScenario(req));
    return Response.json({ reply, messages: [...world.messages] });
  });
}
