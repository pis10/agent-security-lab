import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
import { contestStanding } from "@/lib/page-data.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleRoute(async () => {
    const user = await requireUser();
    return Response.json({ standing: await contestStanding(user) });
  });
}
