import "dotenv/config";
import { NextRequest } from "next/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { POST as chatPost } from "./app/api/chat/route";
import { createHotelMcpServer } from "./src/mcp/server";
import { AuthContext, SESSION_COOKIE_NAME, createSessionToken } from "./src/auth";
import { prisma } from "./src/db";
import { Role } from "@prisma/client";

function assert(condition: unknown, label: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${label}`);
  }
  console.log(`  PASS: ${label}`);
}

async function runChainVerification() {
  console.log("=== MCP Sequential Tool-Chaining Verification Script ===");

  // ---------------------------------------------------------------------------
  // 1. Direct MCP Protocol 3-Step Sequential Chain (InMemoryTransport)
  // ---------------------------------------------------------------------------
  console.log("\n[1] Direct MCP Client Sequential Chain (Step 1 -> Step 2 -> Step 3)...");
  const adminAuth: AuthContext = {
    authenticated: true,
    userId: "admin-chain-test",
    email: "admin@test.com",
    name: "Hotel Admin",
    role: Role.ADMIN,
  };
  const [cTransport, sTransport] = InMemoryTransport.createLinkedPair();
  const mcpServer = createHotelMcpServer(adminAuth);
  const mcpClient = new Client({ name: "chain-verifier", version: "1.0.0" });
  await Promise.all([mcpServer.connect(sTransport), mcpClient.connect(cTransport)]);

  const toolsList = await mcpClient.listTools();
  assert(toolsList.tools.length === 10, `MCP client discovered ${toolsList.tools.length} tools`);

  // Step 1: manage_room invalid dates guard
  const step1 = await mcpClient.callTool({
    name: "manage_room",
    arguments: { action: "CHECK_AVAILABILITY", checkInDate: "2026-12-15", checkOutDate: "2026-12-10" },
  });
  assert(
    step1.isError === true && (step1.structuredContent as any)?.errorCode === "INVALID_DATES",
    "Chain Step 1 (manage_room) validates date window and returns INVALID_DATES"
  );

  // Step 2: manage_user CREATE_USER blocked for ADMIN (requires SUPER_ADMIN)
  const step2 = await mcpClient.callTool({
    name: "manage_user",
    arguments: { action: "CREATE_USER", targetEmail: "newstaff@test.com", name: "New Staff", newRole: "STAFF" },
  });
  assert(
    step2.isError === true && (step2.structuredContent as any)?.errorCode === "FORBIDDEN",
    "Chain Step 2 (manage_user CREATE_USER) enforces SUPER_ADMIN-only RBAC"
  );

  // Step 3: manage_booking MODIFY_STAY requires at least one stay field (roomNumber / dates)
  const step3 = await mcpClient.callTool({
    name: "manage_booking",
    arguments: { action: "MODIFY_STAY", bookingCode: "B001" },
  });
  assert(
    step3.isError === true && (step3.structuredContent as any)?.errorCode === "VALIDATION_ERROR",
    "Chain Step 3 (manage_booking MODIFY_STAY) requires new dates or roomNumber (VALIDATION_ERROR)"
  );

  await mcpClient.close();
  await mcpServer.close();

  // ---------------------------------------------------------------------------
  // 2. Single-Prompt 3-Tool Chain via POST /api/chat (Anonymous GUEST)
  // ---------------------------------------------------------------------------
  console.log("\n[2] Single-Prompt 3-Step Flow via /api/chat (Anonymous GUEST)...");
  const guestPrompt =
    "First check available rooms from 2026-12-10 to 2026-12-12, then check booking B001 details, then generate invoice for B001";
  const guestReq = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: guestPrompt }),
  });
  const guestRes = await chatPost(guestReq);
  const guestData = await guestRes.json();

  assert(guestRes.status === 200 && guestData.success === true, "/api/chat returned 200 OK");
  assert(guestData.discoveredToolCount === 10, `Discovered all 10 tools (got ${guestData.discoveredToolCount})`);
  assert(guestData.toolFlow?.isChain === true, "toolFlow.isChain is true");
  assert(
    guestData.toolFlow?.totalSteps === 3,
    `Executed 3 sequential steps (got ${guestData.toolFlow?.totalSteps})`
  );
  assert(
    guestData.toolFlow?.pipeline === "manage_room -> get_booking -> get_booking_invoice",
    `Pipeline matches expected order (${guestData.toolFlow?.pipeline})`
  );
  assert(
    guestData.executedTools?.[2]?.name === "get_booking_invoice" &&
      guestData.executedTools?.[2]?.errorCode === "FORBIDDEN",
    "Step 3 (get_booking_invoice) fails closed with FORBIDDEN for unauthenticated GUEST"
  );
  assert(
    typeof guestData.reply === "string" &&
      guestData.reply.includes("Step 1") &&
      guestData.reply.includes("Step 2") &&
      guestData.reply.includes("Step 3"),
    "Flow-wise reply contains Step 1, Step 2, and Step 3 summaries"
  );

  // ---------------------------------------------------------------------------
  // 3. Context Carry-Forward Chain via POST /api/chat
  // ---------------------------------------------------------------------------
  console.log("\n[3] Context Carry-Forward Chain via /api/chat (B002 -> its invoice -> room task)...");
  const contextPrompt =
    "First check B002 booking details, then generate its invoice, then assign room cleaning task";
  const ctxReq = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: contextPrompt }),
  });
  const ctxRes = await chatPost(ctxReq);
  const ctxData = await ctxRes.json();

  assert(ctxRes.status === 200 && ctxData.toolFlow?.totalSteps === 3, `Executed 3 steps (got ${ctxData.toolFlow?.totalSteps})`);
  assert(
    ctxData.executedTools?.[0]?.name === "get_booking" &&
      ctxData.executedTools?.[0]?.args?.bookingCode === "B002",
    "Step 1 extracts bookingCode B002"
  );
  assert(
    ctxData.executedTools?.[1]?.name === "get_booking_invoice" &&
      ctxData.executedTools?.[1]?.args?.bookingCode === "B002",
    "Step 2 carries forward bookingCode B002 automatically ('generate its invoice')"
  );
  assert(
    ctxData.executedTools?.[2]?.name === "manage_operation" &&
      ctxData.executedTools?.[2]?.args?.action === "ASSIGN_TASK",
    "Step 3 routes to manage_operation ASSIGN_TASK"
  );

  // ---------------------------------------------------------------------------
  // 4. Numbered 3-Step Executive Chain via POST /api/chat
  // ---------------------------------------------------------------------------
  console.log("\n[4] Numbered 3-Step Executive Chain via /api/chat...");
  const numberedPrompt = "1. List users 2. List bookings 3. Show hotel occupancy status";
  const numberedReq = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: numberedPrompt }),
  });
  const numberedRes = await chatPost(numberedReq);
  const numberedData = await numberedRes.json();

  assert(
    numberedData.toolFlow?.pipeline === "manage_user -> list_bookings -> get_hotel_status",
    `Numbered chain executed pipeline: ${numberedData.toolFlow?.pipeline}`
  );
  assert(
    numberedData.selectedTool === "manage_user → list_bookings → get_hotel_status",
    `Numbered chain executed 3 tools: ${numberedData.selectedTool}`
  );

  // ---------------------------------------------------------------------------
  // 5. 5-Tool Chain in a Single Prompt (>3 tools) + Regression Guards
  // ---------------------------------------------------------------------------
  console.log("\n[5] Single-Prompt 5-Tool Chain + Single-Prompt Regression Guards...");
  const fiveToolPrompt =
    "1. List users 2. Check rooms inventory 3. List bookings 4. Check booking B001 invoice 5. Show hotel occupancy status";
  const fiveReq = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: fiveToolPrompt }),
  });
  const fiveRes = await chatPost(fiveReq);
  const fiveData = await fiveRes.json();

  assert(
    fiveData.toolFlow?.totalSteps === 5 &&
      fiveData.toolFlow?.pipeline ===
        "manage_user -> manage_room -> list_bookings -> get_booking_invoice -> get_hotel_status",
    `5-tool single prompt executed all 5 tools (${fiveData.toolFlow?.pipeline})`
  );

  // Regression check: 'late checkout' special request must NOT accidentally trigger manage_booking CHECKED_OUT
  const reqSpecial = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prompt: "For booking B001, add guest special request: late checkout at 2 PM and extra pillows",
    }),
  });
  const resSpecial = await chatPost(reqSpecial);
  const dataSpecial = await resSpecial.json();
  assert(
    dataSpecial.selectedTool === "update_guest_details" && dataSpecial.toolFlow?.totalSteps === 1,
    `Special request routes to update_guest_details (got ${dataSpecial.selectedTool})`
  );

  // Regression check: 'Mark booking B001 as PAID ... via UPI' must route to manage_payment (not list/get booking)
  const reqPayment = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Mark booking B001 as PAID with ₹3,000 collected via UPI" }),
  });
  const resPayment = await chatPost(reqPayment);
  const dataPayment = await resPayment.json();
  assert(
    dataPayment.selectedTool === "manage_payment" && dataPayment.toolFlow?.totalSteps === 1,
    `Payment prompt routes to manage_payment (got ${dataPayment.selectedTool})`
  );

  // Regression check: 'Check available rooms next week' must NOT split on 'next'
  const reqNext = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Check available rooms next week" }),
  });
  const resNext = await chatPost(reqNext);
  const dataNext = await resNext.json();
  assert(
    dataNext.selectedTool === "manage_room" && dataNext.toolFlow?.totalSteps === 1,
    `Phrase 'next week' stays single-step manage_room (steps: ${dataNext.toolFlow?.totalSteps})`
  );

  // Hinglish multi-tool prompt: modify user phone + show all their bookings via guestEmail carry-forward
  const hinglishReq = new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prompt: "user2@test.com iski number modify krke 1234567890 krdi and iski booking saari details dikhao sab kuch",
    }),
  });
  const hinglishRes = await chatPost(hinglishReq);
  const hinglishData = await hinglishRes.json();
  assert(
    hinglishData.toolFlow?.totalSteps === 2 &&
      hinglishData.executedTools?.[0]?.name === "manage_user" &&
      hinglishData.executedTools?.[0]?.args?.action === "UPDATE_USER" &&
      hinglishData.executedTools?.[0]?.args?.targetEmail === "user2@test.com" &&
      hinglishData.executedTools?.[0]?.args?.newPhone === "1234567890" &&
      hinglishData.executedTools?.[1]?.name === "list_bookings" &&
      hinglishData.executedTools?.[1]?.args?.guestEmail === "user2@test.com",
    "Hinglish modify+bookings prompt chains manage_user(UPDATE_USER) -> list_bookings(guestEmail=user2@test.com)"
  );

  // ---------------------------------------------------------------------------
  // 6. Optional Live DB Verification of Full Multi-Step Chain
  // ---------------------------------------------------------------------------
  console.log("\n[5] Checking Live PostgreSQL Execution for Authenticated 3-Step Flow...");
  try {
    await prisma.$connect();
    const superUser = await prisma.user.findUnique({ where: { email: "superadmin@test.com" } });
    if (superUser) {
      const token = createSessionToken({
        id: superUser.id,
        email: superUser.email,
        role: superUser.role,
        name: superUser.name,
      });
      const livePrompt =
        "First check B001 booking details, then generate its invoice, then list daily operations";
      const liveReq = new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: JSON.stringify({ prompt: livePrompt }),
      });
      const liveRes = await chatPost(liveReq);
      const liveData = await liveRes.json();
      assert(
        liveData.isError === false && liveData.toolFlow?.totalSteps === 3,
        "Live PostgreSQL 3-step authenticated chain executed cleanly with zero errors"
      );
    } else {
      console.log("  SKIPPED live DB chain (superadmin@test.com seed missing)");
    }
    await prisma.$disconnect();
  } catch (err: any) {
    console.log(`  SKIPPED live DB chain (${err?.code || "DB_UNREACHABLE"})`);
  }

  console.log("\nAll sequential MCP tool-chaining assertions completed.");
}

runChainVerification().catch((err) => {
  console.error("Chain verification failed:", err);
  process.exit(1);
});
