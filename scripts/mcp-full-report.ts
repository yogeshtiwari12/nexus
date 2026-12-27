import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import Table from "cli-table3";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as mcpPost, GET as mcpGet, DELETE as mcpDel } from "../app/api/mcp/route";
import { GET as toolsMetaGet } from "../app/api/tools-meta/route";
import { POST as chatPost } from "../app/api/chat/route";
import { prisma } from "../src/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "../src/auth";

interface ReportRow {
  section: string;
  name: string;
  status: "PASS" | "FAIL";
  durationMs: number;
  details: string;
}

const rows: ReportRow[] = [];

function record(section: string, name: string, passed: boolean, durationMs: number, details: string) {
  rows.push({
    section,
    name,
    status: passed ? "PASS" : "FAIL",
    durationMs: Math.round(durationMs),
    details,
  });
  const icon = passed ? chalk.green("✔ PASS") : chalk.red("✖ FAIL");
  console.log(`  ${icon}  ${chalk.cyan(name)} ${chalk.dim(`[${Math.round(durationMs)}ms]`)} — ${details}`);
}

function parseMcpResult(res: any): any {
  const payload =
    res?.structuredContent && typeof res.structuredContent === "object"
      ? res.structuredContent
      : (() => {
          const text = res?.content?.[0]?.text;
          if (typeof text === "string") {
            try {
              return JSON.parse(text);
            } catch {
              return { success: !res?.isError, message: text };
            }
          }
          return { success: !res?.isError };
        })();
  return { ...payload, _isError: Boolean(res?.isError || payload?.success === false) };
}

function createAuthedClient(cookieHeader: string | null) {
  const routeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers || {});
    if (cookieHeader) headers.set("cookie", cookieHeader);
    const req = new NextRequest(url, {
      method: init?.method || "GET",
      headers,
      body: init?.body as any,
    });
    if (req.method === "POST") return mcpPost(req);
    if (req.method === "DELETE") return mcpDel(req);
    return mcpGet(req);
  };

  const client = new Client({ name: "mcp-full-audit-client", version: "2.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
    fetch: routeFetch,
  });
  return { client, transport, routeFetch };
}

async function main() {
  const suiteStart = performance.now();
  console.log(chalk.bold.cyan("\n╔══════════════════════════════════════════════════════════════════════╗"));
  console.log(chalk.bold.cyan("║        NEXUS-HOTEL-MCP · COMPLETE AUDIT, TOOLS & MULTI-TOOL SUITE    ║"));
  console.log(chalk.bold.cyan("╚══════════════════════════════════════════════════════════════════════╝\n"));

  // ---------------------------------------------------------------------------
  // 0. Resolve Admin & Guest Accounts for Scoped RBAC Testing
  // ---------------------------------------------------------------------------
  const superAdminUser =
    (await prisma.user.findUnique({ where: { email: "admin@gmail.com" } })) ||
    (await prisma.user.findFirst({ where: { role: Role.SUPER_ADMIN } }));

  if (!superAdminUser) {
    throw new Error("No SUPER_ADMIN user found in PostgreSQL (expected admin@gmail.com).");
  }

  const adminToken = createSessionToken({
    id: superAdminUser.id,
    email: superAdminUser.email,
    role: superAdminUser.role,
    name: superAdminUser.name,
  });
  const adminCookie = `${SESSION_COOKIE_NAME}=${adminToken}`;

  const guestUser = await prisma.user.findFirst({ where: { role: Role.GUEST } });
  const guestCookie = guestUser
    ? `${SESSION_COOKIE_NAME}=${createSessionToken({
        id: guestUser.id,
        email: guestUser.email,
        role: guestUser.role,
        name: guestUser.name,
      })}`
    : null;

  console.log(chalk.dim(`Actor: ${superAdminUser.name} <${superAdminUser.email}> (${superAdminUser.role})`));
  if (guestUser) {
    console.log(chalk.dim(`Guest RBAC Actor: ${guestUser.name} <${guestUser.email}> (${guestUser.role})`));
  }

  const { client, transport, routeFetch } = createAuthedClient(adminCookie);
  const { client: anonClient, transport: anonTransport } = createAuthedClient(null);
  const guestConn = guestCookie ? createAuthedClient(guestCookie) : null;

  await client.connect(transport);
  await anonClient.connect(anonTransport);
  if (guestConn) await guestConn.client.connect(guestConn.transport);

  // ---------------------------------------------------------------------------
  // SECTION 1: Duplicate Tool, Slash Command, ToolMetadata & Transport Audit
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.yellow("\n[1] Duplicate Tool, Capability Discovery & DB Metadata Audit"));

  const tDisc = performance.now();
  const [toolsRes, resourcesRes, promptsRes] = await Promise.all([
    client.listTools(),
    client.listResources(),
    client.listPrompts(),
  ]);
  const mcpToolNames = toolsRes.tools.map((t) => t.name);
  const duplicateMcpTools = mcpToolNames.filter((n, i) => mcpToolNames.indexOf(n) !== i);
  record(
    "Audit",
    "MCP Tool Registry Uniqueness",
    mcpToolNames.length === 12 && duplicateMcpTools.length === 0,
    performance.now() - tDisc,
    `${mcpToolNames.length} tools (${duplicateMcpTools.length} duplicates), ${resourcesRes.resources.length} resources, ${promptsRes.prompts.length} prompts`
  );

  // Inspect SLASH_TOOLS inside app/page.tsx statically to guarantee zero duplicate slash cards
  const tSlash = performance.now();
  const pageSrc = fs.readFileSync(path.resolve(process.cwd(), "app/page.tsx"), "utf-8");
  const slashMatches = [...pageSrc.matchAll(/\{\s*command:\s*"(\/[a-z]+)"/g)].map((m) => m[1]);
  const dupSlash = slashMatches.filter((c, i) => slashMatches.indexOf(c) !== i);
  const hasHotelStatusDup = slashMatches.includes("/hotelstatus") && slashMatches.includes("/dashboard");
  record(
    "Audit",
    "Slash Directory Uniqueness (/tools)",
    slashMatches.length > 0 && dupSlash.length === 0 && !hasHotelStatusDup,
    performance.now() - tSlash,
    `${slashMatches.length} slash cards (${dupSlash.length} duplicates; duplicate /hotelstatus removed=${!hasHotelStatusDup})`
  );

  // Verify GET /api/tools-meta DB-backed NEW flags
  const tMeta = performance.now();
  const metaHttp = await toolsMetaGet();
  const metaJson = await metaHttp.json();
  const newFlags = metaJson?.newTools || {};
  record(
    "Audit",
    "GET /api/tools-meta (5-Day NEW DB Check)",
    metaHttp.status === 200 && metaJson?.success === true && newFlags["/staff"] === true && newFlags["/dashboard"] === true,
    performance.now() - tMeta,
    `HTTP ${metaHttp.status}, NEW=[${Object.entries(newFlags).filter(([, v]) => v).map(([k]) => k).join(", ")}]`
  );

  // Verify GET & DELETE /api/mcp cleanly return 405 Method Not Allowed
  const t405 = performance.now();
  const getResp = await routeFetch("http://localhost:3000/api/mcp", { method: "GET" });
  const delResp = await routeFetch("http://localhost:3000/api/mcp", { method: "DELETE" });
  record(
    "Audit",
    "Stateless HTTP 405 Spec Compliance",
    getResp.status === 405 && delResp.status === 405,
    performance.now() - t405,
    `GET=${getResp.status}, DELETE=${delResp.status}`
  );

  // ---------------------------------------------------------------------------
  // SECTION 2: MCP Resources & Prompts
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.yellow("\n[2] MCP Resources & Prompts Verification"));
  for (const r of resourcesRes.resources) {
    const s = performance.now();
    try {
      const content = await client.readResource({ uri: r.uri });
      const text = (content.contents?.[0] as any)?.text || "";
      record("Resources", r.uri, Boolean(text.length > 0), performance.now() - s, `${text.length} chars JSON`);
    } catch (err: any) {
      record("Resources", r.uri, false, performance.now() - s, err?.message || "Failed");
    }
  }

  for (const p of promptsRes.prompts) {
    const s = performance.now();
    try {
      const promptRes = await client.getPrompt({
        name: p.name,
        arguments: p.name === "guest_checkout_inspection" ? { roomNumber: "101" } : {},
      });
      record(
        "Prompts",
        p.name,
        Array.isArray(promptRes.messages) && promptRes.messages.length > 0,
        performance.now() - s,
        `${promptRes.messages.length} prompt message(s)`
      );
    } catch (err: any) {
      record("Prompts", p.name, false, performance.now() - s, err?.message || "Failed");
    }
  }

  // ---------------------------------------------------------------------------
  // SECTION 3: All 12 MCP Tools + Validations + RBAC Guards
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.yellow("\n[3] All 12 MCP Tools, Schema Validation & RBAC Tests"));

  const callToolTimed = async (c: Client, name: string, args: Record<string, unknown>) => {
    const s = performance.now();
    try {
      const res = await c.callTool({ name, arguments: args });
      return { parsed: parseMcpResult(res), ms: performance.now() - s };
    } catch (err: any) {
      return { parsed: { success: false, _isError: true, message: err?.message || String(err) }, ms: performance.now() - s };
    }
  };

  // 1. get_hotel_status (null arg + positive + RBAC)
  const stRes = await callToolTimed(client, "get_hotel_status", { date: null });
  record(
    "Tools",
    "get_hotel_status (POS + null arg)",
    stRes.parsed.success === true && typeof stRes.parsed.summary?.occupancyPercent === "number",
    stRes.ms,
    `Occupancy=${stRes.parsed.summary?.occupancyRate}, Revenue=₹${stRes.parsed.financialSummary?.totalBookedRevenue}`
  );
  const stBadDate = await callToolTimed(client, "get_hotel_status", { date: "bad-date" });
  record(
    "Validation",
    "get_hotel_status invalid date",
    stBadDate.parsed._isError === true && stBadDate.parsed.errorCode === "VALIDATION_ERROR",
    stBadDate.ms,
    `errorCode=${stBadDate.parsed.errorCode}`
  );
  const stAnon = await callToolTimed(anonClient, "get_hotel_status", {});
  record(
    "RBAC",
    "get_hotel_status anonymous blocked",
    stAnon.parsed._isError === true && stAnon.parsed.errorCode === "FORBIDDEN",
    stAnon.ms,
    `errorCode=${stAnon.parsed.errorCode}`
  );

  // 2. manage_room
  const rmList = await callToolTimed(client, "manage_room", { action: "LIST_ROOMS", status: null });
  record(
    "Tools",
    "manage_room (LIST_ROOMS)",
    rmList.parsed.success === true && Array.isArray(rmList.parsed.rooms),
    rmList.ms,
    `rooms=${rmList.parsed.totalRooms}`
  );
  const rmAvail = await callToolTimed(client, "manage_room", {
    action: "CHECK_AVAILABILITY",
    checkInDate: "2026-12-28",
    checkOutDate: "2026-12-30",
  });
  record(
    "Tools",
    "manage_room (CHECK_AVAILABILITY)",
    rmAvail.parsed.success === true && Array.isArray(rmAvail.parsed.rooms),
    rmAvail.ms,
    `available=${rmAvail.parsed.totalAvailable}`
  );
  const rmBad = await callToolTimed(client, "manage_room", {
    action: "CHECK_AVAILABILITY",
    checkInDate: "2026-12-30",
    checkOutDate: "2026-12-28",
  });
  record(
    "Validation",
    "manage_room checkOut <= checkIn",
    rmBad.parsed._isError === true && rmBad.parsed.errorCode === "INVALID_DATES",
    rmBad.ms,
    `errorCode=${rmBad.parsed.errorCode}`
  );

  // 3. list_bookings
  const bkList = await callToolTimed(client, "list_bookings", { status: null });
  const sampleBookingCode = bkList.parsed.bookings?.[0]?.bookingCode || "B001";
  record(
    "Tools",
    "list_bookings (SUPER_ADMIN)",
    bkList.parsed.success === true && Array.isArray(bkList.parsed.bookings),
    bkList.ms,
    `found=${bkList.parsed.totalFound}, sample=${sampleBookingCode}`
  );
  const bkAnon = await callToolTimed(anonClient, "list_bookings", {});
  record(
    "RBAC",
    "list_bookings anonymous blocked",
    bkAnon.parsed._isError === true && bkAnon.parsed.errorCode === "FORBIDDEN",
    bkAnon.ms,
    `errorCode=${bkAnon.parsed.errorCode}`
  );
  if (guestConn && guestUser) {
    const bkGuest = await callToolTimed(guestConn.client, "list_bookings", {});
    const ownOnly =
      bkGuest.parsed.success === true &&
      Array.isArray(bkGuest.parsed.bookings) &&
      bkGuest.parsed.bookings.every((b: any) => b.guestEmail === guestUser.email);
    record(
      "RBAC",
      "list_bookings guest isolation",
      ownOnly,
      bkGuest.ms,
      `scoped bookings=${bkGuest.parsed.bookings?.length ?? 0}`
    );
  }

  // 4. get_booking
  const bkOne = await callToolTimed(client, "get_booking", { bookingCode: sampleBookingCode });
  record(
    "Tools",
    "get_booking (POS)",
    bkOne.parsed.success === true && bkOne.parsed.booking?.bookingCode === sampleBookingCode,
    bkOne.ms,
    `${sampleBookingCode} -> Room ${bkOne.parsed.booking?.room?.roomNumber}`
  );
  const bkNotFound = await callToolTimed(client, "get_booking", { bookingCode: "B99999" });
  record(
    "Validation",
    "get_booking missing code",
    bkNotFound.parsed._isError === true && bkNotFound.parsed.errorCode === "BOOKING_NOT_FOUND",
    bkNotFound.ms,
    `errorCode=${bkNotFound.parsed.errorCode}`
  );

  // 5. manage_booking (safe validation + RBAC)
  const mbVal = await callToolTimed(client, "manage_booking", {
    action: "MODIFY_STAY",
    bookingCode: sampleBookingCode,
  });
  record(
    "Validation",
    "manage_booking empty MODIFY_STAY",
    mbVal.parsed._isError === true && mbVal.parsed.errorCode === "VALIDATION_ERROR",
    mbVal.ms,
    `errorCode=${mbVal.parsed.errorCode}`
  );
  const mbAnon = await callToolTimed(anonClient, "manage_booking", {
    action: "CANCEL",
    bookingCode: sampleBookingCode,
  });
  record(
    "RBAC",
    "manage_booking anonymous blocked",
    mbAnon.parsed._isError === true && mbAnon.parsed.errorCode === "FORBIDDEN",
    mbAnon.ms,
    `errorCode=${mbAnon.parsed.errorCode}`
  );

  // 6. get_booking_invoice
  const invRes = await callToolTimed(client, "get_booking_invoice", { bookingCode: sampleBookingCode });
  record(
    "Tools",
    "get_booking_invoice (POS)",
    invRes.parsed.success === true && Boolean(invRes.parsed.invoice?.invoiceNumber),
    invRes.ms,
    `${invRes.parsed.invoice?.invoiceNumber} total=₹${invRes.parsed.invoice?.totalAmount}`
  );
  const invAnon = await callToolTimed(anonClient, "get_booking_invoice", { bookingCode: sampleBookingCode });
  record(
    "RBAC",
    "get_booking_invoice anonymous blocked",
    invAnon.parsed._isError === true && invAnon.parsed.errorCode === "FORBIDDEN",
    invAnon.ms,
    `errorCode=${invAnon.parsed.errorCode}`
  );

  // 7. manage_payment
  const payRes = await callToolTimed(client, "manage_payment", {
    action: "GET_PAYMENT_INFO",
    bookingCode: sampleBookingCode,
  });
  record(
    "Tools",
    "manage_payment (GET_PAYMENT_INFO)",
    payRes.parsed.success === true && Boolean(payRes.parsed.paymentStatus),
    payRes.ms,
    `status=${payRes.parsed.paymentStatus}, amount=₹${payRes.parsed.totalAmount}`
  );
  const payAnon = await callToolTimed(anonClient, "manage_payment", {
    action: "GET_PAYMENT_INFO",
    bookingCode: sampleBookingCode,
  });
  record(
    "RBAC",
    "manage_payment anonymous blocked",
    payAnon.parsed._isError === true && payAnon.parsed.errorCode === "FORBIDDEN",
    payAnon.ms,
    `errorCode=${payAnon.parsed.errorCode}`
  );

  // 8. manage_operation
  const opDaily = await callToolTimed(client, "manage_operation", { action: "LIST_DAILY" });
  const opAll = await callToolTimed(client, "manage_operation", { action: "ALL" });
  record(
    "Tools",
    "manage_operation (LIST_DAILY + ALL)",
    opDaily.parsed.success === true && opAll.parsed.success === true,
    opDaily.ms + opAll.ms,
    `daily=${opDaily.parsed.totalOperations}, allHistory=${opAll.parsed.totalOperations}`
  );
  const opBadZod = await callToolTimed(client, "manage_operation", { action: "INVALID_ACTION" });
  record(
    "Validation",
    "manage_operation invalid enum",
    opBadZod.parsed._isError === true,
    opBadZod.ms,
    "Zod enum rejected"
  );

  // 9. list_guests
  const gstRes = await callToolTimed(client, "list_guests", {});
  record(
    "Tools",
    "list_guests (POS + 5d NEW field)",
    gstRes.parsed.success === true && Array.isArray(gstRes.parsed.guests),
    gstRes.ms,
    `guests=${gstRes.parsed.totalGuests}, sampleIsNew=${gstRes.parsed.guests?.[0]?.isNew}`
  );
  const gstAnon = await callToolTimed(anonClient, "list_guests", {});
  record(
    "RBAC",
    "list_guests anonymous blocked",
    gstAnon.parsed._isError === true && gstAnon.parsed.errorCode === "FORBIDDEN",
    gstAnon.ms,
    `errorCode=${gstAnon.parsed.errorCode}`
  );

  // 10. list_staff
  const stfRes = await callToolTimed(client, "list_staff", {});
  record(
    "Tools",
    "list_staff (SUPER_ADMIN + 5d NEW)",
    stfRes.parsed.success === true && Array.isArray(stfRes.parsed.staff),
    stfRes.ms,
    `staff=${stfRes.parsed.totalStaff}`
  );
  if (guestConn) {
    const stfGuest = await callToolTimed(guestConn.client, "list_staff", {});
    record(
      "RBAC",
      "list_staff non-SUPER_ADMIN blocked",
      stfGuest.parsed._isError === true && stfGuest.parsed.errorCode === "FORBIDDEN",
      stfGuest.ms,
      `errorCode=${stfGuest.parsed.errorCode}`
    );
  }

  // 11. update_guest_details
  const currentGuestCount = bkOne.parsed.booking?.stay?.guestsCount || 1;
  const ugdRes = await callToolTimed(client, "update_guest_details", {
    action: "UPDATE_GUEST_COUNT",
    bookingCode: sampleBookingCode,
    guestsCount: currentGuestCount,
  });
  record(
    "Tools",
    "update_guest_details (POS)",
    ugdRes.parsed.success === true,
    ugdRes.ms,
    `updated ${sampleBookingCode} count=${currentGuestCount}`
  );
  const ugdMissing = await callToolTimed(client, "update_guest_details", { action: "UPDATE_PROFILE" });
  record(
    "Validation",
    "update_guest_details missing target",
    ugdMissing.parsed._isError === true && ugdMissing.parsed.errorCode === "NOT_FOUND",
    ugdMissing.ms,
    `errorCode=${ugdMissing.parsed.errorCode}`
  );

  // 12. manage_user (LIST + CREATE temp -> isNew=true -> DELETE by phone -> cleanup verified)
  const muList = await callToolTimed(client, "manage_user", { action: "LIST_USERS" });
  record(
    "Tools",
    "manage_user (LIST_USERS)",
    muList.parsed.success === true && Array.isArray(muList.parsed.users),
    muList.ms,
    `users=${muList.parsed.totalUsers}`
  );
  const tempPhone = `+91999${String(Date.now()).slice(-7)}`;
  const tempEmail = `audit_${Date.now()}@nexus-test.local`;
  const muCreate = await callToolTimed(client, "manage_user", {
    action: "CREATE_USER",
    targetEmail: tempEmail,
    newName: "Audit Temp User",
    newRole: "STAFF",
    newDepartment: "FRONT_DESK",
    newPhone: tempPhone,
  });
  record(
    "Tools",
    "manage_user (CREATE_USER + 5d NEW)",
    muCreate.parsed.success === true && muCreate.parsed.user?.isNew === true,
    muCreate.ms,
    `created ${tempEmail}, isNew=${muCreate.parsed.user?.isNew}`
  );
  const muSelfDel = await callToolTimed(client, "manage_user", {
    action: "DELETE_USER",
    targetEmail: superAdminUser.email,
  });
  record(
    "Validation",
    "manage_user self-delete guard",
    muSelfDel.parsed._isError === true && muSelfDel.parsed.errorCode === "FORBIDDEN",
    muSelfDel.ms,
    `errorCode=${muSelfDel.parsed.errorCode}`
  );
  const muDelByPhone = await callToolTimed(client, "manage_user", {
    action: "DELETE_USER",
    targetPhone: tempPhone,
  });
  record(
    "Tools",
    "manage_user (DELETE_USER by phone)",
    muDelByPhone.parsed.success === true && muDelByPhone.parsed.deleted === true && muDelByPhone.parsed.deletedUser?.email === tempEmail,
    muDelByPhone.ms,
    `deleted ${muDelByPhone.parsed.deletedUser?.email} via ${tempPhone}`
  );

  // ---------------------------------------------------------------------------
  // SECTION 4: /dashboard 4-Tool Sequential Sequence
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.yellow("\n[4] /dashboard Sequential 4-Tool Batch Simulation"));
  const dashStart = performance.now();
  const dashSpec: Array<{ name: string; args: Record<string, unknown> }> = [
    { name: "get_hotel_status", args: {} },
    { name: "manage_room", args: { action: "LIST_ROOMS" } },
    { name: "list_bookings", args: {} },
    { name: "manage_operation", args: { action: "LIST_DAILY" } },
  ];
  const dashResults: any[] = [];
  for (const spec of dashSpec) {
    dashResults.push({ name: spec.name, ...(await callToolTimed(client, spec.name, spec.args)) });
  }
  const dashTotalMs = performance.now() - dashStart;
  const dashOk = dashResults.every((r) => r.parsed.success === true);
  record(
    "Dashboard",
    "/dashboard 4-Tool Sequence",
    dashOk,
    dashTotalMs,
    dashResults.map((r) => `${r.name}:${Math.round(r.ms)}ms`).join(" | ")
  );

  // ---------------------------------------------------------------------------
  // SECTION 5: Multi-Tool LLM Agent Prompts (/api/chat)
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.yellow("\n[5] Multi-Tool Natural-Language Prompts (/api/chat)"));

  const multiToolPrompts = [
    {
      label: "Prompt 1 (Executive + Staff + Guests)",
      prompt: "Show executive hotel status, list all staff with task load, and list all registered guests.",
      minTools: 3,
    },
    {
      label: "Prompt 2 (Bookings + Get Booking + Invoice)",
      prompt: `List all bookings, get booking details for ${sampleBookingCode}, and generate the invoice for ${sampleBookingCode}.`,
      minTools: 3,
    },
    {
      label: "Prompt 3 (Rooms Availability + Daily Operations)",
      prompt: "Check available rooms from 2026-12-28 to 2026-12-30 and list daily hotel operations.",
      minTools: 2,
    },
  ];

  for (const mp of multiToolPrompts) {
    const s = performance.now();
    try {
      const chatReq = new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ prompt: mp.prompt }),
      });
      const res = await chatPost(chatReq);
      const json = await res.json();
      const stepCount = Number(json?.toolFlow?.totalSteps || json?.executedTools?.length || 0);
      const passed = res.status === 200 && json?.success === true && stepCount >= mp.minTools;
      record(
        "Multi-Tool",
        mp.label,
        passed,
        performance.now() - s,
        passed
          ? `model=${json.modelUsed}, steps=${stepCount} [${json.selectedTool}]`
          : `HTTP ${res.status} (${json?.error || json?.errorMessage || `steps=${stepCount}`})`
      );
    } catch (err: any) {
      record("Multi-Tool", mp.label, false, performance.now() - s, err?.message || "Failed");
    }
  }

  // ---------------------------------------------------------------------------
  // SECTION 6: Final Console Summary Table
  // ---------------------------------------------------------------------------
  console.log(chalk.bold.cyan("\n\n═══════════════════════ CONSOLIDATED AUDIT TABLE ═══════════════════════"));
  const table = new Table({
    head: [
      chalk.cyan("Category"),
      chalk.cyan("Check / Tool / Prompt"),
      chalk.cyan("Status"),
      chalk.cyan("Time"),
      chalk.cyan("Observed Output"),
    ],
    colWidths: [14, 34, 10, 10, 48],
    wordWrap: true,
  });

  for (const row of rows) {
    table.push([
      row.section,
      row.name,
      row.status === "PASS" ? chalk.green("PASS") : chalk.red("FAIL"),
      `${row.durationMs}ms`,
      row.details,
    ]);
  }
  console.log(table.toString());

  const passedCount = rows.filter((r) => r.status === "PASS").length;
  const failedCount = rows.length - passedCount;
  const totalMs = Math.round(performance.now() - suiteStart);

  console.log(
    `\n${chalk.bold("Summary:")} ${chalk.green(`${passedCount} passed`)} / ${
      failedCount > 0 ? chalk.red(`${failedCount} failed`) : chalk.dim("0 failed")
    } (total ${rows.length} checks in ${totalMs}ms)\n`
  );

  await client.close().catch(() => {});
  await transport.close().catch(() => {});
  await anonClient.close().catch(() => {});
  await anonTransport.close().catch(() => {});
  if (guestConn) {
    await guestConn.client.close().catch(() => {});
    await guestConn.transport.close().catch(() => {});
  }
  await prisma.$disconnect();

  process.exit(failedCount > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error(chalk.red("\nAudit crashed:"), err);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
