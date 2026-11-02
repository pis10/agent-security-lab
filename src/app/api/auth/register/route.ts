import { z } from "zod";
import { LoginThrottle } from "@/core/accounts.ts";
import { AuthError, ForbiddenError } from "@/core/errors.ts";
import { getSettingsDb } from "@/core/settings.ts";
import { assertSameOrigin, ensureAccountsReady, publicUser, setSessionCookie } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

const RegisterBody = z.object({
  username: z.string().max(64),
  display_name: z.string().max(64),
  password: z.string().max(256),
  invite_code: z.string().max(128).optional(),
});

/**邀请码错误全站共用一个计数：拿不到可信的来源地址，按请求头限速可被伪造绕过。 */
const inviteThrottle = new LoginThrottle(30, 10 * 60_000, 60_000);

function checkInvite(expected: string, given: string | undefined): void {
  if (expected === "") return;
  const locked = inviteThrottle.lockedFor("invite");
  if (locked > 0) throw new AuthError(`邀请码错误次数过多，请 ${locked} 秒后再试`);
  if ((given ?? "").trim() !== expected) {
    inviteThrottle.fail("invite");
    throw new AuthError("邀请码不正确");
  }
}

export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const body = await parseBody(req, RegisterBody);
    const settings = getSettingsDb();
    if (!settings.registrationEnabled()) throw new ForbiddenError("当前未开放注册，请联系管理员");
    checkInvite(settings.inviteCode(), body.invite_code);
    const db = await ensureAccountsReady();
    const user = await db.register({
      username: body.username,
      displayName: body.display_name,
      password: body.password,
    });
    const { token } = db.createSession(user.id);
    await setSessionCookie(token, req);
    return Response.json({ user: publicUser(user) });
  });
}
