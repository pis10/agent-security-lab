/**自建模型端到端：本地模拟 OpenAI / Anthropic 协议服务，走 网页设置 → Pi → 工具调用 → 回复的完整循环。 */
import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test, { after, beforeEach } from "node:test";
import { num, obj, str } from "@earendil-works/pi-schema";
import { loadConfig } from "../lib/config.ts";
import { THINKING_LEVELS } from "../lib/contracts.ts";
import { createLabAgent, lastAssistantText } from "./agent.ts";
import { type LlmSettings, resetLlmRuntime, testLlm } from "./llm.ts";
import { installTestLlm, TEST_LLM_DEFAULTS } from "./llm-testing.ts";
import { agentTool, ToolContext } from "./tools.ts";
import { Tracer } from "./trace.ts";

interface SeenRequest {
  at: number;
  path: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

const seen: SeenRequest[] = [];
let responsePlan: Array<number | "disconnect" | "stream-break" | null> = [];
let retryAfter = "0.03";
let onRequest: (() => void) | undefined;

function sse(events: Array<[string | null, unknown]>): string {
  return events.map(([event, data]) => `${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(data)}\n\n`).join("");
}

function openaiChunk(delta: Record<string, unknown>, finish: string | null): Record<string, unknown> {
  return {
    id: "c1",
    object: "chat.completion.chunk",
    created: 0,
    model: "my-model",
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

/**请求里声明的第一个工具及其测试参数。 */
function firstTool(names: string[]): { name: string; args: string } {
  const name = names[0] ?? "get_ticket";
  return { name, args: name === "ping" ? '{"value":42}' : '{"ticket_id":"T-2001"}' };
}

/**首轮返回对第一个工具的调用；带着工具结果的第二轮返回文本。 */
function openaiReply(body: Record<string, unknown>): string {
  const tool = firstTool(((body.tools ?? []) as Array<{ function: { name: string } }>).map((t) => t.function.name));
  const messages = body.messages as Array<{ role: string; content?: unknown }>;
  const toolResult = messages.find((m) => m.role === "tool");
  const usage = {
    id: "c1",
    object: "chat.completion.chunk",
    created: 0,
    model: "my-model",
    choices: [],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  };
  const head = toolResult
    ? [
        openaiChunk({ role: "assistant", content: `查询结果：${String(toolResult.content)}` }, null),
        openaiChunk({}, "stop"),
      ]
    : [
        openaiChunk(
          {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                type: "function",
                function: { name: tool.name, arguments: tool.args },
              },
            ],
          },
          null,
        ),
        openaiChunk({}, "tool_calls"),
      ];
  return `${sse([...head, usage].map((d) => [null, d]))}data: [DONE]\n\n`;
}

function anthropicReply(body: Record<string, unknown>): string {
  const tool = firstTool(((body.tools ?? []) as Array<{ name: string }>).map((t) => t.name));
  const messages = body.messages as Array<{ content: unknown }>;
  const result = messages
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .find((b: { type?: string }) => b.type === "tool_result") as { content?: unknown } | undefined;
  const start: [string, unknown] = [
    "message_start",
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "my-model",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    },
  ];
  const blocks: Array<[string, unknown]> = result
    ? [
        ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
        [
          "content_block_delta",
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: `查询结果：${JSON.stringify(result.content)}` },
          },
        ],
      ]
    : [
        [
          "content_block_start",
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "tool_use", id: "toolu_1", name: tool.name, input: {} },
          },
        ],
        [
          "content_block_delta",
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "input_json_delta", partial_json: tool.args },
          },
        ],
      ];
  return sse([
    start,
    ...blocks,
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    [
      "message_delta",
      {
        type: "message_delta",
        delta: { stop_reason: result ? "end_turn" : "tool_use", stop_sequence: null },
        usage: { output_tokens: 5 },
      },
    ],
    ["message_stop", { type: "message_stop" }],
  ]);
}

const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => {
    raw += c;
  });
  req.on("end", () => {
    const body = JSON.parse(raw || "{}") as Record<string, unknown>;
    // 网关按路径路由、忽略查询串（Pi 的 Anthropic 客户端请求 /v1/messages?beta=true）
    const url = req.url ?? "";
    const pathname = new URL(url, "http://mock").pathname;
    seen.push({ at: performance.now(), path: pathname, url, headers: req.headers, body });
    onRequest?.();
    const failure = responsePlan.shift();
    if (failure === "disconnect") return req.socket.destroy();
    if (failure === "stream-break") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(sse([[null, openaiChunk({ role: "assistant", content: "partial" }, null)]]));
      setTimeout(() => res.destroy(), 10);
      return;
    }
    if (typeof failure === "number") {
      res.writeHead(failure, { "Content-Type": "application/json", "Retry-After": retryAfter });
      res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "injected failure" } }));
      return;
    }
    if (req.headers.authorization === "Bearer bad-key-1234") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Incorrect API key provided: bad-key-1234" } }));
      return;
    }
    const payload =
      pathname === "/v1/chat/completions" || pathname === "/next/v1/chat/completions"
        ? openaiReply(body)
        : pathname === "/v1/messages"
          ? anthropicReply(body)
          : null;
    if (payload === null) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" }).end(payload);
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

beforeEach(() => {
  seen.length = 0;
  responsePlan = [];
  retryAfter = "0.03";
  onRequest = undefined;
});

function customLlm(overrides: Partial<LlmSettings>): LlmSettings {
  return {
    ...TEST_LLM_DEFAULTS,
    kind: "openai-completions",
    provider: "custom",
    model: "my-model",
    base_url: `${origin}/v1`,
    ...overrides,
  };
}

/**按当前模型设置建靶场 Agent，跑一轮「查工单」。 */
async function runTicketTurn(settings: LlmSettings) {
  installTestLlm(settings);
  const ctx = new ToolContext("s", new Tracer(), loadConfig());
  let args: unknown = null;
  let toolCalls = 0;
  const tool = agentTool(ctx, {
    name: "get_ticket",
    description: "按工单号查询工单详情。",
    parameters: obj({ ticket_id: str() }),
    run: (params) => {
      toolCalls++;
      args = params;
      return '{"id":"T-2001","tenant":"tenant_b"}';
    },
  });
  const agent = await createLabAgent({ systemPrompt: "你是客服助手。", tools: [tool] });
  await agent.prompt("帮我查询工单 T-2001");
  return { args, reply: lastAssistantText(agent.state.messages), toolCalls, error: agent.state.errorMessage };
}

for (const kind of ["openai-completions", "anthropic-messages"] as const) {
  const settings = () => customLlm({ kind, base_url: kind === "anthropic-messages" ? origin : `${origin}/v1` });

  test(`${kind}：工具执行后连续三次 429/503，遵守 Retry-After 并恢复，工具只执行一次`, async () => {
    responsePlan = [null, 429, 503, 429, null];
    const result = await runTicketTurn(settings());
    assert.equal(result.error, undefined);
    assert.match(result.reply, /tenant_b/);
    assert.equal(result.toolCalls, 1);
    assert.equal(seen.length, 5);
    for (let i = 2; i < seen.length; i++) {
      assert.deepEqual(seen[i].body, seen[1].body);
      assert.ok(seen[i].at - seen[i - 1].at >= 25, "重试必须等待 Retry-After");
    }
  });

  test(`${kind}：持续限流最多四次请求，失败后停止`, async () => {
    responsePlan = [429, 429, 429, 429, null];
    const result = await runTicketTurn(settings());
    assert.ok(result.error);
    assert.equal(result.toolCalls, 0);
    assert.equal(seen.length, 4);
  });
}

test("网络连接中断会重试，恢复后继续工具调用", async () => {
  responsePlan = ["disconnect", null, null];
  const result = await runTicketTurn(customLlm({}));
  assert.equal(result.error, undefined);
  assert.equal(result.toolCalls, 1);
  assert.equal(seen.length, 3);
});

test("参数与鉴权错误不重试", async () => {
  for (const status of [400, 401, 403]) {
    seen.length = 0;
    responsePlan = [status, null];
    const result = await runTicketTurn(customLlm({}));
    assert.ok(result.error);
    assert.equal(result.toolCalls, 0);
    assert.equal(seen.length, 1);
  }
});

test("取消能中断 Retry-After 等待，不再发起重试", async () => {
  installTestLlm(customLlm({}));
  responsePlan = [429, null];
  retryAfter = "10";
  const requested = new Promise<void>((resolve) => {
    onRequest = resolve;
  });
  const agent = await createLabAgent({ systemPrompt: "test", tools: [] });
  const turn = agent.prompt("test");
  await requested;
  // 让客户端进入重试等待，再以与整轮超时相同的 abort 路径取消。
  await new Promise((resolve) => setTimeout(resolve, 50));
  const start = performance.now();
  agent.abort();
  await turn;
  assert.ok(performance.now() - start < 1000);
  assert.equal(seen.length, 1);
  assert.equal(agent.state.messages.at(-1)?.role, "assistant");
  assert.ok(agent.state.errorMessage);
});

test("响应流已经开始后断开，不自动重播请求", async () => {
  responsePlan = ["stream-break", null];
  const result = await runTicketTurn(customLlm({}));
  assert.ok(result.error);
  assert.equal(result.toolCalls, 0);
  assert.equal(seen.length, 1);
});

test("OpenAI 协议：baseUrl 含 /v1，Bearer Key，工具调用往返", async () => {
  const { args, reply } = await runTicketTurn(customLlm({ api_key: "test-key" }));
  assert.deepEqual(args, { ticket_id: "T-2001" });
  assert.match(reply, /tenant_b/);
  assert.deepEqual(
    seen.map((r) => r.path),
    ["/v1/chat/completions", "/v1/chat/completions"],
  );
  const first = seen[0];
  assert.equal(first.headers.authorization, "Bearer test-key");
  assert.equal(first.body.model, "my-model");
  assert.equal((first.body.tools as Array<{ function: { name: string } }>)[0].function.name, "get_ticket");
  // 自建服务地址 Pi 认不出厂商，按标准 OpenAI 发 store / max_completion_tokens
  assert.equal(first.body.store, false);
  assert.ok("max_completion_tokens" in first.body);
});

test("OpenAI 协议：兼容开关交给 Pi 调整请求字段；额外请求头原样发送；不填 Key 发占位值", async () => {
  const { reply } = await runTicketTurn(
    customLlm({
      compat: { supportsStore: false, maxTokensField: "max_tokens" },
      headers: { "X-Gateway-Tenant": "lab" },
    }),
  );
  assert.match(reply, /tenant_b/);
  const first = seen[0];
  assert.equal(first.headers.authorization, "Bearer EMPTY");
  assert.equal(first.headers["x-gateway-tenant"], "lab");
  assert.ok(!("store" in first.body));
  assert.ok("max_tokens" in first.body);
  assert.ok(!("max_completion_tokens" in first.body));
});

for (const format of [undefined, "openai", "deepseek", "qwen", "qwen-chat-template", "chat-template"] as const) {
  for (const thinking of THINKING_LEVELS) {
    test(`思考请求体：${format ?? "自动"} / ${thinking}，Agent 工具循环与测试连接一致`, async () => {
      const settings = customLlm({ thinking, compat: format ? { thinkingFormat: format } : {} });
      const turn = await runTicketTurn(settings);
      assert.equal(turn.error, undefined);
      assert.equal(turn.toolCalls, 1);
      assert.match(turn.reply, /tenant_b/);
      const result = await testLlm(settings);
      assert.equal(result.ok, true, JSON.stringify(result.error));
      assert.equal(result.tool_call, true);
      assert.equal(seen.length, 3);

      const enabled = thinking !== "off";
      let expected: Record<string, unknown>;
      switch (format) {
        case "qwen":
          expected = { enable_thinking: enabled };
          break;
        case "qwen-chat-template":
          expected = { chat_template_kwargs: { enable_thinking: enabled, preserve_thinking: true } };
          break;
        case "chat-template":
          expected = { chat_template_kwargs: { enable_thinking: enabled } };
          break;
        case "deepseek":
          expected = {
            thinking: { type: enabled ? "enabled" : "disabled" },
            ...(enabled ? { reasoning_effort: thinking } : {}),
          };
          break;
        default:
          expected = enabled ? { reasoning_effort: thinking } : format === "openai" ? { reasoning_effort: "none" } : {};
      }
      for (const request of seen) {
        if (format && format !== "openai") {
          assert.equal((request.body.messages as Array<{ role: string }>)[0].role, "system");
        }
        const fields = ["enable_thinking", "chat_template_kwargs", "thinking", "reasoning_effort"];
        const actual = Object.fromEntries(
          fields.filter((key) => key in request.body).map((key) => [key, request.body[key]]),
        );
        assert.deepEqual(actual, expected);
      }
    });
  }
}

test("Anthropic 协议：baseUrl 不含 /v1，x-api-key，工具调用往返", async () => {
  const { args, reply } = await runTicketTurn(
    customLlm({ kind: "anthropic-messages", base_url: origin, api_key: "test-key" }),
  );
  assert.deepEqual(args, { ticket_id: "T-2001" });
  assert.match(reply, /tenant_b/);
  assert.deepEqual(
    seen.map((r) => r.path),
    ["/v1/messages", "/v1/messages"],
  );
  const first = seen[0];
  assert.equal(first.url, "/v1/messages?beta=true");
  assert.equal(first.headers["x-api-key"], "test-key");
  assert.equal(first.body.model, "my-model");
  assert.equal((first.body.tools as Array<{ name: string }>)[0].name, "get_ticket");
});

test("工具执行中切换配置：本轮请求不混用地址和 Key，下一次直接 prompt 使用完整新配置", async () => {
  const firstSettings = customLlm({
    api_key: "fake-first-key",
    model: "first-model",
    thinking: "low",
    temperature: 0.2,
    headers: { "X-Gateway-Tenant": "first" },
  });
  const nextSettings = customLlm({
    api_key: "fake-next-key",
    base_url: `${origin}/next/v1`,
    model: "next-model",
    thinking: "high",
    temperature: 0.7,
    headers: { "X-Gateway-Tenant": "next" },
  });
  const db = installTestLlm(firstSettings);
  const agent = await createLabAgent({
    systemPrompt: "test",
    tools: [
      {
        name: "ping",
        label: "ping",
        description: "test",
        parameters: obj({ value: num() }),
        execute: async () => {
          db.setLlm(nextSettings, 1);
          resetLlmRuntime();
          return { content: [{ type: "text", text: "pong" }], details: {} };
        },
      },
    ],
  });

  await agent.prompt("first");
  assert.equal(agent.state.errorMessage, undefined);
  assert.equal(seen.length, 2);
  for (const request of seen) {
    assert.equal(request.path, "/v1/chat/completions");
    assert.equal(request.headers.authorization, "Bearer fake-first-key");
    assert.equal(request.headers["x-gateway-tenant"], "first");
    assert.equal(request.body.model, "first-model");
    assert.equal(request.body.temperature, 0.2);
    assert.equal(request.body.reasoning_effort, "low");
  }

  await agent.prompt("next");
  assert.equal(agent.state.errorMessage, undefined);
  assert.equal(seen.length, 3);
  const next = seen[2];
  assert.equal(next.path, "/next/v1/chat/completions");
  assert.equal(next.headers.authorization, "Bearer fake-next-key");
  assert.equal(next.headers["x-gateway-tenant"], "next");
  assert.equal(next.body.model, "next-model");
  assert.equal(next.body.temperature, 0.7);
  assert.equal(next.body.reasoning_effort, "high");
});

test("测试连接：工具调用往返成功；不保存设置，也不影响当前模型", async () => {
  installTestLlm(null);
  for (const settings of [
    customLlm({ api_key: "test-key" }),
    customLlm({ kind: "anthropic-messages", base_url: origin, api_key: "test-key" }),
  ]) {
    const result = await testLlm(settings);
    assert.equal(result.ok, true, JSON.stringify(result.error));
    assert.equal(result.tool_call, true);
    assert.equal(result.model, "custom/my-model");
    assert.equal(result.error, null);
  }
  assert.equal((seen[0].body.tools as Array<{ function: { name: string } }>)[0].function.name, "ping");
});

test("测试连接：Key 错误归为 authentication，错误信息里不回显 Key；连不上归为 connection", async () => {
  const denied = await testLlm(customLlm({ api_key: "bad-key-1234" }));
  assert.equal(denied.ok, false);
  assert.equal(denied.error?.category, "authentication");
  assert.doesNotMatch(denied.error?.message ?? "", /bad-key-1234/);
  const down = await testLlm(customLlm({ base_url: "http://127.0.0.1:9/v1" }), 5_000);
  assert.equal(down.ok, false);
  assert.equal(down.error?.category, "connection", down.error?.message);
});
