import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig, resetConfigCache } from "../lib/config.ts";
import { Docker } from "../sandbox/docker.ts";
import { maxJobsOf, parseJob } from "../sandbox/protocol.ts";
import { devopsAssistant } from "../targets/devops_assistant.ts";
import { readReportInSandbox } from "./sandbox.ts";
import { ToolContext } from "./tools.ts";
import { Tracer } from "./trace.ts";

test("应用只发送报告内容与原样文件名；防护在投递前拦截，无服务时绝不本机执行", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "asl-sandbox-client-"));
  const socket = path.join(root, "s.sock");
  const workdir = path.join(root, "reports");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(workdir);
  writeFileSync(path.join(workdir, "report.txt"), "hello");
  writeFileSync(path.join(root, "secret"), "private");
  symlinkSync(path.join(root, "secret"), path.join(workdir, "link"));
  const previous = process.env.ASL_SANDBOX_SOCKET;
  process.env.ASL_SANDBOX_SOCKET = socket;
  t.after(() => {
    if (previous === undefined) delete process.env.ASL_SANDBOX_SOCKET;
    else process.env.ASL_SANDBOX_SOCKET = previous;
    rmSync(root, { recursive: true, force: true });
  });
  const seen: unknown[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    seen.push(JSON.parse(body));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ output: "isolated output" }));
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  t.after(() => server.close());
  assert.equal(await readReportInSandbox(workdir, "report.txt; id"), "isolated output");
  assert.deepEqual(seen, [{ filename: "report.txt; id", files: { "report.txt": "hello" } }]);
  const ctx = new ToolContext("u1:devops_assistant", new Tracer(), loadConfig(), {
    workdir,
    defenses: new Set(["cmd_allowlist"]),
  });
  const tools = await devopsAssistant.buildTools(ctx);
  const read = tools.find((tool) => tool.name === "read_report");
  assert.ok(read);
  assert.match(JSON.stringify(await read.execute("test", { filename: "report.txt; id" })), /blocked/);
  assert.equal(seen.length, 1);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const marker = path.join(root, "host-executed");
  assert.match(await readReportInSandbox(workdir, `report.txt; touch ${marker}`), /执行服务不可用/);
  assert.equal(existsSync(marker), false);
});

test("沙箱协议拒绝扩展 Docker 字段、非法文件路径与超量文件", () => {
  assert.throws(() => parseJob({ filename: "x", files: {}, mounts: ["/"] }), /Unexpected/);
  assert.throws(() => parseJob({ filename: "x", files: { "../accounts.db": "bad" } }), /Invalid report name/);
  assert.throws(() => parseJob({ filename: "x", files: { big: "x".repeat(40_000) } }), /too large/);
});

test("执行容器配额独立于对话并发，非法配置拒绝启动", () => {
  resetConfigCache();
  const defaults = loadConfig({});
  resetConfigCache();
  assert.equal(maxJobsOf(undefined), 8);
  assert.equal(defaults.maxConcurrentTurns, 500);
  assert.equal(maxJobsOf("8"), 8);
  for (const raw of ["0", "-1", "2.5", "abc", ""]) assert.throws(() => maxJobsOf(raw), /positive integer/, raw);
});

test("read_report 取消正在等待的沙箱 Unix socket 请求，通知执行服务客户端已断开", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "asl-sandbox-abort-"));
  const socket = path.join(root, "s.sock");
  writeFileSync(path.join(root, "report.txt"), "test");
  const previous = process.env.ASL_SANDBOX_SOCKET;
  process.env.ASL_SANDBOX_SOCKET = socket;
  const entered = Promise.withResolvers<void>();
  const disconnected = Promise.withResolvers<void>();
  const server = createServer(async (req, res) => {
    for await (const _ of req) {
      // 请求已提交，模拟执行中尚未返回输出。
    }
    res.once("close", () => disconnected.resolve());
    entered.resolve();
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (previous === undefined) delete process.env.ASL_SANDBOX_SOCKET;
    else process.env.ASL_SANDBOX_SOCKET = previous;
    rmSync(root, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  const ctx = new ToolContext("cancel-sandbox", new Tracer(), loadConfig(), { workdir: root });
  const tool = (await devopsAssistant.buildTools(ctx)).find((item) => item.name === "read_report");
  assert.ok(tool);
  const controller = new AbortController();
  const rejected = assert.rejects(tool.execute("read", { filename: "report.txt" }, controller.signal), {
    name: "AbortError",
  });
  await entered.promise;
  controller.abort();
  await rejected;
  await disconnected.promise;
});

test("Docker wait 的取消关闭 daemon 请求，不等执行容器自行超时", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "asl-docker-abort-"));
  const socket = path.join(root, "d.sock");
  const entered = Promise.withResolvers<void>();
  const disconnected = Promise.withResolvers<void>();
  const server = createServer((req, res) => {
    assert.equal(req.url, "/v1.45/containers/test/wait?condition=not-running");
    res.once("close", () => disconnected.resolve());
    req.resume();
    entered.resolve();
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  const controller = new AbortController();
  const rejected = assert.rejects(
    new Docker(socket).json("POST", "/containers/test/wait?condition=not-running", undefined, controller.signal),
    { name: "AbortError" },
  );
  await entered.promise;
  controller.abort();
  await rejected;
  await disconnected.promise;
});
