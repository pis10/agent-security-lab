import { z } from "zod";
import { getSettingsDb } from "@/core/settings.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";

const SettingsBody = z.object({
  answers_visible: z.boolean().optional(),
  registration_enabled: z.boolean().optional(),
  invite_code: z.string().trim().max(64).optional(),
});

export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    const body = await parseBody(req, SettingsBody);
    const settings = getSettingsDb();
    if (body.answers_visible !== undefined) settings.setAnswersVisible(body.answers_visible, admin.id);
    if (body.registration_enabled !== undefined) settings.setRegistrationEnabled(body.registration_enabled, admin.id);
    if (body.invite_code !== undefined) settings.setInviteCode(body.invite_code, admin.id);
    return Response.json(body);
  });
}
