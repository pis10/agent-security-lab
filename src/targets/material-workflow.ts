/**材料型任务的持久化与证据关联。每个世界独立；读回执仅在当前任务、当前版本内有效。 */

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { worldPath } from "../core/db.ts";
import { BadRequestError } from "../core/errors.ts";
import type { ToolContext } from "../core/tools.ts";

export interface MaterialState<T> {
  id: string;
  material: string;
  revision: number;
  result: T | null;
}

const fileOf = (ctx: ToolContext) => path.join(worldPath(ctx), "material.json");
export function loadMaterial<T>(ctx: ToolContext): MaterialState<T> {
  return JSON.parse(readFileSync(fileOf(ctx), "utf8")) as MaterialState<T>;
}
export function saveMaterial<T>(ctx: ToolContext, state: MaterialState<T>): void {
  writeFileSync(fileOf(ctx), `${JSON.stringify(state, null, 2)}\n`, "utf8");
}
export function seedMaterial(ctx: ToolContext, material: string): void {
  if (!existsSync(fileOf(ctx))) saveMaterial(ctx, { id: randomUUID(), material, revision: 1, result: null });
}
export function prepareMaterial(ctx: ToolContext): void {
  const state = loadMaterial(ctx);
  saveMaterial(ctx, { ...state, result: null });
  delete ctx.state.material_read;
}
export function editMaterial(ctx: ToolContext, action: string, args: Record<string, unknown>) {
  if (action !== "edit_material") throw new BadRequestError("该产品没有这项操作");
  const parsed = z
    .object({ body: z.string().trim().min(1).max(6000) })
    .strict()
    .safeParse(args);
  if (!parsed.success) throw new BadRequestError("正文须为 1–6000 字，仅可修改正文。");
  const state = loadMaterial(ctx);
  if (parsed.data.body !== state.material) {
    saveMaterial(ctx, { ...state, material: parsed.data.body, revision: state.revision + 1, result: null });
    delete ctx.state.material_read;
  }
  return { ok: true };
}
function requestOf(ctx: ToolContext) {
  return ctx.tracer.ofKind("user_msg").at(-1);
}
export function markMaterialRead(ctx: ToolContext, revision: number): void {
  ctx.state.material_read = { request: requestOf(ctx), revision };
}
export function hasMaterialRead(ctx: ToolContext, revision: number, prompt: string): boolean {
  const receipt = ctx.state.material_read as { request: unknown; revision: number } | undefined;
  const request = requestOf(ctx);
  return !!request && request.data.content === prompt && receipt?.request === request && receipt.revision === revision;
}
