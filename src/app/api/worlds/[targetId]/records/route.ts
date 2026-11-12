import { requestWorldManager } from "@/activities/runtime.ts";
import { SINKS } from "@/core/sinks.ts";
import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
import { expectedScenario } from "@/world/http.ts";
import { recordPage } from "@/world/records.ts";

export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ targetId: string }> }) {
  return handleRoute(async () => {
    const user = await requireUser();
    const manager = requestWorldManager(req);
    const world = await manager.current(user.id, (await ctx.params).targetId, expectedScenario(req));
    const query = new URL(req.url).searchParams;
    const events = query.get("type") === "sink" ? SINKS.received({ sessionId: world.key }) : world.tracer.events;
    const result = recordPage<import("@/lib/contracts.ts").TraceEvent | import("@/lib/contracts.ts").SinkEvent>(
      events,
      query.get("page"),
      query.get("filter") ?? "all",
    );
    manager.snapshot(world);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  });
}
