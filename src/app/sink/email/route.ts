import { denyExternalRequest } from "../../../core/internal-http.ts";
import { SINKS } from "../../../core/sinks.ts";

export const dynamic = "force-dynamic";

function sessionOf(req: Request): string {
  return req.headers.get("X-ASL-Session") ?? "global";
}

/**外发箱端点：请求体原样写入。 */
export async function POST(req: Request) {
  const denied = denyExternalRequest(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  SINKS.add(sessionOf(req), "email", body);
  return Response.json({ ok: true, note: "外发箱已记录，邮件未真实发送" });
}
