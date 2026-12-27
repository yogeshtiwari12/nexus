import { NextRequest } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { resolveSessionAuth } from "@/auth";
import { createHotelMcpServer } from "@/mcp/server";

export const dynamic = "force-dynamic";

async function handleMcpPost(req: NextRequest): Promise<Response> {
  const auth = await resolveSessionAuth(req);
  const server = createHotelMcpServer(auth);
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function POST(req: NextRequest) {
  return handleMcpPost(req);
}

/**
 * Per MCP Streamable HTTP specification, stateless JSON-response servers return 405
 * on GET/DELETE so clients skip persistent SSE stream reconnection loops.
 */
export async function GET(_req: NextRequest) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message: "SSE stream not offered in stateless mode." },
      id: null,
    }),
    {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        Allow: "POST",
      },
    }
  );
}

export async function DELETE(_req: NextRequest) {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
