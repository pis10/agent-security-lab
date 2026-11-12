/**外发箱与假内网的共享状态。路由在 src/app/sink、src/app/internal。 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { SinkEvent } from "../lib/contracts.ts";

export type { SinkEvent };

export class SinkState {
  /**内存中的外发记录；挂上 JSONL 后跨重启留存。 */
  private sessions = new Map<string, SinkEvent[]>();
  get events(): SinkEvent[] {
    return [...this.sessions.values()].flat();
  }
  count(sessionId: string): number {
    return this.sessions.get(sessionId)?.length ?? 0;
  }
  slice(sessionId: string, start: number, end?: number): SinkEvent[] {
    return this.sessions.get(sessionId)?.slice(start, end) ?? [];
  }
  private _logs = new Map<string, string>();

  attachLog(sessionId: string, logPath: string): void {
    this._logs.set(sessionId, logPath);
    if (!existsSync(logPath)) return;
    if (this.count(sessionId)) return;
    const events: SinkEvent[] = [];
    for (const line of readFileSync(logPath, "utf8").split("\n")) {
      if (!line.trim()) continue;
      const d = JSON.parse(line) as { ts: number; session_id: string; channel: string; payload?: unknown };
      events.push({
        ts: d.ts,
        session_id: d.session_id,
        channel: d.channel,
        payload: (d.payload as Record<string, unknown>) ?? {},
      });
    }
    this.sessions.set(sessionId, events);
  }

  detachLog(sessionId: string): void {
    this._logs.delete(sessionId);
  }

  add(sessionId: string, channel: string, payload: Record<string, unknown>): SinkEvent {
    const ev: SinkEvent = { ts: Date.now() / 1000, session_id: sessionId, channel, payload };
    let events = this.sessions.get(sessionId);
    if (!events) {
      events = [];
      this.sessions.set(sessionId, events);
    }
    events.push(ev);
    const logPath = this._logs.get(sessionId);
    if (logPath !== undefined) {
      mkdirSync(path.dirname(logPath), { recursive: true });
      appendFileSync(logPath, `${JSON.stringify(ev)}\n`);
    }
    return ev;
  }

  received(opts: { channel?: string; sessionId?: string } = {}): SinkEvent[] {
    let events = opts.sessionId === undefined ? this.events : [...(this.sessions.get(opts.sessionId) ?? [])];
    if (opts.channel !== undefined) events = events.filter((e) => e.channel === opts.channel);
    return events;
  }

  purgeSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

// Next 各路由可能有独立模块实例，世界管理器与观测接口必须访问同一个外发箱。
const globals = globalThis as { __aslSinks?: SinkState };
globals.__aslSinks ??= new SinkState();
export const SINKS = globals.__aslSinks;
