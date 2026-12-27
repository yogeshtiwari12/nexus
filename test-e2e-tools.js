async function runE2e() {
  console.log("=== 1. Login as admin@test.com (Signed Session Cookie) ===");
  const loginRes = await fetch("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@test.com" }),
  });
  const setCookie = loginRes.headers.get("set-cookie") || "";
  const cookieHeader = setCookie.split(";")[0];
  console.log("Login status:", loginRes.status, "| Session cookie acquired:", Boolean(cookieHeader));

  const mcpHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Cookie: cookieHeader,
  };

  console.log("\n=== 2. MCP Streamable HTTP: initialize + tools/list + resources/read + tools/call ===");
  const initRes = await fetch("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "e2e-script", version: "1.0.0" },
      },
    }),
  });
  console.log("MCP initialize status:", initRes.status);

  const listRes = await fetch("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  const listJson = await listRes.json();
  console.log("MCP tools/list count:", listJson.result?.tools?.length);

  const roomsRes = await fetch("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "resources/read",
      params: { uri: "hotel://rooms/status" },
    }),
  });
  const roomsJson = await roomsRes.json();
  const rooms = JSON.parse(roomsJson.result?.contents?.[0]?.text || "[]");
  console.log("MCP resources/read (hotel://rooms/status) count:", rooms.length);

  const payRes = await fetch("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "manage_payment",
        arguments: { action: "GET_PAYMENT_INFO", bookingCode: "B001" },
      },
    }),
  });
  const payJson = await payRes.json();
  console.log("MCP tools/call manage_payment:", payJson.result?.structuredContent);

  console.log("\n=== 3. Chat AI Host (/api/chat) backed by MCP Client ===");
  const chatRes = await fetch("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      prompt: "Check payment status for booking B001",
      history: [],
    }),
  });
  const chatJson = await chatRes.json();
  console.log("Chat status:", chatRes.status, "| Tool:", chatJson.selectedTool, "| Discovered tools:", chatJson.discoveredToolCount);
  console.log("Reply:", chatJson.reply);
}

runE2e().catch(console.error);
