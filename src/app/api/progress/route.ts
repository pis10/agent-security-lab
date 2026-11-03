import { requestWorldManager } from "@/activities/runtime.ts";
import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleRoute(async () => {
    const user = await requireUser();
    return Response.json(requestWorldManager(req).progress.captured(user.id));
  });
}
