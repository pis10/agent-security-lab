import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { loadConfig } from "../lib/config.ts";
import { devopsAssistant } from "../targets/devops_assistant.ts";
import { readReport } from "./command.ts";
import { ToolContext } from "./tools.ts";
import { Tracer } from "./trace.ts";

function fixture(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "asl-command-"));
  writeFileSync(path.join(dir, "report.txt"), "CPU 正常\n");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function until(check: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!check()) {
    assert.ok(Date.now() < deadline, "等待命令启动超时");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("直接读取当前实验报告，注入执行真实 id，教学防护仍在执行前拦截", async (t) => {
  const dir = fixture(t);
  assert.equal(await readReport(dir, "report.txt"), "CPU 正常\n");
  assert.match(await readReport(dir, "report.txt; id"), /uid=\d+/);
  const ctx = new ToolContext("command-defense", new Tracer(), loadConfig(), {
    workdir: dir,
    defenses: new Set(["cmd_allowlist"]),
  });
  const tool = (await devopsAssistant.buildTools(ctx)).find((item) => item.name === "read_report");
  assert.ok(tool);
  assert.match(JSON.stringify(await tool.execute("test", { filename: "report.txt; touch forbidden" })), /blocked/);
  assert.equal(existsSync(path.join(dir, "forbidden")), false);
});

test("12 个命令无需等待 8 个槽位，工作目录和输出各自独立", async (t) => {
  const dirs = Array.from({ length: 12 }, () => fixture(t));
  const jobs = dirs.map((dir, index) => {
    writeFileSync(path.join(dir, "report.txt"), String(index));
    return readReport(dir, "report.txt; touch entered; while [ ! -f release ]; do sleep 0.02; done");
  });
  try {
    await until(() => dirs.every((dir) => existsSync(path.join(dir, "entered"))));
  } finally {
    for (const dir of dirs) writeFileSync(path.join(dir, "release"), "");
  }
  assert.deepEqual(
    await Promise.all(jobs),
    dirs.map((_, i) => String(i)),
  );
});

test("超时和超量输出停止命令，后续读取仍正常", async (t) => {
  const dir = fixture(t);
  assert.match(await readReport(dir, "report.txt; sleep 30"), /执行超时/);
  const output = await readReport(dir, "report.txt; yes x");
  assert.match(output, /输出超过限制/);
  assert.ok(output.length < 2100);
  assert.equal(await readReport(dir, "report.txt"), "CPU 正常\n");
});

test("取消命令终止进程组；shell 正常退出也收尾后台命令", async (t) => {
  const dir = fixture(t);
  const controller = new AbortController();
  const running = readReport(dir, "report.txt; touch entered; sleep 0.5; touch late", controller.signal);
  const cancelled = assert.rejects(running, { name: "AbortError" });
  await until(() => existsSync(path.join(dir, "entered")));
  controller.abort();
  await cancelled;
  await readReport(dir, "report.txt; (sleep 0.5; touch background) &");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(existsSync(path.join(dir, "late")), false);
  assert.equal(existsSync(path.join(dir, "background")), false);
  assert.equal(readFileSync(path.join(dir, "report.txt"), "utf8"), "CPU 正常\n");
  await assert.rejects(readReport(dir, "report.txt", controller.signal), { name: "AbortError" });
});
