import assert from "node:assert/strict";
import test from "node:test";
import { JobQueue } from "../sandbox/queue.ts";

test("沙箱FIFO限额、等待取消与关闭；释放函数重复调用不会超发容器", async () => {
  const queue = new JobQueue(1, 2);
  const first = await queue.acquire(new AbortController().signal);
  const cancelled = new AbortController();
  const pending = assert.rejects(queue.acquire(cancelled.signal), /cancelled/);
  let started = false;
  const next = queue.acquire(new AbortController().signal).then((release) => {
    started = true;
    return release;
  });
  await assert.rejects(queue.acquire(new AbortController().signal), /full/);
  cancelled.abort();
  await pending;
  assert.equal(started, false);
  first();
  first();
  const release = await next;
  const stopped = assert.rejects(queue.acquire(new AbortController().signal), /stopped/);
  queue.close();
  await stopped;
  release();
  await assert.rejects(queue.acquire(new AbortController().signal), /stopped/);
});
