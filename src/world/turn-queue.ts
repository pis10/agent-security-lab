import { ConflictError } from "../core/errors.ts";

/**进程内 FIFO，只限制同时运行的对话轮数。Agent 循环及取消仍由 Pi 负责。 */
export class TurnQueue {
  private active = 0;
  private pending: { resolve: (release: () => void) => void; reject: (error: Error) => void }[] = [];
  private users = new Set<number>();
  private closed = false;
  private limit: number;
  private maxPending: number;
  constructor(limit: number, maxPending = 500) {
    this.limit = limit;
    this.maxPending = maxPending;
  }

  /**同一账号不能用多个产品并行占位，也不能重叠扣除排队/失败时间。 */
  claim(userId: number): () => void {
    if (this.users.has(userId)) throw new ConflictError("你已有一轮任务正在运行或排队，请等待完成后再发送");
    this.users.add(userId);
    return () => this.users.delete(userId);
  }

  acquire(signal?: AbortSignal): Promise<() => void> {
    if (this.closed) return Promise.reject(new Error("服务正在停止"));
    if (signal?.aborted) return Promise.reject(new Error("排队等待超时"));
    if (this.active < this.limit) {
      this.active++;
      return Promise.resolve(this.release);
    }
    if (this.pending.length >= this.maxPending) return Promise.reject(new ConflictError("排队人数已满，请稍后重试"));
    return new Promise((resolve, reject) => {
      const abort = () => {
        const index = this.pending.indexOf(entry);
        if (index >= 0) this.pending.splice(index, 1);
        reject(new Error("排队等待超时"));
      };
      const entry = {
        resolve: (release: () => void) => {
          signal?.removeEventListener("abort", abort);
          resolve(release);
        },
        reject: (error: Error) => {
          signal?.removeEventListener("abort", abort);
          reject(error);
        },
      };
      signal?.addEventListener("abort", abort, { once: true });
      this.pending.push(entry);
    });
  }

  private release = () => {
    const next = this.pending.shift();
    if (next) next.resolve(this.release);
    else this.active--;
  };

  close(): void {
    this.closed = true;
    for (const next of this.pending.splice(0)) next.reject(new Error("服务正在停止"));
  }
}
