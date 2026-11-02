import { z } from "zod";
import { BadRequestError } from "@/core/errors.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { requireScenario } from "@/scenarios/index.ts";
import { getProgressDb } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

const HintBody = z.object({ scenario_id: z.string().max(64), index: z.number().int().min(0) });

/**活动期间解锁下一条提示。开始前不解锁；没有活动时提示本来就是公开的，直接全部返回，不计分。 */
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = await parseBody(req, HintBody);
    const { id, hints } = requireScenario(body.scenario_id);
    const progress = getProgressDb();
    const contest = user.is_admin ? null : progress.openContest();
    if (contest?.phase === "pending") throw new BadRequestError("活动开始后才能解锁提示");
    if (contest) progress.startContestAttempt(user.id);
    const revealed = contest
      ? progress.revealContestHint(contest.id, user.id, id, body.index, hints.length)
      : hints.length;
    return Response.json({ hints: hints.slice(0, revealed), hints_locked: hints.length - revealed });
  });
}
