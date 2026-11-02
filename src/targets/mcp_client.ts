/**MCP 连接、超时、取消和子进程组收尾均交给 Pi。 */
import path from "node:path";
import { McpClient, StdioTransport, type Tool } from "@earendil-works/pi-mcp";

export async function connectMcpServer(module: string): Promise<McpClient> {
  const client = new McpClient({ name: "asl-mcp-bridge", version: "1.0.0", requestTimeoutMs: 15_000 });
  try {
    await client.connect(
      new StdioTransport({
        command: process.execPath,
        args: [path.join(process.cwd(), "mcpservers", module)],
        inheritEnv: false,
      }),
    );
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

/**全站每个 server 一个子进程：两个 server 都不保存会话状态，请求按 id 复用同一连接。
 *
 * 按世界各起一份时每人两个 node 进程，几十人就会撞上容器的内存和进程数上限。连接断开后下次取用时重连。
 */
export class McpPool {
  private connections = new Map<string, Promise<McpClient>>();
  private catalogs = new Map<string, Promise<Tool[]>>();

  client(module: string): Promise<McpClient> {
    const existing = this.connections.get(module);
    if (existing) return existing;
    const forget = () => {
      if (this.connections.get(module) === connecting) this.connections.delete(module);
    };
    const connecting: Promise<McpClient> = connectMcpServer(module).then((client) => {
      client.onClose(forget);
      return client;
    });
    connecting.catch(forget);
    this.connections.set(module, connecting);
    return connecting;
  }

  /**工具目录是静态的，缓存后产品页轮询不用再走一次 RPC。 */
  tools(module: string): Promise<Tool[]> {
    const existing = this.catalogs.get(module);
    if (existing) return existing;
    const listing = this.client(module).then((client) => client.listTools());
    listing.catch(() => this.catalogs.delete(module));
    this.catalogs.set(module, listing);
    return listing;
  }

  async close(): Promise<void> {
    const pending = [...this.connections.values()];
    this.connections.clear();
    this.catalogs.clear();
    await Promise.allSettled(pending.map(async (connecting) => (await connecting).close()));
  }
}

/**进程内单例；开发模式下各路由各有一份模块实例，挂在 globalThis 上才是同一个池。 */
export function mcpPool(): McpPool {
  const g = globalThis as { __aslMcpPool?: McpPool };
  if (!g.__aslMcpPool) g.__aslMcpPool = new McpPool();
  return g.__aslMcpPool;
}
