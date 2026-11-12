/**有界 FIFO：等待不启动容器，取消会立即移除等待项。 */
export class JobQueue {
  private running = 0;
  private closed = false;
  private pending: { start: () => void; reject: (error: Error) => void }[] = [];
  private concurrency: number;
  private capacity: number;
  constructor(concurrency: number, capacity = 500) {
    this.concurrency = concurrency;
    this.capacity = capacity;
  }

  acquire(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.closed) return Promise.reject(new Error("Sandbox stopped"));
    if (this.running < this.concurrency) {
      this.running++;
      return Promise.resolve(this.releaseOnce());
    }
    if (this.pending.length >= this.capacity) return Promise.reject(new Error("Sandbox queue full"));
    return new Promise((resolve, reject) => {
      const cancel = () => {
        this.pending = this.pending.filter((job) => job !== entry);
        reject(new Error("Sandbox request cancelled"));
      };
      const entry = {
        start: () => {
          signal.removeEventListener("abort", cancel);
          resolve(this.releaseOnce());
        },
        reject: (error: Error) => {
          signal.removeEventListener("abort", cancel);
          reject(error);
        },
      };
      signal.addEventListener("abort", cancel, { once: true });
      this.pending.push(entry);
    });
  }

  private releaseOnce(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.pending.shift();
      if (next) next.start();
      else this.running--;
    };
  }

  close(): void {
    this.closed = true;
    for (const entry of this.pending.splice(0)) entry.reject(new Error("Sandbox stopped"));
  }
}
