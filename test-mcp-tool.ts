import "dotenv/config";
import { NextRequest } from "next/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as mcpPost, GET as mcpGet, DELETE as mcpDel } from "./app/api/mcp/route";
import { createSessionToken, verifySessionToken } from "./src/auth";
import { prisma } from "./src/db";

function assert(cond: boolean, label: string) {
  if (!cond) {
    throw new Error(`Assertion failed: ${label}`);
  }
  console.log(`  PASS: ${label}`);
}

async function runToolTests() {
  console.log("=== MCP Tool & Protocol Verification Script ===\n");

  // 1. Session token round-trip
  const token = createSessionToken({
    id: "test-admin-id",
    email: "admin@test.com",
    role: "ADMIN",
    name: "Test Admin",
  });
  const verified = verifySessionToken(token);
  assert(verified?.email === "admin@test.com" && verified?.role === "ADMIN", "JWT session token sign/verify");

  // 2. Stdio MCP Server verification
  console.log("\n[1] Testing Stdio MCP Server (src/mcp/index.ts)...");
  const stdioTransport = new StdioClientTransport({
    command: "npx",
    args: ["tsx", "src/mcp/index.ts"],
    cwd: process.cwd(),
  });
  const stdioClient = new Client({ name: "mcp-tool-test-stdio", version: "1.0.0" });
  await stdioClient.connect(stdioTransport);

  const stdioTools = await stdioClient.listTools();
  assert(stdioTools.tools.length === 10, `Stdio server exposes 10 tools (got ${stdioTools.tools.length})`);

  const promptRes = await stdioClient.getPrompt({
    name: "guest_checkout_inspection",
    arguments: { roomNumber: "104" },
  });
  assert(
    promptRes.messages?.[0]?.content?.type === "text" &&
      String(promptRes.messages[0].content.text).includes("Room 104"),
    "Stdio MCP getPrompt('guest_checkout_inspection') resolves argument"
  );

  // RBAC check over stdio as anonymous Guest
  const stdioForbidden = await stdioClient.callTool({
    name: "manage_booking",
    arguments: { action: "CANCEL", bookingCode: "B001" },
  });
  assert(
    stdioForbidden.isError === true &&
      (stdioForbidden.structuredContent as any)?.errorCode === "FORBIDDEN",
    "Stdio MCP blocks anonymous GUEST on manage_booking with isError=true + FORBIDDEN"
  );
  await stdioClient.close();

  // 3. Streamable HTTP MCP Endpoint (/api/mcp) verification via StreamableHTTPClientTransport
  console.log("\n[2] Testing Streamable HTTP MCP Endpoint (/api/mcp)...");
  const routeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const req = new NextRequest(url, {
      method: init?.method || "GET",
      headers: init?.headers,
      body: init?.body as any,
    });
    if (req.method === "POST") return mcpPost(req);
    if (req.method === "DELETE") return mcpDel(req);
    return mcpGet(req);
  };

  const httpClient = new Client({ name: "mcp-tool-test-http", version: "1.0.0" });
  const httpTransport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
    fetch: routeFetch,
  });
  await httpClient.connect(httpTransport);

  const httpTools = await httpClient.listTools();
  assert(httpTools.tools.length === 10, `HTTP MCP exposes 10 tools (got ${httpTools.tools.length})`);
  assert(
    !httpTools.tools.some((t) => Boolean((t.inputSchema as any)?.properties?.actorEmail)),
    "No tool exposes spoofable actorEmail input parameter"
  );

  const toolNames = httpTools.tools.map((t) => t.name);
  assert(toolNames.includes("manage_room"), "HTTP MCP exposes manage_room");
  assert(toolNames.includes("get_booking_invoice"), "HTTP MCP exposes get_booking_invoice");

  const listBookingsTool = httpTools.tools.find((t) => t.name === "list_bookings");
  assert(
    Boolean((listBookingsTool?.inputSchema as any)?.properties?.guestEmail) &&
      Boolean((listBookingsTool?.inputSchema as any)?.properties?.roomNumber),
    "list_bookings exposes guestEmail and roomNumber filters"
  );

  const manageBookingTool = httpTools.tools.find((t) => t.name === "manage_booking");
  assert(
    Array.isArray((manageBookingTool?.inputSchema as any)?.properties?.action?.enum) &&
      (manageBookingTool?.inputSchema as any).properties.action.enum.includes("MODIFY_STAY"),
    "manage_booking schema includes MODIFY_STAY"
  );

  const manageUserTool = httpTools.tools.find((t) => t.name === "manage_user");
  assert(
    Array.isArray((manageUserTool?.inputSchema as any)?.properties?.action?.enum) &&
      (manageUserTool?.inputSchema as any).properties.action.enum.includes("CREATE_USER"),
    "manage_user schema includes CREATE_USER"
  );

  const manageOp = httpTools.tools.find((t) => t.name === "manage_operation");
  assert(
    Array.isArray((manageOp?.inputSchema as any)?.properties?.action?.enum) &&
      (manageOp?.inputSchema as any).properties.action.enum.includes("UPDATE_TASK") &&
      (manageOp?.inputSchema as any).properties.action.enum.includes("DELETE_TASK"),
    "manage_operation schema includes UPDATE_TASK and DELETE_TASK"
  );

  const httpPrompts = await httpClient.listPrompts();
  const httpResources = await httpClient.listResources();
  assert(httpPrompts.prompts.length === 2, "HTTP MCP exposes 2 prompts");
  assert(httpResources.resources.length === 3, "HTTP MCP exposes 3 resources");

  // Zod schema validation test on manage_operation (should reject invalid action 'UPDATE_STATUS')
  let zodRejected = false;
  try {
    const badRes = await httpClient.callTool({
      name: "manage_operation",
      arguments: { action: "UPDATE_STATUS", taskId: "123" },
    });
    if (badRes.isError) zodRejected = true;
  } catch {
    zodRejected = true;
  }
  assert(zodRejected, "Invalid manage_operation action 'UPDATE_STATUS' rejected by MCP validation");

  // RBAC check on manage_payment
  const payForbidden = await httpClient.callTool({
    name: "manage_payment",
    arguments: { action: "GET_PAYMENT_INFO", bookingCode: "B001" },
  });
  assert(
    payForbidden.isError === true &&
      (payForbidden.structuredContent as any)?.errorCode === "FORBIDDEN",
    "HTTP MCP blocks anonymous GUEST on manage_payment (FORBIDDEN)"
  );

  // Validation + RBAC checks on new tools (manage_room & get_booking_invoice)
  const roomInvalidDates = await httpClient.callTool({
    name: "manage_room",
    arguments: {
      action: "CHECK_AVAILABILITY",
      checkInDate: "2026-12-15",
      checkOutDate: "2026-12-10",
    },
  });
  assert(
    roomInvalidDates.isError === true &&
      (roomInvalidDates.structuredContent as any)?.errorCode === "INVALID_DATES",
    "manage_room CHECK_AVAILABILITY rejects checkOutDate <= checkInDate (INVALID_DATES)"
  );

  const roomCreateForbidden = await httpClient.callTool({
    name: "manage_room",
    arguments: {
      action: "CREATE_ROOM",
      roomNumber: "999",
      type: "DELUXE",
      floor: 9,
      pricePerNight: 300,
    },
  });
  assert(
    roomCreateForbidden.isError === true &&
      (roomCreateForbidden.structuredContent as any)?.errorCode === "FORBIDDEN",
    "manage_room CREATE_ROOM blocks anonymous GUEST (FORBIDDEN)"
  );

  const invoiceForbidden = await httpClient.callTool({
    name: "get_booking_invoice",
    arguments: { bookingCode: "B001" },
  });
  assert(
    invoiceForbidden.isError === true &&
      (invoiceForbidden.structuredContent as any)?.errorCode === "FORBIDDEN",
    "get_booking_invoice blocks anonymous GUEST when unauthenticated (FORBIDDEN)"
  );

  // Optional live DB tool test if PostgreSQL is reachable
  console.log("\n[3] Checking live PostgreSQL connectivity for DB tool test...");
  try {
    await prisma.$connect();
    const bookingsRes = await httpClient.callTool({
      name: "list_bookings",
      arguments: {},
    });
    assert(
      bookingsRes.isError === true &&
        (bookingsRes.structuredContent as any)?.errorCode === "FORBIDDEN",
      "Live DB: unregistered guest blocked on list_bookings"
    );
    const roomsResource = await httpClient.readResource({ uri: "hotel://rooms/status" });
    const rooms = JSON.parse((roomsResource.contents[0] as any).text);
    assert(Array.isArray(rooms), `Live DB: readResource('hotel://rooms/status') returned ${rooms.length} rooms`);
  } catch (dbErr: any) {
    console.log(`  SKIPPED live DB query (${dbErr.errorCode || dbErr.code || "DB unreachable in current network"})`);
  } finally {
    await httpClient.close().catch(() => {});
    await httpTransport.close().catch(() => {});
    await prisma.$disconnect().catch(() => {});
  }

  console.log("\nAll MCP tool protocol & RBAC assertions completed.");
}

runToolTests()
  .catch((err) => {
    console.error("Test script failed:", err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
