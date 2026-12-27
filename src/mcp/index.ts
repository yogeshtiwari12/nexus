import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveAuthContext } from "../auth";
import { createHotelMcpServer } from "./server";

async function main() {
  // In stdio mode, identity comes from the server's trusted environment (default: unprivileged GUEST)
  const actorEmail = process.env.MCP_ACTOR_EMAIL?.trim() || undefined;
  const auth = await resolveAuthContext({ actorEmail });
  const server = createHotelMcpServer(auth);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `Hotel Management MCP Server running over stdio (identity: ${auth.email || auth.name || null}, role: ${auth.role}).`
  );
}

main().catch((error) => {
  console.error("Fatal server error:", error);
  process.exit(1);
});
