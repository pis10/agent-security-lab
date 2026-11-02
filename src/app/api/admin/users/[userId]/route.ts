import { z } from "zod";
import { BadRequestError } from "@/core/errors.ts";
import { adminUserView, assertSameOrigin, ensureAccountsReady, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { getWorldManager } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

const ActionBody = z.object({
  action: z.enum(["reset_password", "reset_progress", "disable", "enable", "grant_admin", "revoke_admin"]),
});

const RenameBody = z.object({ username: z.string().max(64) }).strict();
type UserRouteContext = { params: Promise<{ userId: string }> };

async function targetUserId(ctx: UserRouteContext): Promise<number> {
  const raw = (await ctx.params).userId;
  const userId = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(userId) || userId < 1) {
    throw new BadRequestError("账号 id 不合法");
  }
  return userId;
}

export async function PATCH(req: Request, ctx: UserRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const userId = await targetUserId(ctx);
    const { username } = await parseBody(req, RenameBody);
    const db = await ensureAccountsReady();
    return Response.json({ user: adminUserView(db.renameUser(userId, username)) });
  });
}

export async function DELETE(req: Request, ctx: UserRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    const userId = await targetUserId(ctx);
    if (userId === admin.id) throw new BadRequestError("不能删除自己的账号");
    const db = await ensureAccountsReady();
    await getWorldManager().deleteUser(userId, () => db.deleteUser(userId));
    return Response.json({ ok: true });
  });
}

export async function POST(req: Request, ctx: UserRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    const userId = await targetUserId(ctx);
    const { action } = await parseBody(req, ActionBody);
    const db = await ensureAccountsReady();
    if (action === "reset_password") {
      const { user, initialPassword } = await db.resetPassword(userId);
      return Response.json({ user: adminUserView(user), initial_password: initialPassword });
    }
    if (action === "reset_progress") {
      const user = db.getUser(userId);
      await getWorldManager().resetUser(userId);
      return Response.json({ user: adminUserView(user) });
    }
    if (action === "disable" && userId === admin.id) throw new BadRequestError("不能停用自己的账号");
    const user =
      action === "disable" || action === "enable"
        ? db.setDisabled(userId, action === "disable")
        : db.setAdmin(userId, action === "grant_admin");
    return Response.json({ user: adminUserView(user) });
  });
}
