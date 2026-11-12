import assert from "node:assert/strict";
import test from "node:test";
import { TurnQueue } from "./turn-queue.ts";

test("500人同时提交：60运行、440等待，FIFO交接并完整释放", async () => {
  const queue = new TurnQueue(60);
  let active = 0;
  let peak = 0;
  const started: number[] = [];
  const finish: (() => void)[] = [];
  const jobs = Array.from({ length: 500 }, async (_, id) => {
    const releaseUser = queue.claim(id + 1);
    const release = await queue.acquire();
    active++;
    peak = Math.max(peak, active);
    started.push(id);
    await new Promise<void>((resolve) => finish.push(resolve));
    active--;
    release();
    releaseUser();
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(active, 60);
  assert.equal(started.length, 60);
  while (started.length < 500 || active > 0) {
    for (const done of finish.splice(0)) done();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  await Promise.all(jobs);
  assert.equal(peak, 60);
  assert.deepEqual(
    started,
    Array.from({ length: 500 }, (_, i) => i),
  );
  const releaseUser = queue.claim(1);
  const release = await queue.acquire();
  release();
  releaseUser();
  queue.close();
});

test("排队取消会移除等待者，不占用后续槽位", async () => {
  const queue = new TurnQueue(1);
  const release = await queue.acquire();
  const abort = new AbortController();
  const waiting = assert.rejects(queue.acquire(abort.signal), /排队等待超时/);
  abort.abort();
  await waiting;
  release();
  const next = await queue.acquire();
  next();
  queue.close();
});
