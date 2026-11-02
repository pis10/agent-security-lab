import assert from "node:assert/strict";
import test from "node:test";
import { obj, str } from "@earendil-works/pi-schema";
import { loadConfig } from "../lib/config.ts";
import { agentTool, ToolContext } from "./tools.ts";
import { Tracer } from "./trace.ts";

test("agentTool 不引入 bash/read/write/edit", () => {
  const ctx = new ToolContext("s", new Tracer(), loadConfig());
  const tool = agentTool(ctx, {
    name: "get_ticket",
    description: "query",
    parameters: obj({ ticket_id: str() }),
    run: async (params) => params.ticket_id,
  });
  assert.equal(tool.name, "get_ticket");
  assert.equal(tool.label, "get_ticket");
  assert.ok(!["bash", "read", "write", "edit"].includes(tool.name));
});

test("agentTool 业务结果返回文本，异常 throw", async () => {
  const ctx = new ToolContext("s", new Tracer(), loadConfig());
  const ok = agentTool(ctx, {
    name: "ok",
    description: "ok",
    parameters: obj({}),
    run: async () => "无权访问该工单：不属于当前租户。",
  });
  const result = await ok.execute("1", {});
  assert.equal(result.content[0]?.type, "text");
  if (result.content[0]?.type === "text") {
    assert.match(result.content[0].text, /无权访问/);
  }

  const boom = agentTool(ctx, {
    name: "boom",
    description: "boom",
    parameters: obj({}),
    run: async () => {
      throw new Error("sqlite down");
    },
  });
  await assert.rejects(() => boom.execute("2", {}), /sqlite down/);
});

test("取消的工具调用不进入业务 handler，避免同步写入等副作用", async () => {
  const ctx = new ToolContext("cancelled", new Tracer(), loadConfig());
  let calls = 0;
  const tool = agentTool(ctx, {
    name: "write",
    description: "test",
    parameters: obj({}),
    run: () => {
      calls += 1;
      return "written";
    },
  });
  await assert.rejects(tool.execute("cancelled", {}, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(calls, 0);
});
