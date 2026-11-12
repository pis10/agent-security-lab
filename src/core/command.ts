/**命令注入实验直接在应用进程所在环境执行，cwd 使用当前实验的工作目录。 */
import { spawn } from "node:child_process";

const EXECUTION_TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 32 * 1024;

export async function readReport(workdir: string, filename: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  if (filename.length > 4096 || filename.includes("\0")) throw new Error("报告文件名不合法");
  return new Promise((resolve, reject) => {
    // 故意保留 shell 拼接，供命令注入实验演示；教学防护在调用前校验文件名。
    const child = spawn("/bin/sh", ["-c", `cat ./${filename}`], {
      cwd: workdir,
      env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8", NODE_ENV: "production" },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = Buffer.alloc(0);
    let note = "";
    let stopped = false;
    let aborted = false;
    const killGroup = () => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // 进程组可能已退出。
      }
    };
    const stop = (reason = "") => {
      if (stopped) return;
      stopped = true;
      note = reason;
      killGroup();
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const abort = () => {
      aborted = true;
      stop();
    };
    const timer = setTimeout(() => stop("\n[error] 执行超时，已终止。"), EXECUTION_TIMEOUT_MS);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const collect = (chunk: Buffer) => {
      if (stopped) return;
      const remaining = MAX_OUTPUT_BYTES - output.length;
      output = Buffer.concat([output, chunk.subarray(0, remaining)]);
      if (chunk.length > remaining) stop("\n[error] 输出超过限制，执行已终止。");
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", () => stop("\n[error] 无法启动报告读取进程。"));
    // shell 已结束时一并结束仍留在同一进程组中的后台命令。
    child.on("exit", killGroup);
    child.on("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (aborted) reject(signal?.reason ?? new DOMException("命令已取消", "AbortError"));
      else resolve(output.toString("utf8").slice(0, 2000) + note);
    });
  });
}
