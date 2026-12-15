// `wallmap`: the everyday CLI (commands.ts), `wallmap mcp` (MCP server) and `wallmap open` (the dashboard).
import { runCli } from "./commands.js";

process.exitCode = await runCli(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  env: process.env,
});
