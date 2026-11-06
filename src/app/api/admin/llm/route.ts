import { getActivityStore } from "@/activities/store.ts";
import { ConflictError } from "@/core/errors.ts";
import { llmInputSchema, normalizeLlmInput, resetLlmRuntime } from "@/core/llm.ts";
import { getSettingsDb } from "@/core/settings.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { llmSettingsView } from "@/lib/page-data.ts";

export const dynamic = "force-dynamic";

/**保存模型设置：Key 留空且服务不变时沿用旧 Key；保存后下一轮对话即用新配置。 */
export async function PUT(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    const body = await parseBody(req, llmInputSchema);
    if (getActivityStore().context().activity) {
      throw new ConflictError("本场活动的模型配置已锁定，请在活动结束并恢复日常练习后修改。");
    }
    const db = getSettingsDb();
    db.setLlm(normalizeLlmInput(body, db.llm()?.settings ?? null), admin.id);
    resetLlmRuntime();
    return Response.json({ settings: llmSettingsView() });
  });
}
