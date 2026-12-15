import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./server.js";

/** Serves the MCP tools over stdio until the client disconnects. */
export async function runMcp(board: string | undefined, env: NodeJS.ProcessEnv): Promise<void> {
  const server = createMcpServer({ board, env });
  const done = new Promise<void>((resolve) => {
    process.stdin.on("close", resolve);
  });
  await server.connect(new StdioServerTransport());
  await done;
}
