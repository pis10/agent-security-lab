import { z } from "zod";
import { revealScenarioHints } from "@/core/teaching.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { requireScenario } from "@/scenarios/index.ts";
import { getProgressDb } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

const HintBody = z.object({ scenario_id: z.string().max(64), index: z.number().int().min(0) });

/**活动进行时逐条解锁提示；普通练习直接返回提示。 */
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = await parseBody(req, HintBody);
    return Response.json(
      revealScenarioHints(
        requireScenario(body.scenario_id),
        { id: user.id, isAdmin: user.is_admin },
        body.index,
        getProgressDb(),
      ),
    );
  });
}
