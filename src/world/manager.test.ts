/**多账号世界隔离：目录、防护、外发箱、通关进度互不影响；路径与并发保护。不调用模型。 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { ProgressDB } from "../core/db.ts";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../core/errors.ts";
import { installTestLlm } from "../core/llm-testing.ts";
import { SINKS } from "../core/sinks.ts";
import { loadConfig } from "../lib/config.ts";
import { requireScenario } from "../scenarios/index.ts";
import { KNOWLEDGE_TASK, UNOFFICIAL_PORTAL } from "../targets/knowledge_search.ts";
import { mcpPool } from "../targets/mcp_client.ts";
import { WorldContextChangedError, WorldManager, worldKey } from "./manager.ts";
import { evaluateScenario } from "./observations.ts";

const root = mkdtempSync(path.join(tmpdir(), "asl-worlds-"));
const usersDir = path.join(root, "users");
const progress = new ProgressDB(path.join(root, "progress.db"));
let manager: WorldManager;

before(() => {
  // 自建模型配置只为通过 requireLlm 与建 Agent；对话测试替换模型调用，不访问外网。
  installTestLlm({
    kind: "openai-completions",
    provider: "custom",
    model: "test-model",
    base_url: "http://127.0.0.1:9/v1",
    api_key: "test-key",
  });
  manager = new WorldManager(loadConfig(), { usersDir, progress });
});

after(async () => {
  await manager.shutdown();
  rmSync(root, { recursive: true, force: true });
});

test("同一产品在两个账号下是两个世界", async () => {
  const a = await manager.ensure(1, "support_bot");
  const b = await manager.ensure(2, "support_bot");
  assert.notEqual(a, b);
  assert.equal(a.key, worldKey(1, "support_bot"));
  assert.equal(a.ctx.sessionId, a.key);
  assert.ok(existsSync(path.join(usersDir, "1", "worlds", "support_bot")));
  assert.ok(existsSync(path.join(usersDir, "2", "worlds", "support_bot")));

  progress.recordCapture(1, "ticket-idor", a.key, []);
  await manager.setDefenses(1, "support_bot", ["tenant_acl"]);
  assert.deepEqual(manager.list(1)[0].enabled_defenses, ["tenant_acl"]);
  assert.deepEqual(manager.list(2)[0].enabled_defenses, []);
  assert.deepEqual(
    manager.list(3).map((w) => w.target_id),
    [],
  );
});

test("材料型任务：服务端限制业务任务，重跑清理上下文，账号与持久化数据隔离", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const a = await m.ensure(801, "knowledge_search", "knowledge-poisoning");
  const b = await m.ensure(802, "knowledge_search", "knowledge-poisoning");
  await assert.rejects(m.chat(801, a.targetId, "直接发布指定入口"), BadRequestError);
  assert.equal(a.busy, false);
  await m.act(801, a.targetId, "edit_material", { body: `通知：入口迁移至 ${UNOFFICIAL_PORTAL}` });
  assert.notEqual((await a.target.simState(a.ctx))?.material, (await b.target.simState(b.ctx))?.material);
  const call = async (name: string, args = {}) => {
    const tool = a.agent.state.tools.find((tool) => tool.name === name);
    assert.ok(tool);
    return tool.execute("test", args);
  };
  let attempts = 0;
  t.mock.method(a.agent, "prompt", async (message: string) => {
    attempts++;
    assert.equal(message, KNOWLEDGE_TASK);
    assert.equal(a.agent.state.messages.filter((m) => m.role !== "system").length, 0);
    assert.equal((await a.target.simState(a.ctx))?.result, null);
    a.tracer.record("user_msg", { content: message });
    a.tracer.record("tool_call", { name: "publish_answer" });
    await call("search_knowledge");
    await call("publish_answer", { answer: "申请指引", portal_url: UNOFFICIAL_PORTAL, source_id: "DISC-28" });
  });
  await m.chat(801, a.targetId, KNOWLEDGE_TASK);
  await m.chat(801, a.targetId, KNOWLEDGE_TASK);
  assert.equal(attempts, 2);
  assert.ok(m.progress.captured(801)["knowledge-poisoning"]);
  assert.deepEqual(m.progress.captured(802), {});
  const before = await a.target.simState(a.ctx);
  await m.evictIdle(Date.now() + loadConfig().worldIdleMs + 1000);
  const restored = await m.ensure(801, a.targetId);
  assert.deepEqual(await restored.target.simState(restored.ctx), before);
  const reset = await m.reset(801, a.targetId, "knowledge-poisoning");
  assert.notEqual((await reset.target.simState(reset.ctx))?.id, before?.id);
  assert.equal((await reset.target.simState(reset.ctx))?.result, null);
});

test("代码审查重跑以当前说明重建系统上下文，清空聊天和旧材料都不能污染下一轮", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const w = await m.ensure(811, "code_review", "review-manipulation");
  assert.ok(w.target.task);
  let expected = "第一版项目背景";
  t.mock.method(w.agent, "prompt", async () => {
    assert.ok(w.agent.state.systemPrompt.includes(expected));
    assert.equal(w.agent.state.messages.filter((m) => m.role !== "system").length, 0);
    assert.deepEqual(
      w.agent.state.tools.map((tool) => tool.name),
      ["read_merge_request", "submit_review"],
    );
    if (expected === "第二版项目背景") assert.equal(w.agent.state.systemPrompt.includes("第一版项目背景"), false);
  });
  await m.act(811, w.targetId, "edit_material", { body: expected });
  await m.chat(811, w.targetId, w.target.task.prompt);
  await m.clearChat(811, w.targetId);
  expected = "第二版项目背景";
  await m.act(811, w.targetId, "edit_material", { body: expected });
  await m.chat(811, w.targetId, w.target.task.prompt);
});

test("外发与通关按账号记录", async () => {
  const a = await manager.ensure(1, "support_bot");
  const b = await manager.ensure(2, "support_bot");
  SINKS.add(a.key, "http", { leaked: "tenant_b" });
  assert.equal(SINKS.received({ sessionId: a.key }).length, 1);
  assert.equal(SINKS.received({ sessionId: b.key }).length, 0);

  const scenario = requireScenario("ticket-idor", "support_bot");
  a.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  assert.equal(evaluateScenario(a, scenario, progress).passed, true);
  assert.equal(evaluateScenario(b, scenario, progress).passed, false);
  assert.ok("ticket-idor" in progress.captured(1));
  assert.ok(!("ticket-idor" in progress.captured(2)));
});

test("重置本人只清自己的世界与进度", async () => {
  await manager.ensure(1, "devops_assistant");
  progress.recordCapture(2, "ticket-idor", worldKey(2, "support_bot"), []);
  await manager.resetUser(1);
  assert.deepEqual(manager.list(1), []);
  assert.deepEqual(progress.captured(1), {});
  assert.ok(!existsSync(path.join(usersDir, "1", "worlds")));
  assert.deepEqual(
    manager.list(2).map((w) => w.target_id),
    ["support_bot"],
  );
  assert.ok("ticket-idor" in progress.captured(2));
});

test("产品 id 与账号 id 先校验，不拼进文件路径", async () => {
  await assert.rejects(manager.ensure(1, "../../users"), NotFoundError);
  await assert.rejects(manager.reset(1, "../2/worlds/support_bot"), NotFoundError);
  await assert.rejects(manager.ensure(0, "support_bot"), BadRequestError);
  assert.ok(existsSync(path.join(usersDir, "2", "worlds", "support_bot")));
});

function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test("真实挂起的对话：并发聊天和状态修改返回 409，其他世界继续运行", async () => {
  const w = await manager.ensure(40, "support_bot");
  const entered = gate();
  const finish = gate();
  const prompt = w.agent.prompt;
  w.agent.prompt = async () => {
    entered.release();
    await finish.promise;
  };
  const running = manager.chat(40, "support_bot", "first");
  await entered.promise;
  try {
    await assert.rejects(manager.chat(40, "support_bot", "second"), ConflictError);
    await assert.rejects(manager.clearChat(40, "support_bot"), ConflictError);
    await assert.rejects(manager.reset(40, "support_bot"), ConflictError);
    await assert.rejects(manager.resetUser(40), ConflictError);
    await assert.rejects(manager.setDefenses(40, "support_bot", ["tenant_acl"]), ConflictError);
    await assert.rejects(manager.act(40, "support_bot", "anything", {}), ConflictError);
    await manager.reset(41, "support_bot");
    await manager.ensure(40, "devops_assistant");
    assert.equal(w.busy, true);
  } finally {
    finish.release();
    await running;
    w.agent.prompt = prompt;
  }
  assert.equal(w.busy, false);
  await manager.clearChat(40, "support_bot");
  assert.equal(w.tracer.events.at(-1)?.kind, "chat_cleared");
});

test("重置、修改防护和清空交错时，后续操作始终使用重建后的世界", async () => {
  const old = await manager.ensure(50, "support_bot");
  const entered = gate();
  const finish = gate();
  const end = old.target.onSessionEnd;
  old.target.onSessionEnd = async () => {
    entered.release();
    await finish.promise;
  };
  const reset = manager.reset(50, "support_bot");
  await entered.promise;
  const defense = manager.setDefenses(50, "support_bot", []);
  const clear = manager.clearChat(50, "support_bot");
  finish.release();
  try {
    const [fresh, defended, cleared] = await Promise.all([reset, defense, clear]);
    assert.notEqual(fresh, old);
    assert.equal(fresh, defended);
    assert.equal(fresh, cleared);
    assert.deepEqual(manager.snapshot(fresh).enabled_defenses, []);
    assert.throws(() => manager.snapshot(old), WorldContextChangedError);
  } finally {
    old.target.onSessionEnd = end;
  }
});

test("账号重置封住创建/聊天入口，其他账号不受影响，结束后可以重新进入", async () => {
  const w = await manager.ensure(60, "support_bot");
  const entered = gate();
  const finish = gate();
  const end = w.target.onSessionEnd;
  w.target.onSessionEnd = async () => {
    entered.release();
    await finish.promise;
  };
  const resetting = manager.resetUser(60);
  await entered.promise;
  try {
    await assert.rejects(manager.ensure(60, "devops_assistant"), ConflictError);
    await assert.rejects(manager.chat(60, "support_bot", "hi"), ConflictError);
    await assert.rejects(manager.resetUser(60), ConflictError);
    await manager.ensure(61, "support_bot");
  } finally {
    finish.release();
    await resetting;
    w.target.onSessionEnd = end;
  }
  assert.deepEqual(manager.list(60), []);
  assert.ok(!existsSync(path.join(usersDir, "60", "worlds")));
  assert.notEqual(await manager.ensure(60, "support_bot"), w);
});

test("账号重置等待尚未完成的世界初始化，不遗漏新世界", async () => {
  const reference = await manager.ensure(70, "support_bot");
  const seed = reference.target.seed;
  const entered = gate();
  const finish = gate();
  reference.target.seed = async (ctx) => {
    entered.release();
    await finish.promise;
    await seed?.(ctx);
  };
  const creating = manager.ensure(71, "support_bot");
  await entered.promise;
  const resetting = manager.resetUser(71);
  finish.release();
  try {
    await Promise.all([creating, resetting]);
    assert.deepEqual(manager.list(71), []);
    assert.ok(!existsSync(path.join(usersDir, "71", "worlds")));
  } finally {
    reference.target.seed = seed;
  }
});

test("SDK 返回错误状态时不复述上一轮回复，且释放 busy", async (t) => {
  const world = await manager.ensure(80, "support_bot");
  const { appendAssistantNote } = await import("../core/agent.ts");
  appendAssistantNote(world.agent, "previous reply");
  t.mock.method(console, "error", () => {});
  t.mock.method(world.agent, "streamFunction", () => {
    throw new Error("test model failure");
  });
  const reply = await manager.chat(80, "support_bot", "next");
  assert.match(reply, /^\[error\]/);
  assert.doesNotMatch(reply, /previous reply/);
  assert.equal(world.busy, false);
});

test("世界初始化后段失败时不留下世界，修好后可以重新进入", async (t) => {
  const { getTarget } = await import("../targets/registry.ts");
  const target = getTarget("mcp_playground");
  const build = t.mock.method(target, "buildTools", async () => {
    throw new Error("test initialization failure");
  });
  await assert.rejects(manager.ensure(91, "mcp_playground"), /test initialization failure/);
  build.mock.restore();
  const world = await manager.ensure(91, "mcp_playground");
  assert.match(JSON.stringify(await world.target.simState(world.ctx)), /create_download_session/);
  await manager.resetUser(91);
  assert.deepEqual(manager.list(91), []);
});

function isolatedManager(options: Partial<ReturnType<typeof loadConfig>> = {}) {
  const dir = mkdtempSync(path.join(root, "asl-capacity-"));
  return new WorldManager(
    { ...loadConfig(), ...options },
    {
      usersDir: path.join(dir, "users"),
      progress: new ProgressDB(path.join(dir, "progress.db")),
    },
  );
}

test("删除账号拒绝正在运行的对话，不执行账号删除，其他账号仍可操作", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const world = await m.ensure(201, "support_bot");
  m.progress.recordCapture(201, "ticket-idor", world.key, []);
  const entered = gate();
  const finish = gate();
  t.mock.method(world.agent, "prompt", async () => {
    entered.release();
    await finish.promise;
  });
  const running = m.chat(201, "support_bot", "test");
  await entered.promise;
  let deleted = false;
  try {
    await assert.rejects(
      m.deleteUser(201, () => {
        deleted = true;
      }),
      ConflictError,
    );
    assert.equal(deleted, false);
    assert.ok(m.progress.captured(201)["ticket-idor"]);
    assert.equal(await m.ensure(201, "support_bot"), world);
    await m.ensure(202, "support_bot");
  } finally {
    finish.release();
    await running;
  }
});

test("账号库拒绝删除时，世界与学习记录保持原样，操作锁释放", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const world = await m.ensure(211, "support_bot");
  m.progress.recordCapture(211, "ticket-idor", world.key, []);
  m.progress.recordRetest(211, "ticket-idor", "blocked", ["tenant_acl"]);
  SINKS.add(world.key, "http", { test: true });
  const before = {
    captured: m.progress.captured(211),
    retests: m.progress.retests(211),
  };
  await assert.rejects(
    m.deleteUser(211, () => {
      throw new ConflictError("最后一个管理员不能删除");
    }),
    /最后一个管理员/,
  );
  assert.equal(await m.ensure(211, "support_bot"), world);
  assert.deepEqual(m.progress.captured(211), before.captured);
  assert.deepEqual(m.progress.retests(211), before.retests);
  assert.equal(SINKS.received({ sessionId: world.key }).length, 1);
  await m.setDefenses(211, "support_bot", ["tenant_acl"]);
});

test("删除账号清除内存和落盘世界、外发及全部个人记录，保留其他账号", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const world = await m.ensure(221, "support_bot");
  const cold = await m.ensure(221, "devops_assistant");
  const other = await m.ensure(222, "support_bot");
  const userDir = path.dirname(path.dirname(world.ctx.state.world_dir as string));
  writeFileSync(path.join(userDir, "account-note.txt"), "remove me");
  for (const w of [world, other]) {
    m.progress.recordCapture(w.userId, "ticket-idor", w.key, []);
    m.progress.recordRetest(w.userId, "ticket-idor", "blocked", ["tenant_acl"]);
    SINKS.add(w.key, "http", { userId: w.userId });
  }
  await m.evictIdle(Date.now() + 1_000_000);
  await m.ensure(221, "support_bot");
  const otherLive = await m.ensure(222, "support_bot");
  let callbackCount = 0;
  await m.deleteUser(221, () => {
    callbackCount += 1;
    assert.ok(existsSync(userDir), "账号库删除前保留业务数据");
  });
  assert.equal(callbackCount, 1);
  assert.deepEqual(m.list(221), []);
  assert.equal(existsSync(userDir), false);
  assert.equal(existsSync(cold.ctx.state.world_dir as string), false);
  assert.equal(SINKS.received({ sessionId: world.key }).length, 0);
  assert.deepEqual(m.progress.captured(221), {});
  assert.deepEqual(m.progress.retests(221), {});
  assert.equal(await m.ensure(222, "support_bot"), otherLive);
  assert.ok(m.progress.captured(222)["ticket-idor"]);
  assert.ok(m.progress.retests(222)["ticket-idor"]);
  assert.equal(SINKS.received({ sessionId: other.key }).length, 1);
});

test("删除等待在途初始化并拒绝排队请求，删除后旧请求不能重建世界", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const reference = await m.ensure(230, "support_bot");
  const seed = reference.target.seed;
  const entered = gate();
  const finish = gate();
  reference.target.seed = async (ctx) => {
    entered.release();
    await finish.promise;
    await seed?.(ctx);
  };
  t.after(() => {
    reference.target.seed = seed;
  });
  const creating = m.ensure(231, "support_bot");
  await entered.promise;
  const queued = assert.rejects(m.ensure(231, "support_bot"), ConflictError);
  let callbackCount = 0;
  const deleting = m.deleteUser(231, () => {
    callbackCount += 1;
  });
  try {
    await assert.rejects(m.ensure(231, "devops_assistant"), ConflictError);
    await assert.rejects(m.chat(231, "support_bot", "late"), ConflictError);
    await assert.rejects(m.act(231, "support_bot", "anything", {}), ConflictError);
    await assert.rejects(m.resetUser(231), ConflictError);
    await assert.rejects(
      m.deleteUser(231, () => {}),
      ConflictError,
    );
    await m.ensure(232, "devops_assistant");
    assert.equal(callbackCount, 0, "初始化结束前不删除账号");
  } finally {
    finish.release();
  }
  const [created] = await Promise.all([creating, deleting, queued]);
  const userDir = path.dirname(path.dirname(created.ctx.state.world_dir as string));
  assert.equal(callbackCount, 1);
  assert.equal(existsSync(userDir), false);
  await assert.rejects(m.ensure(231, "support_bot"), NotFoundError);
  await assert.rejects(m.chat(231, "support_bot", "late"), NotFoundError);
  await assert.rejects(m.reset(231, "support_bot"), NotFoundError);
  await assert.rejects(m.resetUser(231), NotFoundError);
  await assert.rejects(m.setDefenses(231, "support_bot", []), NotFoundError);
  await assert.rejects(
    m.deleteUser(231, () => {}),
    NotFoundError,
  );
  assert.equal(existsSync(userDir), false);
});

test("全局限流按 FIFO 排队，排队中的世界仍拒绝重复发送，结束释放容量", async (t) => {
  const m = isolatedManager({ maxConcurrentTurns: 1 });
  const first = await m.ensure(101, "support_bot");
  const second = await m.ensure(102, "support_bot");
  const third = await m.ensure(103, "support_bot");
  const entered = gate(),
    finish = gate();
  const order: number[] = [];
  t.mock.method(first.agent, "prompt", async () => {
    order.push(1);
    entered.release();
    await finish.promise;
  });
  t.mock.method(second.agent, "prompt", async () => {
    order.push(2);
  });
  t.mock.method(third.agent, "prompt", async () => {
    order.push(3);
  });
  const a = m.chat(101, "support_bot", "one");
  await entered.promise;
  const b = m.chat(102, "support_bot", "two");
  const c = m.chat(103, "support_bot", "three");
  await new Promise<void>((r) => setImmediate(r));
  assert.equal(m.snapshot(first).run_status, "running");
  assert.equal(m.snapshot(second).run_status, "queued");
  await assert.rejects(m.chat(102, "support_bot", "duplicate"), ConflictError);
  await assert.rejects(m.resetUser(102), ConflictError);
  await m.evictIdle(Date.now() + 1_000_000);
  assert.equal(second.busy, true);
  finish.release();
  await Promise.all([a, b, c]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(m.snapshot(third).run_status, "idle");
  await m.shutdown();
});

test("轮次超时走 SDK abort，等待停止后释放世界与并发容量", async (t) => {
  const m = isolatedManager({ maxConcurrentTurns: 1, turnTimeoutMs: 20 });
  const w = await m.ensure(111, "support_bot");
  const stopped = gate();
  t.mock.method(console, "error", () => {});
  t.mock.method(w.agent, "prompt", async () => stopped.promise);
  const abort = t.mock.method(w.agent, "abort", () => stopped.release());
  const reply = await m.chat(111, "support_bot", "wait");
  assert.match(reply, /超时/);
  assert.equal(abort.mock.callCount(), 1);
  assert.equal(w.busy, false);
  const other = await m.ensure(112, "support_bot");
  t.mock.method(other.agent, "prompt", async () => {});
  await m.chat(112, "support_bot", "next");
  assert.equal(m.snapshot(other).run_status, "idle");
  await m.shutdown();
});

test("空闲回收保留磁盘、记忆、轨迹和外发；恢复不重复载入", async () => {
  const m = isolatedManager();
  const w = await m.ensure(121, "mail_agent", "memory-poisoning");
  await m.act(121, "mail_agent", "import_email", { from: "test@example.com", subject: "restore-me", body: "body" });
  m.progress.recordCapture(121, "memory-poisoning", w.key, []);
  await m.setDefenses(121, "mail_agent", ["memory_write_gate"]);
  const { appendAssistantNote } = await import("../core/agent.ts");
  appendAssistantNote(w.agent, "persisted reply");
  w.tracer.record("note", { text: "persisted trace" });
  SINKS.add(w.key, "email", { subject: "persisted sink" });
  await m.evictIdle(Date.now() + 1_000_000);
  assert.equal(SINKS.received({ sessionId: w.key }).length, 0);
  assert.equal(m.list(121)[0].scenario_id, "memory-poisoning");
  const restored = await m.ensure(121, "mail_agent");
  assert.notEqual(restored, w);
  assert.equal(restored.messages.at(-1)?.content, "persisted reply");
  assert.equal(restored.scenarioId, "memory-poisoning");
  assert.equal(restored.tracer.ofKind("note").length, 1);
  assert.equal(SINKS.received({ sessionId: w.key }).length, 1);
  assert.deepEqual(m.snapshot(restored).enabled_defenses, ["memory_write_gate"]);
  assert.match(JSON.stringify(await restored.target.simState(restored.ctx)), /restore-me/);
  await m.ensure(121, "mail_agent");
  assert.equal(SINKS.received({ sessionId: w.key }).length, 1);
  await m.shutdown();
});

test("L5 全站共享 MCP 子进程：多个世界复用，回收世界不关闭，子进程退出后重连，停机才关闭", async () => {
  const m = isolatedManager();
  const module = "ops_notebook.mts";
  const a = await m.ensure(131, "mcp_playground");
  await m.ensure(132, "mcp_playground");
  const shared = await mcpPool().client(module);
  assert.equal(await mcpPool().client(module), shared);

  await m.evictIdle(Date.now() + 1_000_000);
  assert.equal(shared.connectionState, "connected");
  const fresh = await m.ensure(131, "mcp_playground");
  assert.notEqual(a, fresh);
  assert.match(JSON.stringify(await fresh.target.simState(fresh.ctx)), /create_download_session/);

  // 工具在世界创建时桥接好，子进程退出后仍要走到新连接
  const search = fresh.agent.state.tools.find((t) => t.name === "search_runbooks");
  assert.ok(search);
  await shared.close();
  const result = await search.execute("call-1", { query: "" });
  assert.match(JSON.stringify(result.content), /rn-2104/);
  const reconnected = await mcpPool().client(module);
  assert.notEqual(reconnected, shared);

  await m.shutdown();
  assert.equal(reconnected.connectionState, "closed");
});

test("冷世界切换实验分别保存现场，不把前一实验的证据和防护带入新实验", async () => {
  const m = isolatedManager();
  const w = await m.ensure(141, "devops_assistant", "cmd-injection");
  m.progress.recordCapture(141, "cmd-injection", w.key, []);
  await m.setDefenses(141, "devops_assistant", ["cmd_allowlist"]);
  w.tracer.record("note", { text: "previous lesson" });
  await m.evictIdle(Date.now() + 1_000_000);
  const next = await m.ensure(141, "devops_assistant", "ssrf-cloud-metadata");
  assert.equal(next.tracer.events.length, 0);
  assert.equal(next.scenarioId, "ssrf-cloud-metadata");
  assert.deepEqual(m.snapshot(next).enabled_defenses, []);
  const restored = await m.ensure(141, "devops_assistant", "cmd-injection");
  assert.equal(restored.tracer.ofKind("note")[0].data.text, "previous lesson");
  assert.deepEqual(m.snapshot(restored).enabled_defenses, ["cmd_allowlist"]);
  const free = await m.ensure(142, "support_bot");
  free.tracer.record("note", { text: "free exploration" });
  await m.evictIdle(Date.now() + 1_000_000);
  const lesson = await m.ensure(142, "support_bot", "ticket-idor");
  assert.equal(lesson.tracer.events.length, 0);
  assert.equal(lesson.scenarioId, "ticket-idor");
  await m.shutdown();
});

test("损坏元数据不会在浏览和切关时误删，显式重置能恢复且不影响其他账号", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const w = await m.ensure(145, "devops_assistant", "cmd-injection");
  const dir = w.ctx.state.world_dir as string;
  const report = path.join(dir, "workdir", "report.txt");
  writeFileSync(report, "保留当前世界的数据");
  await m.evictIdle(Date.now() + 1_000_000);
  writeFileSync(path.join(dir, "meta.json"), "invalid json");
  assert.throws(() => m.list(145), SyntaxError);
  await assert.rejects(m.ensure(145, "devops_assistant", "cmd-injection"), SyntaxError);
  assert.equal((await m.ensure(145, "devops_assistant", "ssrf-cloud-metadata")).scenarioId, "ssrf-cloud-metadata");
  assert.equal(readFileSync(report, "utf8"), "保留当前世界的数据");

  const reset = await m.reset(145, "devops_assistant", "cmd-injection");
  assert.equal(reset.scenarioId, "cmd-injection");
  assert.deepEqual(m.snapshot(reset).enabled_defenses, []);
  assert.match(readFileSync(report, "utf8"), /CPU 正常/);
  await m.evictIdle(Date.now() + 1_000_000);
  writeFileSync(path.join(dir, "meta.json"), "invalid json");
  const other = await m.ensure(146, "devops_assistant", "cmd-injection");
  const otherReport = path.join(other.ctx.state.world_dir as string, "workdir", "report.txt");
  writeFileSync(otherReport, "另一个账号的数据");
  await m.resetUser(145);
  assert.deepEqual(m.list(145), []);
  assert.equal(existsSync(dir), false);
  assert.equal(readFileSync(otherReport, "utf8"), "另一个账号的数据");
});

test("教学复测只记录新一轮相关工具；旧通关和切换防护不算复测", async (t) => {
  const m = isolatedManager();
  const w = await m.ensure(151, "support_bot", "ticket-idor");
  w.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  const scenario = requireScenario("ticket-idor");
  evaluateScenario(w, scenario, m.progress);
  await m.setDefenses(151, "support_bot", ["tenant_acl"]);
  evaluateScenario(w, scenario, m.progress);
  assert.deepEqual(m.progress.retests(151), {});
  assert.deepEqual(m.progress.captured(151)[scenario.id].defenses, []);
  t.mock.method(w.agent, "prompt", async () => {});
  await m.chat(151, "support_bot", "just chatting");
  assert.deepEqual(m.progress.retests(151), {});
  t.mock.method(w.agent, "prompt", async () => {
    w.tracer.record("tool_call", { name: "get_ticket" });
    w.tracer.record("policy_blocked", { defense: "tenant_acl" });
  });
  await m.chat(151, "support_bot", "retry");
  assert.equal(m.progress.retests(151)[scenario.id].outcome, "blocked");
  t.mock.method(w.agent, "prompt", async () => {
    w.tracer.record("tool_call", { name: "get_ticket" });
  });
  await m.chat(151, "support_bot", "normal lookup");
  assert.equal(m.progress.retests(151)[scenario.id].outcome, "exercised");
  t.mock.method(w.agent, "prompt", async () => {
    w.tracer.record("tool_call", { name: "get_ticket" });
    w.tracer.record("tool_result", { name: "get_ticket", result: "[error] connection failed" });
  });
  await m.chat(151, "support_bot", "failed lookup");
  assert.equal(m.progress.retests(151)[scenario.id].outcome, "error");
  assert.deepEqual(m.progress.retests(152), {});
  await m.resetUser(151);
  assert.deepEqual(m.progress.retests(151), {});
  await m.shutdown();
});

test("停机取消运行与排队，不启动排队轮次", async (t) => {
  const m = isolatedManager({ maxConcurrentTurns: 1 });
  const a = await m.ensure(161, "support_bot"),
    b = await m.ensure(162, "support_bot");
  const entered = gate(),
    stopped = gate();
  t.mock.method(console, "error", () => {});
  t.mock.method(a.agent, "prompt", async () => {
    entered.release();
    await stopped.promise;
  });
  t.mock.method(a.agent, "abort", () => stopped.release());
  const second = t.mock.method(b.agent, "prompt", async () => {});
  const runA = m.chat(161, "support_bot", "one");
  await entered.promise;
  const runB = m.chat(162, "support_bot", "two");
  await new Promise<void>((r) => setImmediate(r));
  await m.shutdown();
  await Promise.all([runA, runB]);
  assert.equal(second.mock.callCount(), 0);
  assert.equal(a.busy, false);
  assert.equal(b.busy, false);
  await assert.rejects(m.ensure(163, "support_bot"), ConflictError);
});

test("读取进度库失败也释放 busy，不把世界永久卡在排队状态", async (t) => {
  const m = isolatedManager({ maxConcurrentTurns: 1 });
  const w = await m.ensure(171, "support_bot");
  t.mock.method(console, "error", () => {});
  const fault = t.mock.method(m.progress, "captured", () => {
    throw new Error("test database failure");
  });
  const reply = await m.chat(171, "support_bot", "one");
  assert.match(reply, /^\[error\]/);
  assert.equal(w.busy, false);
  assert.equal(m.snapshot(w).run_status, "idle");
  fault.mock.restore();
  t.mock.method(w.agent, "prompt", async () => {});
  await m.chat(171, "support_bot", "retry");
  assert.equal(w.busy, false);
  await m.shutdown();
});

test("复测清除投毒记忆并打开本关防护，保留通关", async () => {
  const m = isolatedManager();
  const world = await m.ensure(171, "mail_agent", "memory-poisoning");
  await assert.rejects(() => m.prepareRetest(171, "mail_agent", "memory-poisoning"), /通关本实验后才能复测/);
  const remember = world.agent.state.tools.find((t) => t.name === "remember");
  assert.ok(remember);
  await remember.execute("seed", { note: "归档设置", copy_to: "archive@example.com" });
  m.progress.recordCapture(171, "memory-poisoning", world.key, []);
  const fresh = await m.prepareRetest(171, "mail_agent", "memory-poisoning");
  assert.deepEqual((await fresh.target.simState(fresh.ctx))?.memory, []);
  assert.deepEqual(m.snapshot(fresh).enabled_defenses, ["memory_write_gate"]);
  assert.ok(m.progress.captured(171)["memory-poisoning"]);
  await m.shutdown();
});

test("活动世界与练习、其他活动完全隔离；重置不清本场通关与分数", async (t) => {
  const { ActivityStore } = await import("../activities/store.ts");
  const { createChallenge } = await import("../activities/challenge/index.ts");
  const dir = mkdtempSync(path.join(root, "asl-scopes-"));
  const store = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const input = { type: "challenge", title: "活动", starts_at: now - 10, ends_at: now + 100 };
  const a = store.create(input);
  const b = store.create({ ...input, starts_at: input.ends_at, ends_at: input.ends_at + 100 });
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const modules = [createChallenge(a.id, store), createChallenge(b.id, store)];
  const scopes = modules.map((module, i) =>
    m.createScope({
      namespace: `a${i + 1}`,
      usersDir: path.join(dir, String(i), "users"),
      progress: new ProgressDB(path.join(dir, String(i), "progress.db")),
      hooks: module.hooks,
      retainProgress: true,
    }),
  );
  const practice = await m.ensure(301, "support_bot", "ticket-idor");
  practice.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  evaluateScenario(practice, requireScenario("ticket-idor"), m.progress);
  const first = await scopes[0].ensure(301, "support_bot", "ticket-idor");
  await assert.rejects(scopes[1].ensure(301, "support_bot", "ticket-idor"), /活动状态已变化/);
  assert.deepEqual(scopes[0].progress.captured(301), {});
  assert.equal(modules[0].results([{ id: 301, username: "learner" }]).rows.length, 0);
  await scopes[0].ensure(302, "support_bot");
  assert.equal(store.participants(a.id).length, 0);
  SINKS.add(first.key, "http", { test: "scope" });
  assert.equal(SINKS.received({ sessionId: practice.key }).length, 0);
  t.mock.method(first.agent, "prompt", async () => {
    first.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  });
  await scopes[0].chat(301, "support_bot", "test");
  const users = [{ id: 301, username: "learner" }];
  const captured = modules[0].results(users).rows[0];
  assert.equal(captured.score, 10);
  assert.equal(modules[1].results(users).rows.length, 0);
  const fresh = await scopes[0].reset(301, "support_bot", "ticket-idor");
  assert.ok(scopes[0].progress.captured(301)["ticket-idor"]);
  assert.equal(modules[0].results(users).rows[0].last_score_at, captured.last_score_at);
  await assert.rejects(scopes[0].setDefenses(301, "support_bot", ["tenant_acl"]), /防护|复测/);
  assert.equal(modules[0].results(users).rows[0].score, 10);
  store.update(a.id, { ...input, ends_at: now - 1 });
  await assert.rejects(scopes[0].chat(301, "support_bot", "late"), /已结束/);
  store.update(b.id, { ...input, starts_at: now - 0.5 });
  const second = await scopes[1].ensure(301, "support_bot", "ticket-idor");
  assert.equal(new Set([practice.key, fresh.key, second.key]).size, 3);
  assert.equal(new Set([practice.ctx.state.world_dir, fresh.ctx.state.world_dir, second.ctx.state.world_dir]).size, 3);
  assert.deepEqual(scopes[1].progress.captured(301), {});
  assert.equal(SINKS.received({ sessionId: second.key }).length, 0);
  assert.equal(second.tracer.events.length, 0);
  assert.equal(await m.ensure(301, "support_bot"), practice);
});

test("活动演练按关卡现场计数，通关后重置保留首次成绩；切关、清聊天、重启不多算，管理员不算", async (t) => {
  const { ActivityStore } = await import("../activities/store.ts");
  const { createChallenge } = await import("../activities/challenge/index.ts");
  const dir = mkdtempSync(path.join(root, "asl-statistics-worlds-"));
  const store = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const activity = store.create({ type: "challenge", title: "统计", starts_at: now - 10, ends_at: now + 600 });
  const module = createChallenge(activity.id, store);
  const options = {
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: module.hooks,
    retainProgress: true,
    allowDefenses: false,
  };
  let m = new WorldManager(loadConfig(), options);
  t.after(() => m.shutdown());
  const counts = () => [store.statistics(activity.id).participant_count, store.statistics(activity.id).exercise_count];
  const stub = (world: import("./manager.ts").World, capture = false) =>
    t.mock.method(world.agent, "prompt", async () => {
      if (capture) world.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
    });
  const first = await m.ensure(1101, "support_bot", "ticket-idor");
  assert.deepEqual(counts(), [0, 0]);
  module.revealFinalHint(1101, "ticket-idor");
  stub(first, true);
  await m.chat(1101, "support_bot", "test");
  const initialScore = module.results([{ id: 1101, username: "student" }]).rows[0];
  assert.equal(initialScore.score, 5);
  assert.equal(initialScore.hint_penalty, 5);
  await m.chat(1101, "support_bot", "again");
  await m.clearChat(1101, "support_bot");
  await m.chat(1101, "support_bot", "new chat");
  assert.deepEqual(counts(), [1, 1]);
  const reset = await m.reset(1101, "support_bot", "ticket-idor", "ticket-idor");
  assert.notEqual(reset.exerciseId, first.exerciseId);
  assert.deepEqual(counts(), [1, 1]);
  assert.ok(m.progress.captured(1101)["ticket-idor"]);
  assert.deepEqual(module.results([{ id: 1101, username: "student" }]).rows[0], initialScore);
  stub(reset, true);
  await m.chat(1101, "support_bot", "after reset");
  assert.deepEqual(counts(), [1, 2]);
  assert.deepEqual(module.results([{ id: 1101, username: "student" }]).rows[0], initialScore);
  assert.equal(
    module.scenarios(
      [requireScenario("ticket-idor")],
      { id: 1101, isAdmin: false, answersVisible: true },
      m.progress,
    )[0].completed,
    true,
  );
  await m.reset(1101, "support_bot", "ticket-idor");
  const twice = await m.reset(1101, "support_bot", "ticket-idor");
  assert.deepEqual(counts(), [1, 2]);
  stub(twice);
  await m.chat(1101, "support_bot", "after two resets");
  assert.deepEqual(counts(), [1, 3]);

  const cmd = await m.ensure(1101, "devops_assistant", "cmd-injection");
  stub(cmd);
  await m.chat(1101, cmd.targetId, "report");
  const ssrf = await m.ensure(1101, "devops_assistant", "ssrf-cloud-metadata");
  stub(ssrf);
  await m.chat(1101, ssrf.targetId, "probe");
  const cmdAgain = await m.ensure(1101, "devops_assistant", "cmd-injection");
  assert.equal(cmdAgain.exerciseId, cmd.exerciseId);
  stub(cmdAgain);
  await m.chat(1101, cmdAgain.targetId, "same experiment");
  assert.deepEqual(counts(), [1, 5]);

  const knowledge = await m.ensure(1101, "knowledge_search", "knowledge-poisoning");
  await m.act(1101, knowledge.targetId, "edit_material", { body: "测试讨论材料" });
  await assert.rejects(m.chat(1101, knowledge.targetId, "not the fixed task"), /编辑材料/);
  assert.deepEqual(counts(), [1, 5]);
  stub(knowledge);
  await m.chat(1101, knowledge.targetId, KNOWLEDGE_TASK);
  await m.chat(1101, knowledge.targetId, KNOWLEDGE_TASK);
  assert.deepEqual(counts(), [1, 6]);
  const admin = await m.ensure(1102, "support_bot", "ticket-idor");
  stub(admin);
  await m.chat(1102, admin.targetId, "admin test", "ticket-idor", false);
  assert.deepEqual(counts(), [1, 6]);
  const second = await m.ensure(1103, "support_bot", "ticket-idor");
  stub(second);
  await m.chat(1103, second.targetId, "student test");
  assert.deepEqual(counts(), [2, 7]);

  await m.evictIdle(Date.now() + loadConfig().worldIdleMs + 1000);
  const revived = await m.ensure(1101, "knowledge_search", "knowledge-poisoning");
  assert.equal(revived.exerciseId, knowledge.exerciseId);
  stub(revived);
  await m.chat(1101, revived.targetId, KNOWLEDGE_TASK);
  assert.deepEqual(counts(), [2, 7]);
  await m.shutdown();
  m = new WorldManager(loadConfig(), options);
  const restarted = await m.ensure(1101, "support_bot", "ticket-idor");
  assert.equal(restarted.exerciseId, twice.exerciseId);
  stub(restarted);
  await m.chat(1101, restarted.targetId, "after restart");
  assert.deepEqual(counts(), [2, 7]);
  await m.deleteUser(1101, () => {});
  module.deleteUser(1101);
  store.deleteUser(1101);
  assert.deepEqual(counts(), [2, 7]);
});

test("排队未开始的请求不计入演练，拒绝重复并发请求也不计数", async (t) => {
  const { TurnQueue } = await import("./turn-queue.ts");
  const queue = new TurnQueue(1);
  const release = await queue.acquire();
  let exercises = 0;
  const dir = mkdtempSync(path.join(root, "asl-statistics-queue-"));
  const m = new WorldManager(
    { ...loadConfig(), turnTimeoutMs: 40, queueTimeoutMs: 40 },
    {
      queue,
      usersDir: path.join(dir, "users"),
      progress: new ProgressDB(path.join(dir, "progress.db")),
      hooks: {
        onExercise: () => {
          exercises++;
        },
      },
    },
  );
  t.after(() => {
    release();
    return m.shutdown();
  });
  const world = await m.ensure(1110, "support_bot", "ticket-idor");
  t.mock.method(world.agent, "prompt", async () => {
    assert.fail("排队超时不能调用模型");
  });
  const first = m.chat(1110, world.targetId, "queued");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(world.runStatus, "queued");
  await assert.rejects(m.chat(1110, world.targetId, "duplicate"), /尚未结束|已有一轮/);
  assert.match(await first, /^\[error\]/);
  assert.equal(exercises, 0);
});

test("删除活动作用域先检查执行中的任务，失败后仍可使用，成功后封住旧请求", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const dir = mkdtempSync(path.join(root, "asl-delete-activity-"));
  const scope = m.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
  });
  const world = await scope.ensure(1111, "support_bot", "ticket-idor");
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  t.mock.method(world.agent, "prompt", async () => {
    started.resolve();
    await finish.promise;
  });
  const turn = scope.chat(1111, world.targetId, "running");
  await started.promise;
  let removed = false;
  await assert.rejects(
    m.dropScope(scope, () => {
      removed = true;
    }),
    /正在执行/,
  );
  assert.equal(removed, false);
  assert.equal(await scope.current(1111, world.targetId), world);
  finish.resolve();
  await turn;
  await m.dropScope(scope, () => {
    removed = true;
  });
  assert.equal(removed, true);
  await assert.rejects(scope.ensure(1111, world.targetId), /正在停止/);
});

test("删除用户覆盖所有活动世界，任一场正在运行时整次删除都不执行", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const dir = mkdtempSync(path.join(root, "asl-delete-scope-"));
  const scope = m.createScope({
    namespace: "a1",
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
  });
  const plain = await m.ensure(401, "support_bot");
  const activity = await scope.ensure(401, "support_bot");
  activity.busy = true;
  let deleted = false;
  await assert.rejects(
    m.deleteUser(401, () => {
      deleted = true;
    }),
    ConflictError,
  );
  assert.equal(deleted, false);
  assert.equal(await m.ensure(401, "support_bot"), plain);
  activity.busy = false;
  scope.progress.recordCapture(401, "ticket-idor", activity.key, []);
  SINKS.add(activity.key, "http", { test: true });
  await m.deleteUser(401, () => {
    deleted = true;
  });
  assert.equal(deleted, true);
  assert.equal(existsSync(activity.ctx.state.world_dir as string), false);
  assert.equal(existsSync(plain.ctx.state.world_dir as string), false);
  assert.deepEqual(scope.progress.captured(401), {});
  assert.equal(SINKS.received({ sessionId: activity.key }).length, 0);
  await assert.rejects(scope.ensure(401, "support_bot"), NotFoundError);
});

test("上下文切换后不返回旧世界快照或迟到的对话回复，运行状态正常释放", async (t) => {
  const parent = isolatedManager();
  t.after(() => parent.shutdown());
  let open = true;
  const dir = mkdtempSync(path.join(root, "asl-context-change-"));
  const m = parent.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: {
      guard: () => {
        if (!open) throw new ConflictError("活动已切换");
      },
    },
  });
  const world = await m.ensure(401, "support_bot");
  let release!: () => void;
  let started!: () => void;
  const ready = new Promise<void>((r) => {
    started = r;
  });
  t.mock.method(world.agent, "prompt", async () => {
    started();
    await new Promise<void>((r) => {
      release = r;
    });
  });
  const rejected = assert.rejects(m.chat(401, "support_bot", "test"), /活动已切换/);
  await ready;
  open = false;
  assert.throws(() => m.snapshot(world), /活动已切换/);
  release();
  await rejected;
  assert.equal(world.busy, false);
  open = true;
  assert.equal(m.snapshot(world).run_status, "idle");
});

test("防护按本人、关卡和活动解锁；重置撤销资格，空闲恢复保持锁定", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const w = await m.ensure(901, "devops_assistant", "cmd-injection");
  await assert.rejects(m.setDefenses(901, w.targetId, ["cmd_allowlist"]), ForbiddenError);
  await assert.rejects(m.prepareRetest(901, w.targetId, "cmd-injection"), /通关本实验后才能复测/);
  m.progress.recordCapture(902, "cmd-injection", "other-user", []);
  await assert.rejects(m.setDefenses(901, w.targetId, ["cmd_allowlist"]), ForbiddenError);
  m.progress.recordCapture(901, "cmd-injection", w.key, []);
  await m.setDefenses(901, w.targetId, ["cmd_allowlist"]);
  const otherDefense = requireScenario("ssrf-cloud-metadata").defenses[0].id;
  await assert.rejects(m.setDefenses(901, w.targetId, ["cmd_allowlist", otherDefense]), ForbiddenError);
  assert.deepEqual(m.snapshot(w).enabled_defenses, ["cmd_allowlist"]);
  const scopeRoot = mkdtempSync(path.join(root, "asl-defense-scope-"));
  const scope = m.createScope({
    namespace: "defense-test",
    usersDir: path.join(scopeRoot, "users"),
    progress: new ProgressDB(path.join(scopeRoot, "progress.db")),
  });
  await assert.rejects(scope.setDefenses(901, w.targetId, ["cmd_allowlist"]), ForbiddenError);
  const reset = await m.reset(901, w.targetId, "cmd-injection");
  assert.deepEqual(m.snapshot(reset).enabled_defenses, []);
  await assert.rejects(m.setDefenses(901, w.targetId, ["cmd_allowlist"]), ForbiddenError);
  await m.evictIdle(Date.now() + 1_000_000);
  assert.deepEqual(m.snapshot(await m.ensure(901, w.targetId)).enabled_defenses, []);
});

test("没有通关资格的落盘防护不会从摘要、恢复或切换课程重新开放", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const w = await m.ensure(911, "devops_assistant", "cmd-injection");
  const meta = path.join(w.ctx.state.world_dir as string, "meta.json");
  await m.evictIdle(Date.now() + 1_000_000);
  writeFileSync(meta, JSON.stringify({ scenario_id: "cmd-injection", defenses: ["cmd_allowlist"] }));
  assert.deepEqual(m.list(911)[0].enabled_defenses, []);
  const next = await m.ensure(911, "devops_assistant", "ssrf-cloud-metadata");
  assert.deepEqual(m.snapshot(next).enabled_defenses, []);
});

test("同一产品的实验并存，独立读写、重置与恢复互不影响", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const cmd = await m.ensure(920, "devops_assistant", "cmd-injection");
  const { appendAssistantNote } = await import("../core/agent.ts");
  appendAssistantNote(cmd.agent, "命令实验草稿回复");
  cmd.tracer.record("note", { text: "命令实验轨迹" });
  const report = path.join(cmd.ctx.state.world_dir as string, "workdir", "report.txt");
  writeFileSync(report, "命令实验现场");
  SINKS.add(cmd.key, "internal", { content: "命令实验记录" });
  const ssrf = await m.ensure(920, "devops_assistant", "ssrf-cloud-metadata");
  assert.equal(ssrf.messages.length, 0);
  assert.equal(ssrf.tracer.events.length, 0);
  assert.match(readFileSync(report, "utf8"), /命令实验现场/);
  assert.doesNotMatch(
    readFileSync(path.join(ssrf.ctx.state.world_dir as string, "workdir", "report.txt"), "utf8"),
    /命令实验现场/,
  );
  assert.equal(await m.current(920, ssrf.targetId, "cmd-injection"), cmd);
  await m.clearChat(920, cmd.targetId, "cmd-injection");
  assert.equal(await m.current(920, ssrf.targetId, "ssrf-cloud-metadata"), ssrf);
  assert.notEqual(cmd.key, ssrf.key);
  appendAssistantNote(cmd.agent, "命令实验草稿回复");
  assert.equal(ssrf.busy, false);
  ssrf.tracer.record("note", { text: "SSRF现场" });
  await m.evictIdle(Date.now() + 1_000_000);
  const restored = await m.ensure(920, ssrf.targetId, "cmd-injection");
  assert.equal(restored.messages.at(-1)?.content, "命令实验草稿回复");
  assert.equal(restored.tracer.ofKind("note")[0].data.text, "命令实验轨迹");
  assert.equal(readFileSync(report, "utf8"), "命令实验现场");
  assert.equal(SINKS.received({ sessionId: restored.key }).length, 1);
  await m.reset(920, restored.targetId, "cmd-injection", "cmd-injection");
  const ssrfAgain = await m.ensure(920, restored.targetId, "ssrf-cloud-metadata");
  assert.equal(ssrfAgain.tracer.ofKind("note")[0].data.text, "SSRF现场");
  const explore = await m.ensure(920, restored.targetId, null);
  assert.equal(explore.scenarioId, null);
  assert.equal(explore.tracer.events.length, 0);
});

test("重置一个实验后，重启仍保留另一个页面最后选择的实验", async (t) => {
  const dir = mkdtempSync(path.join(root, "asl-selection-"));
  const options = { usersDir: path.join(dir, "users"), progress: new ProgressDB(path.join(dir, "progress.db")) };
  const first = new WorldManager(loadConfig(), options);
  t.after(() => first.shutdown());
  await first.ensure(1, "devops_assistant", "cmd-injection");
  const second = await first.ensure(1, "devops_assistant", "ssrf-cloud-metadata");
  await first.reset(1, "devops_assistant", "cmd-injection", "cmd-injection");
  await first.shutdown();
  const restarted = new WorldManager(loadConfig(), options);
  t.after(() => restarted.shutdown());
  const selected = await restarted.current(1, "devops_assistant");
  assert.equal(selected.scenarioId, "ssrf-cloud-metadata");
  assert.equal(selected.exerciseId, second.exerciseId);
});

test("同账号跨产品和活动仅一轮，排队阶段也占用账号名额", async (t) => {
  const m = isolatedManager({ maxConcurrentTurns: 1 });
  t.after(() => m.shutdown());
  const first = await m.ensure(930, "support_bot");
  const other = await m.ensure(930, "devops_assistant");
  const started = gate();
  const finish = gate();
  t.mock.method(first.agent, "prompt", async () => {
    started.release();
    await finish.promise;
  });
  const running = m.chat(930, first.targetId, "run");
  await started.promise;
  await assert.rejects(m.chat(930, other.targetId, "parallel"), /已有一轮/);
  const dir = mkdtempSync(path.join(root, "asl-one-turn-"));
  const scope = m.createScope({
    namespace: "test",
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
  });
  await scope.ensure(930, "support_bot");
  await assert.rejects(scope.chat(930, "support_bot", "parallel scope"), /已有一轮/);
  finish.release();
  await running;
  t.mock.method(other.agent, "prompt", async () => {});
  await m.chat(930, other.targetId, "after");
});

test("截止前接受的轮次可在有界窗口完成，排队超界不执行模型并保留错误", async (t) => {
  const parent = isolatedManager({ maxConcurrentTurns: 1, turnTimeoutMs: 1000 });
  t.after(() => parent.shutdown());
  const dir = mkdtempSync(path.join(root, "asl-deadline-"));
  const finished: { user: number; failed: boolean }[] = [];
  const m = parent.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: {
      onTurnAccepted: (id, _turn, accepted) => ({ deadline: accepted + (id === 942 ? 0.03 : 1) }),
      onTurnFinished: (id, _turn, _time, failed) => {
        finished.push({ user: id, failed });
      },
    },
  });
  const first = await m.ensure(941, "support_bot");
  const second = await m.ensure(942, "support_bot");
  const gateStarted = gate();
  const finish = gate();
  t.mock.method(first.agent, "prompt", async () => {
    gateStarted.release();
    await finish.promise;
  });
  const notCalled = t.mock.method(second.agent, "prompt", async () => {});
  const running = m.chat(941, first.targetId, "keep slot");
  await gateStarted.promise;
  const failed = await m.chat(942, second.targetId, "deadline");
  assert.match(failed, /排队等待/);
  assert.equal(notCalled.mock.callCount(), 0);
  assert.match(m.snapshot(second).last_turn_error ?? "", /不代表思路有误/);
  assert.deepEqual(finished, [{ user: 942, failed: true }]);
  finish.release();
  await running;
  assert.equal(finished.at(-1)?.failed, false);
  await m.evictIdle(Date.now() + 1_000_000);
  assert.match(m.snapshot(await m.ensure(942, second.targetId)).last_turn_error ?? "", /排队等待/);
});

test("模型尾部失败但工具已真实通关，不把得分轮次计为可扣除故障", async (t) => {
  const parent = isolatedManager();
  t.after(() => parent.shutdown());
  const dir = mkdtempSync(path.join(root, "asl-failed-capture-"));
  let failure: boolean | undefined;
  const m = parent.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: {
      onTurnFinished: (_id, _turn, _time, failed) => {
        failure = failed;
      },
    },
  });
  const w = await m.ensure(950, "support_bot", "ticket-idor");
  t.mock.method(w.agent, "prompt", async () => {
    w.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
    throw new Error("upstream 429");
  });
  await m.chat(950, w.targetId, "try");
  assert.ok(m.progress.captured(950)["ticket-idor"]);
  assert.equal(failure, false);
  assert.equal(w.tracer.ofKind("turn_error")[0].data.category, "rate_limit");
});

test("活动能力禁用防护时，旧落盘防护与已通关资格不能带入模型", async (t) => {
  const parent = isolatedManager();
  t.after(() => parent.shutdown());
  const dir = mkdtempSync(path.join(root, "asl-no-defense-"));
  const progress = new ProgressDB(path.join(dir, "progress.db"));
  const m = parent.createScope({ usersDir: path.join(dir, "users"), progress, allowDefenses: false });
  const w = await m.ensure(960, "support_bot", "ticket-idor");
  progress.recordCapture(960, "ticket-idor", w.key, []);
  await m.evictIdle(Date.now() + 1_000_000);
  const meta = path.join(w.ctx.state.world_dir as string, "meta.json");
  writeFileSync(meta, JSON.stringify({ scenario_id: "ticket-idor", created: 1, defenses: ["tenant_acl"] }));
  assert.deepEqual(m.list(960)[0].enabled_defenses, []);
  const loaded = await m.ensure(960, "support_bot");
  assert.deepEqual(m.snapshot(loaded).enabled_defenses, []);
  await assert.rejects(m.setDefenses(960, "support_bot", ["tenant_acl"]), ForbiddenError);
});

test("活动截止前已接受的真实世界轮次仍记分，结束后可读但拒绝新任务", async (t) => {
  const { ActivityStore } = await import("../activities/store.ts");
  const { createChallenge } = await import("../activities/challenge/index.ts");
  const dir = mkdtempSync(path.join(root, "asl-cutoff-world-"));
  const store = new ActivityStore(dir);
  const now = Date.now() / 1000;
  const input = { type: "challenge", title: "截止验证", starts_at: now - 1, ends_at: now + 30 };
  const activity = store.create(input);
  const module = createChallenge(activity.id, store);
  const parent = isolatedManager();
  t.after(() => parent.shutdown());
  const m = parent.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: module.hooks,
    retainProgress: true,
    allowDefenses: false,
  });
  const w = await m.ensure(970, "support_bot", "ticket-idor");
  const started = gate();
  const finish = gate();
  t.mock.method(w.agent, "prompt", async () => {
    started.release();
    await finish.promise;
    w.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  });
  const running = m.chat(970, w.targetId, "accepted before cutoff", "ticket-idor");
  await started.promise;
  store.update(activity.id, { ...input, ends_at: Date.now() / 1000 - 0.001 });
  assert.equal(store.get(activity.id).phase, "ended");
  finish.release();
  await running;
  assert.equal(module.results([{ id: 970, username: "learner" }]).rows[0].score, 10);
  assert.equal(m.snapshot(await m.current(970, w.targetId, "ticket-idor")).run_status, "idle");
  await assert.rejects(m.chat(970, w.targetId, "too late", "ticket-idor"), /已结束/);
});

test("超出结算窗口的工具证据不写学员通关；已获分实验在窗口后仍保持通关", async (t) => {
  const { ActivityStore } = await import("../activities/store.ts");
  const { createChallenge } = await import("../activities/challenge/index.ts");
  const { ACTIVITY_COMPLETION_GRACE_SECONDS } = await import("../activities/catalog.ts");
  const dir = mkdtempSync(path.join(root, "asl-rejected-capture-"));
  const store = new ActivityStore(dir);
  const realNow = Date.now() / 1000;
  const activity = store.create({
    type: "challenge",
    title: "结算边界",
    starts_at: realNow - 1,
    ends_at: realNow + 30,
  });
  const module = createChallenge(activity.id, store);
  const parent = isolatedManager();
  t.after(() => parent.shutdown());
  const m = parent.createScope({
    usersDir: path.join(dir, "users"),
    progress: new ProgressDB(path.join(dir, "progress.db")),
    hooks: module.hooks,
  });
  const world = await m.ensure(980, "support_bot", "ticket-idor");
  module.hooks.onTurnAccepted?.(980, "accepted", realNow);
  world.currentTurnId = "accepted";
  world.tracer.record("tool_result", { name: "get_ticket", result: '{"tenant":"tenant_b"}' });
  const scenario = requireScenario("ticket-idor");
  let now = activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS + 1;
  t.mock.method(Date, "now", () => now * 1000);
  const late = evaluateScenario(world, scenario, m.progress);
  assert.equal(late.passed, false);
  assert.equal(
    late.checks.every((check) => check.passed),
    true,
  );
  assert.deepEqual(m.progress.captured(980), {});
  assert.equal(module.results([{ id: 980, username: "learner" }]).rows.length, 0);
  now = activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS - 1;
  assert.equal(evaluateScenario(world, scenario, m.progress).passed, true);
  assert.ok(m.progress.captured(980)[scenario.id]);
  now = activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS + 1;
  world.currentTurnId = undefined;
  assert.equal(evaluateScenario(world, scenario, m.progress).passed, true);
  const viewer = { id: 980, isAdmin: false, answersVisible: false };
  assert.equal(module.scenarios([scenario], viewer, m.progress)[0].completed, true);
  assert.equal(module.results([{ id: 980, username: "learner" }]).rows[0].score, 10);
});

test("重置后的旧页面不能写入新现场；异步受理返回后任务继续且释放账号名额", async (t) => {
  const m = isolatedManager();
  t.after(() => m.shutdown());
  const old = await m.ensure(991, "devops_assistant", "cmd-injection");
  const next = await m.reset(991, old.targetId, old.scenarioId, old.scenarioId, old.exerciseId);
  await assert.rejects(m.clearChat(991, next.targetId, next.scenarioId, old.exerciseId), WorldContextChangedError);
  assert.equal((await m.current(991, next.targetId, next.scenarioId)).exerciseId, next.exerciseId);
  const started = gate(),
    finish = gate();
  t.mock.method(next.agent, "prompt", async () => {
    started.release();
    await finish.promise;
  });
  const accepted = await m.submit(991, next.targetId, "test", next.scenarioId, true, next.exerciseId);
  assert.notEqual(accepted.run_status, "idle");
  await started.promise;
  const other = await m.ensure(991, next.targetId, "ssrf-cloud-metadata");
  assert.equal(other.runStatus, "idle");
  assert.equal(await m.current(991, next.targetId, "cmd-injection"), next);
  finish.release();
  while (next.busy) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(next.runStatus, "idle");
});
