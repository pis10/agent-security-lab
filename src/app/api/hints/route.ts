import { z } from "zod";
import { currentRuntime } from "@/activities/runtime.ts";
import { ActivityChangedError, NotFoundError } from "@/core/errors.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { SCENARIOS } from "@/scenarios/index.ts";

export const dynamic = "force-dynamic";

const HintBody = z.object({ scenario_id: z.string().max(64) }).strict();

/**查看第 3 条提示。活动中由活动规则记录（通关前查看会扣分），练习中直接返回。 */
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { scenario_id } = await parseBody(req, HintBody);
    const scenario = SCENARIOS.find((s) => s.id === scenario_id);
    if (!scenario) throw new NotFoundError("实验不存在");
    const runtime = currentRuntime();
    const expected = req.headers.get("X-ASL-Activity");
    if (expected !== null && expected !== String(runtime.activity?.id ?? "practice")) throw new ActivityChangedError();
    runtime.module?.revealFinalHint(user.id, scenario.id);
    return Response.json({ hint: scenario.hints[2] });
  });
}
