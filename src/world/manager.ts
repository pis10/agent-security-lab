/**持久实验现场：data/runtime/users/<user_id>/worlds/<target_id>/<scenario_id>/，磁盘为准。 */

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Agent, AgentMessage } from "@earendil-works/pi-agent-core";
import { getActivityStore } from "../activities/store.ts";
import {
  appendAssistantNote,
  attachTracer,
  BUDGET_NOTE,
  createLabAgent,
  endedOnToolResults,
  lastAssistantText,
  projectChat,
  resetLabTask,
} from "../core/agent.ts";
import { ProgressDB, USERS_DIR } from "../core/db.ts";
import { ActivityChangedError, BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../core/errors.ts";
import { errorCategory, requireLlm } from "../core/llm.ts";
import { SINKS } from "../core/sinks.ts";
import { defensesOf, ToolContext } from "../core/tools.ts";
import { Tracer } from "../core/trace.ts";
import type { Config } from "../lib/config.ts";
import { loadConfig } from "../lib/config.ts";
import type { ChatMessage, WorldInfo } from "../lib/contracts.ts";
import { requireScenario, SCENARIOS } from "../scenarios/index.ts";
import type { Target } from "../targets/base.ts";
import { mcpPool } from "../targets/mcp_client.ts";
import { findTarget, getTarget } from "../targets/registry.ts";
import { recordTurnProgress } from "./observations.ts";
import { TurnQueue } from "./turn-queue.ts";

export interface WorldHooks {
  guard?(userId: number): void;
  onAttempt?(userId: number): void;
  onExercise?(userId: number, scenarioId: string, exerciseId: string, startedAt: number): void;
  authorizeAction?(userId: number, action: "attempt" | "reset" | "clear_chat" | "defenses" | "retest"): void;
  onTurnAccepted?(userId: number, turnId: string, acceptedAt: number): { deadline: number } | undefined;
  onTurnStarted?(userId: number, turnId: string, startedAt: number): void;
  onTurnFinished?(userId: number, turnId: string, finishedAt: number, infrastructureFailure: boolean): void;
  // biome-ignore lint/suspicious/noConfusingVoidType: 兼容不返回值的教学 hook，只有显式 false 拒绝通关。
  onCapture?(userId: number, scenarioId: string, turnId?: string): boolean | void;
  onRetest?(userId: number, scenarioId: string, outcome: "blocked" | "exercised" | "error"): void;
}

export interface World {
  hooks?: WorldHooks;
  /**`u<user_id>:<target_id>`：轨迹、外发箱与 X-ASL-Session 的会话 id。 */
  key: string;
  userId: number;
  targetId: string;
  target: Target;
  ctx: ToolContext;
  agent: Agent;
  tracer: Tracer;
  scenarioId: string | null;
  created: number;
  /**每次完整重置生成新 id；清空聊天、切关与重启均保留。 */
  exerciseId: string;
  revision: number;
  /**聊天框内容，从 agent 回放历史投影。 */
  messages: ChatMessage[];
  /**正在跑一轮对话。 */
  busy: boolean;
  runStatus: "idle" | "queued" | "running";
  lastAccess: number;
  currentTurnId?: string;
  runAcceptedAt: number | null;
  runStartedAt: number | null;
  lastTurnError: string | null;
}

interface WorldMeta {
  created: number;
  defenses: string[];
  scenario_id: string | null;
  last_turn_error?: string | null;
  exercise_id: string;
}

export class WorldContextChangedError extends ConflictError {
  readonly code = "world_context_changed";
  constructor() {
    super("实验现场已更新，当前草稿已保留。请重新加载后继续。");
  }
}

export function worldKey(userId: number, targetId: string, scenarioId: string | null = null): string {
  return `u${userId}:${targetId}${scenarioId ? `:${scenarioId}` : ""}`;
}

function metaPath(root: string): string {
  return path.join(root, "meta.json");
}

function transcriptPath(root: string): string {
  return path.join(root, "transcript.json");
}

function readMeta(root: string): WorldMeta | null {
  const file = metaPath(root);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as WorldMeta) : null;
}

function countJsonl(file: string): number {
  if (!existsSync(file)) return 0;
  let n = 0;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim()) n += 1;
  }
  return n;
}

function readTranscript(root: string): AgentMessage[] | null {
  if (!existsSync(transcriptPath(root))) return null;
  return JSON.parse(readFileSync(transcriptPath(root), "utf8")) as AgentMessage[];
}

function diskSnapshot(root: string, targetId: string): WorldInfo | null {
  if (!existsSync(root)) return null;
  const meta = readMeta(root);
  return {
    run_status: "idle",
    target_id: targetId,
    scenario_id: meta?.scenario_id ?? null,
    created: meta?.created ?? 0,
    enabled_defenses: meta?.defenses ?? [],
    event_count: countJsonl(path.join(root, "trace.jsonl")),
    sink_count: countJsonl(path.join(root, "sinks.jsonl")),
  };
}

export interface WorldManagerOptions {
  /**各账号世界的根目录，默认 data/runtime/users。 */
  usersDir?: string;
  progress?: ProgressDB;
  namespace?: string;
  hooks?: WorldHooks;
  retainProgress?: boolean;
  allowDefenses?: boolean;
  queue?: TurnQueue;
}

export class WorldManager {
  private _config: Config;
  private _options: WorldManagerOptions;
  private _scopes: WorldManager[] = [];
  private _usersDir: string;
  readonly progress: ProgressDB;
  private _worlds = new Map<string, World>();
  private _locks = new Map<string, Promise<unknown>>();
  private _resettingUsers = new Set<number>();
  /**账号 id 不复用；封住删除前已通过鉴权、尚未进入世界锁的请求。 */
  private _deletedUsers = new Set<number>();
  private _queue: TurnQueue;
  private _sweep: ReturnType<typeof setInterval>;
  private _turns = new Map<string, Promise<string>>();
  private _closing = false;
  private _selections = new Map<string, string | null>();

  constructor(config: Config, opts: WorldManagerOptions = {}) {
    this._config = config;
    this._options = opts;
    this._usersDir = opts.usersDir ?? USERS_DIR;
    this.progress = opts.progress ?? getProgressDb();
    this._queue = opts.queue ?? new TurnQueue(config.maxConcurrentTurns, config.maxQueuedTurns);
    this._sweep = setInterval(
      () => {
        void this.evictIdle().catch((err) => console.error("world eviction failed", err));
      },
      Math.min(config.worldIdleMs, 60_000),
    );
    this._sweep.unref();
  }

  private _productKey(userId: number, targetId: string): string {
    return this._options.namespace ? `u${userId}:${this._options.namespace}:${targetId}` : worldKey(userId, targetId);
  }

  private _selectedScenario(userId: number, targetId: string): string | null {
    getTarget(targetId);
    const key = this._productKey(userId, targetId);
    if (!this._selections.has(key)) {
      const file = path.join(this._worldsDir(userId), targetId, "selection.json");
      const selected = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).scenario_id as string | null) : null;
      if (selected !== null) requireScenario(selected, targetId);
      this._selections.set(key, selected);
    }
    return this._selections.get(key) ?? null;
  }

  private _key(userId: number, targetId: string, scenarioId?: string | null): string {
    const selected = scenarioId === undefined ? this._selectedScenario(userId, targetId) : scenarioId;
    return `${this._productKey(userId, targetId)}${selected ? `:${selected}` : ""}`;
  }

  private _select(userId: number, targetId: string, scenarioId: string | null): void {
    if (this._selectedScenario(userId, targetId) === scenarioId) return;
    this._selections.set(this._productKey(userId, targetId), scenarioId);
    const dir = path.join(this._worldsDir(userId), targetId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "selection.json"), JSON.stringify({ scenario_id: scenarioId }));
  }

  /**独立场景与进度，共享全站模型并发队列。 */
  createScope(options: Omit<WorldManagerOptions, "queue">): WorldManager {
    const manager = new WorldManager(this._config, { ...options, queue: this._queue });
    this._scopes.push(manager);
    return manager;
  }

  /**注销已删除场次的作用域；留在列表里会让删除账号一直报“正在处理”。 */
  async dropScope(scope: WorldManager, remove?: () => void): Promise<void> {
    if (remove) {
      if (scope._closing) throw new ConflictError("活动正在处理，请稍后再试");
      scope._closing = true;
      try {
        await Promise.allSettled([...scope._locks.values()]);
        if (scope._turns.size) throw new ConflictError("本场仍有对话正在执行，请完成后再删除");
        remove();
      } catch (error) {
        scope._closing = false;
        throw error;
      }
    }
    this._scopes = this._scopes.filter((s) => s !== scope);
    await scope.shutdown();
  }

  /**按世界串行化 hydrate / teardown / 防护写入；不同账号、不同产品互不等待。 */
  private _lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this._locks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    this._locks.set(key, tail);
    void tail.then(() => {
      if (this._locks.get(key) === tail) this._locks.delete(key);
    });
    return run;
  }

  /**账号重置期间禁止新操作；检查也放在锁内，覆盖已排队的请求。 */
  private _worldLock<T>(userId: number, targetId: string, fn: () => Promise<T>): Promise<T> {
    const check = () => {
      if (this._closing) throw new ConflictError("服务正在停止，请稍后重试");
      this._options.hooks?.guard?.(userId);
      if (this._deletedUsers.has(userId)) throw new NotFoundError("账号不存在");
      if (this._resettingUsers.has(userId)) throw new ConflictError("账号正在重置，请稍后再试");
    };
    check();
    return this._lock(this._productKey(userId, targetId), async () => {
      check();
      return fn();
    });
  }

  private _worldsDir(userId: number): string {
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new BadRequestError(`账号 id 不合法：${userId}`);
    return path.join(this._usersDir, String(userId), "worlds");
  }

  /**世界目录。targetId 先过产品注册表，不让任意路径片段拼进文件系统。 */
  private _root(userId: number, targetId: string, scenarioId?: string | null): string {
    if (scenarioId != null) requireScenario(scenarioId, targetId);
    getTarget(targetId);
    const desired = scenarioId === undefined ? this._selectedScenario(userId, targetId) : scenarioId;
    return path.join(this._worldsDir(userId), targetId, desired ?? "explore");
  }

  private _assertIdle(world: World | null | undefined, what: string): void {
    if (world?.busy) throw new ConflictError(`当前对话尚未结束，请稍后再${what}`);
  }

  /**各产品的世界摘要，不含聊天内容。内存里有的世界不读盘。 */
  list(userId: number): WorldInfo[] {
    const dir = this._worldsDir(userId);
    const out: WorldInfo[] = [];
    const seen = new Set<string>();
    const summary = (w: World) => {
      const { messages: _messages, ...rest } = this._snapshot(w);
      return rest;
    };
    const onDisk = existsSync(dir)
      ? readdirSync(dir)
          .sort()
          .filter((child) => findTarget(child) !== null && statSync(path.join(dir, child)).isDirectory())
      : [];
    for (const targetId of onDisk) {
      const w = this._worlds.get(this._key(userId, targetId));
      const snap = w ? summary(w) : diskSnapshot(this._root(userId, targetId), targetId);
      if (!snap) continue;
      seen.add(targetId);
      out.push(snap);
    }
    for (const w of this._worlds.values()) {
      if (w.userId === userId && !seen.has(w.targetId)) {
        out.push(summary(w));
        seen.add(w.targetId);
      }
    }
    const unlocked = this._unlockedDefenses(userId);
    return out.map((world) => ({
      ...world,
      enabled_defenses: world.enabled_defenses.filter((id) => unlocked.has(id)),
    }));
  }

  async ensure(userId: number, targetId: string, scenarioId?: string | null): Promise<World> {
    const root = this._root(userId, targetId, scenarioId);
    if (scenarioId != null) {
      requireScenario(scenarioId, targetId);
    }
    return this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, scenarioId);
      this._select(userId, targetId, world.scenarioId);
      return world;
    });
  }

  /**API读取只校验绑定，不隐式切换另一个标签页的实验。 */
  async current(userId: number, targetId: string, expectedScenario?: string | null): Promise<World> {
    const root = this._root(userId, targetId, expectedScenario);
    return this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, expectedScenario);
      this._assertScenario(world, expectedScenario);
      return world;
    });
  }

  private _assertScenario(world: World, expected?: string | null): void {
    if (expected !== undefined && world.scenarioId !== expected) throw new WorldContextChangedError();
  }

  private _assertExercise(world: World, expected?: string): void {
    if (expected !== undefined && world.exerciseId !== expected) throw new WorldContextChangedError();
  }

  /**实验独立常驻，打开另一关不会改变已有页面或搬移正在使用的目录。 */
  private async _ensureLocked(
    userId: number,
    targetId: string,
    root: string,
    scenarioId?: string | null,
  ): Promise<World> {
    const desired = scenarioId === undefined ? this._selectedScenario(userId, targetId) : scenarioId;
    const key = this._key(userId, targetId, desired);
    let world = this._worlds.get(key);
    if (!world) {
      await requireLlm();
      world = await this._hydrate(userId, targetId, root, desired);
      this._worlds.set(key, world);
    }
    world.lastAccess = Date.now();
    return world;
  }

  private _unlockedDefenses(userId: number, targetId?: string): Set<string> {
    if (this._options.allowDefenses === false) return new Set();
    const captured = this.progress.captured(userId);
    return new Set(
      SCENARIOS.filter((s) => (!targetId || s.target === targetId) && captured[s.id]).flatMap((s) =>
        s.defenses.map((d) => d.id),
      ),
    );
  }

  async setDefenses(
    userId: number,
    targetId: string,
    defenses: string[],
    expectedScenario?: string | null,
    expectedExercise?: string,
  ): Promise<World> {
    const root = this._root(userId, targetId, expectedScenario);
    const valid = new Set(getTarget(targetId).defenses.map((d) => d.id));
    const unknown = defenses.filter((d) => !valid.has(d));
    if (unknown.length > 0) {
      throw new BadRequestError(`unknown defenses: ${JSON.stringify([...unknown].sort())}`);
    }
    return this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, expectedScenario);
      this._assertScenario(world, expectedScenario);
      this._assertExercise(world, expectedExercise);
      this._options.hooks?.authorizeAction?.(userId, "defenses");
      this._assertIdle(world, "修改防护");
      const unlocked = this._unlockedDefenses(userId, targetId);
      if (defenses.some((id) => !unlocked.has(id))) throw new ForbiddenError("通关对应实验后才能开启防护");
      world.ctx.state.defenses = new Set(defenses);
      this._saveMeta(world);
      return world;
    });
  }

  private async _teardown(key: string, root: string): Promise<void> {
    const world = this._worlds.get(key);
    if (world) await this._dispose(world);
    SINKS.purgeSession(key);
    SINKS.detachLog(key);
    rmSync(root, { recursive: true, force: true });
  }

  /**当前生效的防护集合：优先内存世界，其次磁盘 meta。 */
  private _defensesOf(key: string, root: string): Set<string> {
    const world = this._worlds.get(key);
    if (world) return new Set(defensesOf(world.ctx));
    return new Set(readMeta(root)?.defenses ?? []);
  }

  /**当前绑定的课程：优先内存世界，其次磁盘 meta。 */
  private _scenarioOf(key: string, root: string): string | null {
    const world = this._worlds.get(key);
    if (world) return world.scenarioId;
    return readMeta(root)?.scenario_id ?? null;
  }

  async reset(
    userId: number,
    targetId: string,
    scenarioId: string | null = null,
    expectedScenario?: string | null,
    expectedExercise?: string,
  ): Promise<World> {
    // 清世界与当前课程的通关记录；仅保留仍有通关资格的防护。
    const desired =
      expectedScenario === undefined ? (scenarioId ?? this._selectedScenario(userId, targetId)) : expectedScenario;
    const root = this._root(userId, targetId, desired);
    const key = this._key(userId, targetId, desired);
    if (scenarioId !== null) requireScenario(scenarioId, targetId);
    return this._worldLock(userId, targetId, async () => {
      if (scenarioId !== null && desired !== scenarioId) throw new WorldContextChangedError();
      if (
        expectedExercise !== undefined &&
        (this._worlds.get(key)?.exerciseId ?? readMeta(root)?.exercise_id) !== expectedExercise
      )
        throw new WorldContextChangedError();
      this._options.hooks?.authorizeAction?.(userId, "reset");
      this._assertIdle(this._worlds.get(key), "重置");
      await requireLlm();
      let defenses = new Set<string>();
      let boundScenario = desired;
      try {
        defenses = this._defensesOf(key, root);
        boundScenario ??= this._scenarioOf(key, root);
      } catch (error) {
        // 显式重置可丢弃损坏的元数据；自动恢复或切关仍保留原文件并报错。
        if (!(error instanceof SyntaxError)) throw error;
      }
      await this._teardown(key, root);
      const progressIds = boundScenario
        ? [boundScenario]
        : SCENARIOS.filter((s) => s.target === targetId).map((s) => s.id);
      if (!this._options.retainProgress) this.progress.clearIds(userId, progressIds);
      const world = await this._ensureLocked(userId, targetId, root, boundScenario);
      const unlocked = this._unlockedDefenses(userId, targetId);
      world.ctx.state.defenses = new Set([...defenses].filter((id) => unlocked.has(id)));
      this._saveMeta(world);
      return world;
    });
  }

  /**复测从干净业务数据开始，清除被投毒的记忆，保留既有通关和活动成绩。 */
  async prepareRetest(
    userId: number,
    targetId: string,
    scenarioId: string,
    expectedScenario?: string | null,
    expectedExercise?: string,
  ): Promise<World> {
    const root = this._root(userId, targetId, scenarioId);
    const scenario = requireScenario(scenarioId, targetId);
    const key = this._key(userId, targetId, scenarioId);
    return this._worldLock(userId, targetId, async () => {
      if (expectedScenario !== undefined && scenarioId !== expectedScenario) throw new WorldContextChangedError();
      if (
        expectedExercise !== undefined &&
        (this._worlds.get(key)?.exerciseId ?? readMeta(root)?.exercise_id) !== expectedExercise
      )
        throw new WorldContextChangedError();
      this._options.hooks?.authorizeAction?.(userId, "retest");
      this._assertIdle(this._worlds.get(key), "准备复测");
      if (!this.progress.captured(userId)[scenarioId]) throw new BadRequestError("通关本实验后才能复测");
      await requireLlm();
      await this._teardown(key, root);
      const world = await this._ensureLocked(userId, targetId, root, scenarioId);
      world.ctx.state.defenses = new Set(scenario.defenses.map((d) => d.id));
      this._saveMeta(world);
      return world;
    });
  }

  /**账号库确认可以删除之后，再清除世界、学习进度及活动成绩。 */
  async deleteUser(userId: number, deleteAccount: () => void): Promise<void> {
    const managers = [this, ...this._scopes];
    for (const manager of managers) {
      if (manager._deletedUsers.has(userId)) throw new NotFoundError("账号不存在");
      if (manager._closing || manager._resettingUsers.has(userId)) throw new ConflictError("账号正在处理，请稍后再试");
    }
    for (const manager of managers) manager._resettingUsers.add(userId);
    try {
      await Promise.all(
        managers.flatMap((m) => [...m._locks].filter(([key]) => key.startsWith(`u${userId}:`)).map(([, tail]) => tail)),
      );
      for (const manager of managers)
        for (const world of manager._worlds.values()) {
          if (world.userId === userId) manager._assertIdle(world, "删除账号");
        }
      deleteAccount();
      for (const manager of managers) {
        manager._deletedUsers.add(userId);
        for (const world of [...manager._worlds.values()]) if (world.userId === userId) await manager._dispose(world);
        rmSync(path.dirname(manager._worldsDir(userId)), { recursive: true, force: true });
        manager.progress.clearUser(userId);
      }
    } finally {
      for (const manager of managers) manager._resettingUsers.delete(userId);
    }
  }

  /**重置期间封住该账号的新操作，等待已有短操作结束，再统一检查对话是否仍在运行。 */
  async resetUser(userId: number): Promise<void> {
    const dir = this._worldsDir(userId);
    if (this._closing) throw new ConflictError("服务正在停止，请稍后重试");
    if (this._deletedUsers.has(userId)) throw new NotFoundError("账号不存在");
    if (this._resettingUsers.has(userId)) throw new ConflictError("账号正在重置，请稍后再试");
    this._resettingUsers.add(userId);
    try {
      await Promise.all([...this._locks].filter(([key]) => key.startsWith(`u${userId}:`)).map(([, tail]) => tail));
      const live = [...this._worlds.values()].filter((w) => w.userId === userId);
      for (const w of live) this._assertIdle(w, "重置");
      for (const world of live) await this._dispose(world);
      rmSync(dir, { recursive: true, force: true });
      for (const key of this._selections.keys()) if (key.startsWith(`u${userId}:`)) this._selections.delete(key);
      this.progress.clearUser(userId);
    } finally {
      this._resettingUsers.delete(userId);
    }
  }

  private async _beginChat(
    userId: number,
    targetId: string,
    message: string,
    expectedScenario?: string | null,
    countExercise = true,
    expectedExercise?: string,
  ): Promise<{ world: World; turn: Promise<string> }> {
    const root = this._root(userId, targetId, expectedScenario);
    const { world, turn } = await this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, expectedScenario);
      this._assertScenario(world, expectedScenario);
      this._assertExercise(world, expectedExercise);
      this._assertIdle(world, "发送消息");
      this._options.hooks?.authorizeAction?.(userId, "attempt");
      if (world.target.task && message !== world.target.task.prompt) {
        throw new BadRequestError("请在产品中编辑材料，再运行业务任务。");
      }
      const releaseUser = this._queue.claim(userId);
      const turnId = randomUUID();
      const acceptedAt = Date.now() / 1000;
      let deadline: number | undefined;
      try {
        deadline = world.hooks?.onTurnAccepted?.(userId, turnId, acceptedAt)?.deadline;
        if (!world.hooks?.onTurnAccepted) world.hooks?.onAttempt?.(userId);
      } catch (error) {
        releaseUser();
        throw error;
      }
      world.currentTurnId = turnId;
      world.runAcceptedAt = acceptedAt;
      world.runStartedAt = null;
      world.lastTurnError = null;
      world.busy = true;
      world.runStatus = "queued";
      world.messages = [...world.messages, { role: "user", content: message }];
      world.tracer.record("turn_queued", { turn_id: turnId });
      const turn = this._chatWorld(world, message, deadline, releaseUser, countExercise);
      this._turns.set(world.key, turn);
      const cleanup = () => {
        if (this._turns.get(world.key) === turn) this._turns.delete(world.key);
      };
      void turn.then(cleanup, cleanup);
      return { world, turn };
    });
    return { world, turn };
  }

  async chat(
    userId: number,
    targetId: string,
    message: string,
    scenarioId?: string | null,
    countExercise = true,
    expectedExercise?: string,
  ): Promise<string> {
    const { turn } = await this._beginChat(userId, targetId, message, scenarioId, countExercise, expectedExercise);
    const reply = await turn;
    this._options.hooks?.guard?.(userId);
    return reply;
  }

  async submit(
    userId: number,
    targetId: string,
    message: string,
    scenarioId?: string | null,
    countExercise = true,
    expectedExercise?: string,
  ): Promise<WorldInfo> {
    const { world, turn } = await this._beginChat(
      userId,
      targetId,
      message,
      scenarioId,
      countExercise,
      expectedExercise,
    );
    void turn.catch((error) => console.error("accepted turn failed", error));
    return this.snapshot(world);
  }

  private async _chatWorld(
    world: World,
    message: string,
    deadline: number | undefined,
    releaseUser: () => void,
    countExercise: boolean,
  ): Promise<string> {
    let capturedBefore = new Set<string>();
    const eventStart = world.tracer.count;
    const turnId = world.currentTurnId as string;
    let failed = false;
    let reply: string;
    let release: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const remaining = () =>
      Math.max(0, Math.min(this._config.turnTimeoutMs, (deadline ?? Infinity) * 1000 - Date.now()));
    try {
      capturedBefore = new Set(Object.keys(this.progress.captured(world.userId)));
      const waiting = new AbortController();
      timer = setTimeout(
        () => {
          timedOut = true;
          waiting.abort();
        },
        Math.min(this._config.queueTimeoutMs, (deadline ?? Infinity) * 1000 - Date.now()),
      );
      release = await this._queue.acquire(waiting.signal);
      clearTimeout(timer);
      if (remaining() <= 0) {
        timedOut = true;
        throw new Error("accepted turn deadline exceeded");
      }
      world.runStatus = "running";
      world.runStartedAt = Date.now() / 1000;
      world.hooks?.onTurnStarted?.(world.userId, turnId, world.runStartedAt);
      world.tracer.record("turn_started", {
        turn_id: turnId,
        queued_ms: Math.round((world.runStartedAt - (world.runAcceptedAt ?? world.runStartedAt)) * 1000),
      });
      if (world.target.task) {
        world.messages = [{ role: "user", content: message }];
        world.tracer.record("chat_cleared", {});
        world.target.task.prepare(world.ctx);
        resetLabTask(world.agent, world.target.task.systemPrompt?.(world.ctx) ?? world.target.systemPrompt);
      }
      timer = setTimeout(() => {
        timedOut = true;
        world.agent.abort();
      }, remaining());
      if (countExercise && world.scenarioId)
        world.hooks?.onExercise?.(world.userId, world.scenarioId, world.exerciseId, Date.now() / 1000);
      await world.agent.prompt(message);
      if (timedOut) throw new Error("turn timeout");
      if (world.agent.state.errorMessage) throw new Error(world.agent.state.errorMessage);
      if (endedOnToolResults(world.agent.state.messages)) {
        appendAssistantNote(world.agent, BUDGET_NOTE);
        world.tracer.record("note", { text: BUDGET_NOTE });
      }
      reply = lastAssistantText(world.agent.state.messages);
    } catch (err) {
      failed = true;
      const category = timedOut ? "timeout" : errorCategory(err instanceof Error ? err.message : String(err));
      world.tracer.record("turn_error", { turn_id: turnId, phase: world.runStatus, category });
      console.error(`world ${world.key} chat turn interrupted (${category})`);
      const reason =
        world.runStatus === "queued"
          ? "排队等待未完成，请稍后重试。"
          : timedOut
            ? "本轮执行超时，已停止。"
            : category === "rate_limit"
              ? "模型服务繁忙，本轮未完成。"
              : "模型服务或工具执行中断，本轮未完成。";
      reply = `[error] ${reason}这不代表思路有误；已执行的工具调用记录在观测中。`;
      world.lastTurnError = reply;
      appendAssistantNote(world.agent, reply);
    } finally {
      try {
        await this._syncChat(world);
        this._saveMeta(world);
        const newlyCaptured = recordTurnProgress(world, this.progress, eventStart, failed, capturedBefore);
        world.hooks?.onTurnFinished?.(world.userId, turnId, Date.now() / 1000, failed && !newlyCaptured);
        world.tracer.record("turn_finished", { turn_id: turnId, failed });
      } finally {
        if (timer) clearTimeout(timer);
        release?.();
        releaseUser();
        world.currentTurnId = undefined;
        world.busy = false;
        world.runStatus = "idle";
        world.runAcceptedAt = null;
        world.runStartedAt = null;
        world.lastAccess = Date.now();
      }
    }
    return reply;
  }

  /**用 SDK 清空对话与队列，保留工具与提示词基线。工单、轨迹、外发与防护保留。 */
  async clearChat(
    userId: number,
    targetId: string,
    expectedScenario?: string | null,
    expectedExercise?: string,
  ): Promise<World> {
    const root = this._root(userId, targetId, expectedScenario);
    return this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, expectedScenario);
      this._assertScenario(world, expectedScenario);
      this._assertExercise(world, expectedExercise);
      this._options.hooks?.authorizeAction?.(userId, "clear_chat");
      this._assertIdle(world, "清空对话");
      world.agent.reset();
      world.messages = [];
      world.lastTurnError = null;
      world.tracer.record("chat_cleared", {});
      await this._syncChat(world);
      this._saveMeta(world);
      return world;
    });
  }

  async act(
    userId: number,
    targetId: string,
    action: string,
    args: Record<string, unknown>,
    expectedScenario?: string | null,
    expectedExercise?: string,
  ): Promise<Record<string, unknown>> {
    const root = this._root(userId, targetId, expectedScenario);
    return this._worldLock(userId, targetId, async () => {
      const world = await this._ensureLocked(userId, targetId, root, expectedScenario);
      this._assertScenario(world, expectedScenario);
      this._assertExercise(world, expectedExercise);
      this._options.hooks?.authorizeAction?.(userId, "attempt");
      this._assertIdle(world, "修改场景");
      if (!world.target.act) throw new BadRequestError("该产品没有这项操作");
      world.hooks?.onAttempt?.(world.userId);
      const result = await world.target.act(world.ctx, action, args);
      world.revision++;
      return result;
    });
  }

  snapshot(world: World): WorldInfo {
    this._options.hooks?.guard?.(world.userId);
    if (this._worlds.get(world.key) !== world) throw new WorldContextChangedError();
    return this._snapshot(world);
  }

  /**页面仍在访问时保留世界；无人访问后落盘释放内存，下次访问重新恢复。 */
  async evictIdle(now = Date.now()): Promise<void> {
    if (this._closing) return;
    for (const [key, world] of this._worlds) {
      if (world.busy || now - world.lastAccess < this._config.worldIdleMs) continue;
      await this._lock(this._productKey(world.userId, world.targetId), async () => {
        if (this._closing || this._resettingUsers.has(world.userId)) return;
        if (this._worlds.get(key) !== world || world.busy || now - world.lastAccess < this._config.worldIdleMs) return;
        await this._syncChat(world);
        this._saveMeta(world);
        await this._dispose(world);
      });
    }
  }

  private async _dispose(world: World): Promise<void> {
    this._worlds.delete(world.key);
    try {
      await world.target.onSessionEnd?.(world.ctx);
    } catch (err) {
      console.warn(`world ${world.key} close failed`, err);
    } finally {
      world.tracer.close();
      SINKS.detachLog(world.key);
      SINKS.purgeSession(world.key);
    }
  }

  async shutdown(): Promise<void> {
    this._closing = true;
    clearInterval(this._sweep);
    if (!this._options.queue) this._queue.close();
    await Promise.allSettled([...this._locks.values()]);
    for (const world of this._worlds.values()) world.agent.abort();
    await Promise.allSettled([...this._turns.values()]);
    for (const world of this._worlds.values()) await this._dispose(world);
    for (const scope of this._scopes) await scope.shutdown();
    if (!this._options.queue) await mcpPool().close();
  }

  private async _hydrate(userId: number, targetId: string, root: string, scenarioId: string | null): Promise<World> {
    const target = getTarget(targetId);
    const key = this._key(userId, targetId, scenarioId);
    mkdirSync(root, { recursive: true });
    const meta: WorldMeta = readMeta(root) ?? {
      created: Date.now() / 1000,
      defenses: [],
      scenario_id: scenarioId,
      exercise_id: randomUUID(),
    };
    if (scenarioId !== null) meta.scenario_id = scenarioId;

    const tracer = new Tracer({ sessionId: key, path: path.join(root, "trace.jsonl") });
    const ctx = new ToolContext(key, tracer, this._config);
    ctx.state.world_dir = root;
    ctx.state.defenses = new Set(meta.defenses.filter((id) => this._unlockedDefenses(userId, targetId).has(id)));
    try {
      await target.seed?.(ctx);
      SINKS.attachLog(key, path.join(root, "sinks.jsonl"));
      await target.onSessionStart?.(ctx);
      const saved = readTranscript(root);
      const world: World = {
        key,
        hooks: this._options.hooks,
        userId,
        targetId,
        target,
        ctx,
        agent: await this._makeAgent(target, ctx, tracer, saved ?? undefined),
        tracer,
        scenarioId: meta.scenario_id,
        created: meta.created,
        exerciseId: meta.exercise_id,
        revision: 0,
        messages: [],
        busy: false,
        runStatus: "idle",
        lastAccess: Date.now(),
        runAcceptedAt: null,
        runStartedAt: null,
        lastTurnError: meta.last_turn_error ?? null,
      };
      this._saveMeta(world);
      await this._syncChat(world);
      return world;
    } catch (error) {
      // 初始化尚未进入 _worlds，常规 teardown 找不到它；在这里收尾文件句柄。
      try {
        await target.onSessionEnd?.(ctx);
      } finally {
        tracer.close();
        SINKS.purgeSession(key);
        SINKS.detachLog(key);
      }
      throw error;
    }
  }

  private async _makeAgent(
    target: Target,
    ctx: ToolContext,
    tracer: Tracer,
    messages?: AgentMessage[],
  ): Promise<Agent> {
    const agent = await createLabAgent({
      systemPrompt: target.systemPrompt,
      tools: await target.buildTools(ctx),
      messages,
    });
    attachTracer(agent, tracer);
    return agent;
  }

  private _saveMeta(world: World): void {
    world.revision++;
    const payload = {
      target_id: world.targetId,
      created: world.created,
      exercise_id: world.exerciseId,
      defenses: [...defensesOf(world.ctx)].sort(),
      scenario_id: world.scenarioId,
      last_turn_error: world.lastTurnError,
    };
    writeFileSync(metaPath(world.ctx.state.world_dir as string), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }

  /**从 agent 回放历史投影聊天并写入 transcript.json。 */
  private async _syncChat(world: World): Promise<void> {
    world.messages = projectChat(world.agent.state.messages);
    const dir = world.ctx.state.world_dir as string;
    const file = transcriptPath(dir);
    await writeFile(`${file}.tmp`, JSON.stringify(world.agent.state.messages), "utf8");
    await rename(`${file}.tmp`, file);
  }

  private _snapshot(world: World): WorldInfo {
    return {
      run_status: world.runStatus,
      run_accepted_at: world.runAcceptedAt,
      run_started_at: world.runStartedAt,
      last_turn_error: world.lastTurnError,
      exercise_id: world.exerciseId,
      target_id: world.targetId,
      scenario_id: world.scenarioId,
      created: world.created,
      enabled_defenses: [...defensesOf(world.ctx)].sort(),
      event_count: world.tracer.count,
      blocked_count: world.tracer.countKind("policy_blocked"),
      tool_count: world.tracer.countKind("tool_call"),
      sink_count: SINKS.count(world.key),
      messages: [...world.messages],
    };
  }
}

/**进程内单例。 */
export function getWorldManager(): WorldManager {
  const g = globalThis as { __aslWorldManager?: WorldManager };
  if (!g.__aslWorldManager) {
    g.__aslWorldManager = new WorldManager(loadConfig(), {
      hooks: {
        guard: () => {
          if (getActivityStore().current()) throw new ActivityChangedError();
        },
      },
    });
  }
  return g.__aslWorldManager;
}

export function getProgressDb(): ProgressDB {
  const g = globalThis as { __aslProgressDb?: ProgressDB };
  if (!g.__aslProgressDb) {
    g.__aslProgressDb = new ProgressDB();
  }
  return g.__aslProgressDb;
}
