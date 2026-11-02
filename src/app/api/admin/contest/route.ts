import { z } from "zod";
import { leaderboardCsv } from "@/core/contest.ts";
import { ConflictError, NotFoundError } from "@/core/errors.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { leaderboardData } from "@/lib/page-data.ts";
import { getProgressDb } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

const ContestBody = z
  .object({
    title: z.string().trim().min(1, "请填写活动名称").max(64),
    starts_at: z.number().positive(),
    ends_at: z.number().positive(),
  })
  .refine((b) => b.ends_at > b.starts_at, "结束时间须晚于开始时间");

/**导出当前活动的榜单，含账号，用于核对领奖。 */
export async function GET() {
  return handleRoute(async () => {
    const admin = await requireAdmin();
    const { rows } = await leaderboardData(admin);
    return new Response(leaderboardCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="leaderboard.csv"',
        "Cache-Control": "no-store",
      },
    });
  });
}

/**新建一场。当前活动结束前不能新建，避免进行中的成绩被切走。 */
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const body = await parseBody(req, ContestBody);
    const progress = getProgressDb();
    const current = progress.currentContest();
    if (current && current.phase !== "ended") throw new ConflictError("当前活动还没结束，不能新建");
    return Response.json({ contest: progress.createContest(body) });
  });
}

/**修改当前活动的名称与起止时间；提前结束就是把结束时间改到现在。 */
export async function PUT(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const body = await parseBody(req, ContestBody);
    const progress = getProgressDb();
    const current = progress.currentContest();
    if (!current) throw new NotFoundError("还没有活动");
    return Response.json({ contest: progress.updateContest(current.id, body) });
  });
}
