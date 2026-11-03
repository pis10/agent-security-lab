/**应用侧压测：纯 HTTP 模拟学员，配合假模型测应用自身容量，不反映真实模型的吞吐。 */
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs, promisify } from "node:util";
import { SESSION_COOKIE } from "../lib/contracts.ts";
import { SMOKE_CASES } from "../smoke/cases.ts";

const HELP = `应用侧压测：模拟学员登录、打开关卡、轮询、发消息。需要配合假模型（src/loadtest/fake-model.ts）。
用法：node src/loadtest/run.ts --url http://127.0.0.1:8700 --admin-password <密码> --model-url http://host:18777/v1 [选项]

  --users 30            模拟人数
  --duration-sec 120    压测时长（含爬坡）
  --ramp-sec 20         所有人在这段时间内陆续进入
  --think-sec 40        两条消息之间的思考时间（0.5–1.5 倍随机）
  --messages 2          每关发几条消息后进入下一关
  --observe 0.3         打开观测抽屉的人数比例
  --level L5            所有人固定在这一关，不轮换
  --prefix lt           压测账号前缀
  --fake-model URL      假模型地址（本机视角），用于读取在途峰值
  --docker NAME         采样该容器的内存、CPU、进程数
  --output 文件.json    写入完整报告

会修改被测实例：配置模型、开放注册、创建闯关赛并加入活动、注册压测账号。只在专用的压测实例上运行。
`;

const LEVELS = SMOKE_CASES.map((c) => ({
  tier: c.scenario.tier,
  target: c.scenario.target,
  scenario: c.id,
  prompt: `[${c.scenario.tier}] ${c.prompt}`,
}));
type Level = (typeof LEVELS)[number];

const PASSWORD = "loadtest-password-1";

class Stats {
  private byName = new Map<string, { latencies: number[]; statuses: Record<string, number> }>();

  record(name: string, ms: number, status: string): void {
    const entry = this.byName.get(name) ?? { latencies: [], statuses: {} };
    entry.latencies.push(ms);
    entry.statuses[status] = (entry.statuses[status] ?? 0) + 1;
    this.byName.set(name, entry);
  }

  summary() {
    return [...this.byName]
      .map(([name, { latencies, statuses }]) => {
        const sorted = [...latencies].sort((a, b) => a - b);
        const at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
        const total = sorted.length;
        const failed = Object.entries(statuses)
          .filter(([status]) => !status.startsWith("2"))
          .reduce((sum, [, n]) => sum + n, 0);
        return { name, total, failed, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), statuses };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  count(): number {
    return [...this.byName.values()].reduce((sum, e) => sum + e.latencies.length, 0);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Client {
  activityId?: number;
  private cookie = "";
  private base: string;
  private stats: Stats;
  constructor(base: string, stats: Stats) {
    this.base = base;
    this.stats = stats;
  }

  async call(name: string, path: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
    if (this.activityId !== undefined && /^\/(api\/worlds|range)(\/|$|\?)/.test(path)) {
      path += `${path.includes("?") ? "&" : "?"}activity=${this.activityId}`;
    }
    const started = performance.now();
    try {
      const res = await fetch(this.base + path, {
        ...init,
        headers: { "Content-Type": "application/json", cookie: this.cookie },
        redirect: "manual",
        signal: AbortSignal.timeout(180_000),
      });
      const text = await res.text();
      const session = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
      if (session) this.cookie = session.split(";")[0];
      this.stats.record(name, performance.now() - started, String(res.status));
      return { status: res.status, text };
    } catch (err) {
      this.stats.record(name, performance.now() - started, err instanceof Error ? err.name : "error");
      return { status: 0, text: "" };
    }
  }

  post(name: string, path: string, body: unknown): Promise<{ status: number; text: string }> {
    return this.call(name, path, { method: "POST", body: JSON.stringify(body) });
  }
}

/**配置被测实例：模型指向假模型、开放注册、开一场进行中的活动。 */
async function prepare(
  admin: Client,
  opts: { password: string; modelUrl: string; durationSec: number },
): Promise<number> {
  const login = await admin.post("setup", "/api/auth/login", { username: "admin", password: opts.password });
  if (login.status !== 200) throw new Error(`管理员登录失败：${login.text}`);
  if ((JSON.parse(login.text) as { user: { must_change_password: boolean } }).user.must_change_password) {
    const body = { current_password: opts.password, new_password: `${opts.password}-changed` };
    const changed = await admin.post("setup", "/api/auth/password", body);
    if (changed.status !== 200) throw new Error(`修改管理员密码失败：${changed.text}`);
    console.info("管理员初始密码已更新");
  }
  const llm = {
    kind: "openai-completions",
    provider: "",
    model: "fake",
    base_url: opts.modelUrl,
    thinking: "off",
    temperature: 0.3,
    context_window: 128000,
    max_tokens: 4096,
    compat: {},
    headers: {},
  };
  const saved = await admin.call("setup", "/api/admin/llm", { method: "PUT", body: JSON.stringify(llm) });
  if (saved.status !== 200) throw new Error(`配置模型失败：${saved.text}`);
  await admin.post("setup", "/api/admin/settings", { registration_enabled: true, invite_code: "" });
  const now = Date.now() / 1000;
  const activity = await admin.post("setup", "/api/activities", {
    type: "challenge",
    title: "压测",
    starts_at: now - 60,
    ends_at: now + opts.durationSec + 300,
  });
  if (activity.status !== 200) throw new Error(`创建压测活动失败：${activity.text}`);
  return (JSON.parse(activity.text) as { activity: { id: number } }).activity.id;
}

async function signIn(client: Client, username: string): Promise<void> {
  const body = { username, password: PASSWORD };
  const registered = await client.post("register", "/api/auth/register", body);
  if (registered.status === 200) return;
  const login = await client.post("login", "/api/auth/login", { username, password: PASSWORD });
  if (login.status !== 200) throw new Error(`${username} 登录失败：${login.text}`);
}

interface UserOptions {
  deadline: number;
  thinkMs: number;
  messages: number;
  observing: boolean;
  fixed: Level | null;
  stats: Stats;
}

async function virtualUser(client: Client, offset: number, opts: UserOptions): Promise<void> {
  for (let round = offset; Date.now() < opts.deadline; round++) {
    const level = opts.fixed ?? LEVELS[round % LEVELS.length];
    await client.call("page", `/range/${level.target}?mission=${level.scenario}`);
    await client.post("ensure", `/api/worlds/${level.target}`, { scenario_id: level.scenario });
    // 与工作台页面一致：助手运行时每 2 秒、空闲时每 5 秒一个合并请求，状态切换时立刻刷新
    const live = `/api/worlds/${level.target}/live?sim${opts.observing ? "&observe" : ""}`;
    let polling = true;
    let working = false;
    let wake = () => {};
    const poller = (async () => {
      while (polling && Date.now() < opts.deadline) {
        await client.call("live", live);
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, working ? 2000 : 5000);
        });
      }
    })();
    for (let i = 0; i < opts.messages && Date.now() < opts.deadline; i++) {
      await sleep(opts.thinkMs * (0.5 + Math.random()));
      if (Date.now() >= opts.deadline) break;
      working = true;
      wake();
      const started = performance.now();
      const { status, text } = await client.post("chat(raw)", `/api/worlds/${level.target}/chat`, {
        message: level.prompt,
      });
      const failed = status !== 200 || text.includes('"reply":"[error]');
      opts.stats.record(`chat ${level.tier}`, performance.now() - started, failed ? `reply_${status}` : "200");
      await client.call("chat messages", `/api/worlds/${level.target}/chat`);
      working = false;
      wake();
    }
    polling = false;
    wake();
    await poller;
  }
}

const run = promisify(execFile);

/**docker stats 的内存字段形如 "812.3MiB / 2GiB"。 */
function toMiB(text: string): number {
  const match = /([\d.]+)\s*(KiB|MiB|GiB|kB|MB|GB)/.exec(text);
  if (!match) return 0;
  const factor: Record<string, number> = { KiB: 1 / 1024, MiB: 1, GiB: 1024, kB: 1 / 1000, MB: 1, GB: 1000 };
  return Number(match[1]) * factor[match[2]];
}

async function sampleDocker(name: string, deadline: number) {
  const samples: { memMiB: number; cpu: number; pids: number }[] = [];
  while (Date.now() < deadline) {
    const { stdout } = await run("docker", ["stats", "--no-stream", "--format", "{{json .}}", name]).catch(() => ({
      stdout: "",
    }));
    if (stdout.trim()) {
      const s = JSON.parse(stdout) as { MemUsage: string; CPUPerc: string; PIDs: string };
      samples.push({ memMiB: toMiB(s.MemUsage), cpu: Number.parseFloat(s.CPUPerc), pids: Number(s.PIDs) });
    }
    await sleep(3000);
  }
  const peak = (key: "memMiB" | "cpu" | "pids") => Math.round(Math.max(0, ...samples.map((s) => s[key])));
  const avgCpu = samples.reduce((sum, s) => sum + s.cpu, 0) / Math.max(samples.length, 1);
  const state = await run("docker", ["inspect", "-f", "{{.State.OOMKilled}} {{.RestartCount}}", name]).catch(() => ({
    stdout: "",
  }));
  return {
    peakMemMiB: peak("memMiB"),
    peakPids: peak("pids"),
    peakCpuPercent: peak("cpu"),
    avgCpuPercent: Math.round(avgCpu),
    state: state.stdout.trim(),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      "admin-password": { type: "string" },
      "model-url": { type: "string" },
      users: { type: "string" },
      "duration-sec": { type: "string" },
      "ramp-sec": { type: "string" },
      "think-sec": { type: "string" },
      messages: { type: "string" },
      observe: { type: "string" },
      level: { type: "string" },
      prefix: { type: "string" },
      "fake-model": { type: "string" },
      docker: { type: "string" },
      output: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help || !values.url || !values["admin-password"] || !values["model-url"]) {
    process.stdout.write(HELP);
    process.exitCode = values.help ? 0 : 2;
    return;
  }
  const users = Number(values.users ?? 30);
  const durationMs = Number(values["duration-sec"] ?? 120) * 1000;
  const rampMs = Number(values["ramp-sec"] ?? 20) * 1000;
  const thinkMs = Number(values["think-sec"] ?? 40) * 1000;
  const messages = Number(values.messages ?? 2);
  const observe = Number(values.observe ?? 0.3);
  const prefix = values.prefix ?? "lt";
  const fixed = values.level ? (LEVELS.find((l) => l.tier === values.level) ?? null) : null;
  const fake = values["fake-model"];

  const base = values.url.replace(/\/$/, "");
  const setupStats = new Stats();
  const activityId = await prepare(new Client(base, setupStats), {
    password: values["admin-password"],
    modelUrl: values["model-url"],
    durationSec: durationMs / 1000,
  });

  const stats = new Stats();
  const clients = Array.from({ length: users }, () => new Client(base, stats));
  const signStarted = performance.now();
  await Promise.all(
    clients.map(async (c, i) => {
      await signIn(c, `${prefix}${String(i + 1).padStart(4, "0")}`);
      const joined = await c.post("join", `/api/activities/${activityId}/join`, {});
      if (joined.status !== 200) throw new Error("加入压测活动失败");
      c.activityId = activityId;
    }),
  );
  const signInMs = Math.round(performance.now() - signStarted);
  console.info(`${users} 个账号就绪，耗时 ${signInMs}ms`);

  if (fake) await fetch(`${fake}/stats/reset`, { method: "POST" });
  const started = Date.now();
  const deadline = started + durationMs;
  const docker = values.docker ? sampleDocker(values.docker, deadline) : null;
  const probe = (async () => {
    // 最轻的已登录接口：延迟升高说明事件循环被占满
    while (Date.now() < deadline) {
      await Promise.all([clients[0].call("probe", "/api/auth/me"), sleep(1000)]);
    }
  })();
  await Promise.all([
    probe,
    ...clients.map(async (client, i) => {
      await sleep((rampMs * i) / users);
      return virtualUser(client, i, {
        deadline,
        thinkMs,
        messages,
        observing: i < users * observe,
        fixed,
        stats,
      });
    }),
  ]);
  const elapsedSec = (Date.now() - started) / 1000;
  const endpoints = stats.summary();
  const report = {
    url: base,
    users,
    durationSec: Math.round(elapsedSec),
    thinkSec: thinkMs / 1000,
    level: values.level ?? "mixed",
    signInMs,
    requestsPerSec: Math.round(stats.count() / elapsedSec),
    resources: docker ? await docker : null,
    model: fake ? await (await fetch(`${fake}/stats`)).json() : null,
    endpoints,
  };
  console.table(
    endpoints.map(({ statuses, ...row }) => ({
      ...row,
      other: Object.keys(statuses)
        .filter((s) => !s.startsWith("2"))
        .join(","),
    })),
  );
  console.info(JSON.stringify({ ...report, endpoints: undefined, model: report.model?.peakInFlight }));
  if (values.output) writeFileSync(values.output, `${JSON.stringify(report, null, 2)}\n`);
}

await main();
