import "dotenv/config";
import { confirm, input, password, select } from "@inquirer/prompts";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { generateText, stepCountIs, type ModelMessage } from "ai";
import { Department, Role } from "@prisma/client";
import boxen from "boxen";
import chalk from "chalk";
import Table from "cli-table3";
import figlet from "figlet";
import gradient from "gradient-string";
import ora from "ora";
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
  type AuthContext,
} from "../auth";
import { prisma } from "../db";
import { createHotelMcpServer } from "../mcp/server";
import {
  buildModelCandidates,
  buildSystemPrompt,
  compactStepMessagesForLlm,
  countRequestedSteps,
  formatToolStepSummary,
  isModelSafetyRefusal,
  unwrapMcpCallResult,
  type McpToolSummary,
  type ToolExecutionStep,
} from "../lib/aiMcpAgent";

// Neon hacker gradient matching Green -> Lime -> Orange -> Red
const logoGradient = gradient(["#00ff00", "#aaff00", "#ff9900", "#ff2200"]);

interface SlashToolDef {
  command: string;
  mcpTool: string;
  description: string;
}

const SLASH_TOOLS: SlashToolDef[] = [
  { command: "/allrooms", mcpTool: "manage_room", description: "List all hotel rooms & live status" },
  { command: "/availablerooms", mcpTool: "manage_room", description: "Check available rooms for check-in/out dates" },
  { command: "/managerooms", mcpTool: "manage_room", description: "Create or update room rate, type & status" },
  { command: "/allbookings", mcpTool: "list_bookings", description: "List bookings (scoped to your role)" },
  { command: "/getbooking", mcpTool: "get_booking", description: "Inspect full details for a booking code" },
  { command: "/managebooking", mcpTool: "manage_booking", description: "Create, check-in, check-out, modify or cancel booking" },
  { command: "/invoice", mcpTool: "get_booking_invoice", description: "Generate checkout invoice / folio for a booking" },
  { command: "/operations", mcpTool: "manage_operation", description: "View daily housekeeping & maintenance tasks" },
  { command: "/manageops", mcpTool: "manage_operation", description: "Assign, update or delete an operational task" },
  { command: "/payments", mcpTool: "manage_payment", description: "Inspect, record, settle or refund booking payment" },
  { command: "/guestdetails", mcpTool: "update_guest_details", description: "Update guest info or log special request" },
  { command: "/users", mcpTool: "manage_user", description: "List registered hotel users & roles" },
  { command: "/manageusers", mcpTool: "manage_user", description: "Create or update user roles & departments" },
  { command: "/dashboard", mcpTool: "get_hotel_status", description: "Executive occupancy & financial dashboard" },
];

function formatRoleTag(role: Role): string {
  switch (role) {
    case Role.SUPER_ADMIN:
      return chalk.bgRedBright.black.bold(` ${role} `);
    case Role.ADMIN:
      return chalk.bgHex("#ff9900").black.bold(` ${role} `);
    case Role.STAFF:
      return chalk.bgYellow.black.bold(` ${role} `);
    case Role.GUEST:
    default:
      return chalk.bgGreen.black.bold(` ${role} `);
  }
}

function renderHackerLogo() {
  let asciiArt: string;
  try {
    asciiArt = figlet.textSync("HOTEL-MCP", { font: "ANSI Shadow" });
  } catch {
    asciiArt = figlet.textSync("HOTEL-MCP");
  }

  console.log("");
  console.log(logoGradient.multiline(asciiArt.trimEnd()));
  console.log(chalk.hex("#aaff00")("  ◈ Hotel Management MCP Terminal ◈\n"));
}

function renderSessionHeader(auth: AuthContext) {
  const card = [
    `${chalk.hex("#aaff00").bold("Name ")}  ${chalk.bold.whiteBright(auth.name || "null")}`,
    `${chalk.hex("#aaff00").bold("Email")}  ${chalk.white(auth.email || "null")}`,
    `${chalk.hex("#aaff00").bold("Role ")}  ${formatRoleTag(auth.role)}`,
  ].join("\n");

  console.log(
    boxen(card, {
      padding: { top: 0, bottom: 0, left: 2, right: 2 },
      borderStyle: "round",
      borderColor: "green",
    })
  );
  console.log(
    chalk.dim("  Type any message to chat, or ") +
      chalk.hex("#ffaa00")("/tools") +
      chalk.dim(" for commands · ") +
      chalk.dim("/clear · /logout · /exit\n")
  );
}

function renderAssistantText(text: string) {
  const lines = text.trim().split(/\r?\n/);
  console.log("");
  for (const line of lines) {
    console.log(`  ${chalk.hex("#00ff66")("┃")} ${chalk.whiteBright(line)}`);
  }
  console.log("");
}

function renderCliDataTable(payload: Record<string, any>) {
  if (!payload || typeof payload !== "object") return;

  const makeTable = (head: string[]) =>
    new Table({
      head: head.map((h) => chalk.hex("#aaff00").bold(h)),
      style: { border: ["gray"], head: [] },
    });

  if (Array.isArray(payload.bookings) && payload.bookings.length > 0) {
    const t = makeTable(["Code", "Guest", "Room", "Check-In", "Check-Out", "Status", "Payment", "Amount"]);
    for (const b of payload.bookings) {
      t.push([
        chalk.bold.white(b.bookingCode || "null"),
        b.guest || "null",
        `${b.roomNumber || "null"} (${b.roomType || "null"})`,
        b.checkIn || "null",
        b.checkOut || "null",
        b.status || "null",
        b.payment || b.paymentStatus || "null",
        b.amount || "null",
      ]);
    }
    console.log(t.toString());
    return;
  }

  if (Array.isArray(payload.rooms) && payload.rooms.length > 0) {
    const t = makeTable(["Room #", "Floor", "Type", "Status", "Rate / Night"]);
    for (const r of payload.rooms) {
      t.push([
        chalk.bold.white(r.roomNumber || "null"),
        String(r.floor ?? "null"),
        r.type || "null",
        r.status || "null",
        `₹${r.pricePerNight ?? "null"}`,
      ]);
    }
    console.log(t.toString());
    return;
  }

  if (Array.isArray(payload.operations) && payload.operations.length > 0) {
    const t = makeTable(["Room", "Dept", "Staff", "Task", "Status", "Priority", "Blocker"]);
    for (const op of payload.operations) {
      t.push([
        op.roomNumber || "null",
        op.department || "null",
        op.assignedStaff || "null",
        op.todayTask || "null",
        op.status || "null",
        op.priority || "null",
        op.issue || "null",
      ]);
    }
    console.log(t.toString());
    return;
  }

  if (Array.isArray(payload.users) && payload.users.length > 0) {
    const t = makeTable(["Name", "Email", "Role", "Department", "Phone"]);
    for (const u of payload.users) {
      t.push([
        u.name || "null",
        u.email || "null",
        u.role || "null",
        u.department || "null",
        u.phone || "null",
      ]);
    }
    console.log(t.toString());
    return;
  }

  if (payload.invoice && typeof payload.invoice === "object") {
    const inv = payload.invoice;
    const t = makeTable(["Invoice #", "Booking", "Guest", "Room", "Nights", "Total", "Status", "Balance"]);
    t.push([
      inv.invoiceNumber || "null",
      inv.bookingCode || "null",
      inv.guestName || "null",
      `${inv.roomNumber || "null"} (${inv.roomType || "null"})`,
      String(inv.nights ?? "null"),
      `₹${inv.totalAmount ?? "null"}`,
      inv.paymentStatus || "null",
      `₹${inv.balanceDue ?? "null"}`,
    ]);
    console.log(t.toString());
    return;
  }

  if (payload.booking && typeof payload.booking === "object") {
    const b = payload.booking;
    const t = makeTable(["Code", "Guest", "Email", "Room", "Check-In", "Check-Out", "Status", "Payment", "Total"]);
    t.push([
      b.bookingCode || "null",
      b.guest?.name || "null",
      b.guest?.email || "null",
      `${b.room?.roomNumber || "null"} (${b.room?.type || "null"})`,
      b.stay?.checkInDate || "null",
      b.stay?.checkOutDate || "null",
      b.status || "null",
      b.paymentStatus || "null",
      b.totalAmount || "null",
    ]);
    console.log(t.toString());
    return;
  }

  if (payload.summary && typeof payload.summary === "object") {
    const s = payload.summary;
    const f = payload.financialSummary || {};
    const t = makeTable(["Occupancy", "Occupied", "Available", "Cleaning", "Maint.", "Collected", "Pending"]);
    t.push([
      s.occupancyRate || "null",
      String(s.occupiedRooms ?? "null"),
      String(s.availableRooms ?? "null"),
      String(s.roomsInCleaning ?? "null"),
      String(s.roomsInMaintenance ?? "null"),
      f.collectedPaid || "null",
      f.pendingCollection || "null",
    ]);
    console.log(t.toString());
  }
}

function renderToolsDirectory() {
  const table = new Table({
    head: [
      chalk.hex("#00ff66").bold("Command"),
      chalk.hex("#ffaa00").bold("MCP Tool"),
      chalk.white.bold("Description"),
    ],
    colWidths: [18, 22, 50],
    wordWrap: true,
    style: { border: ["gray"], head: [] },
  });

  for (const item of SLASH_TOOLS) {
    table.push([
      chalk.hex("#aaff00").bold(item.command),
      chalk.hex("#ff9900")(item.mcpTool),
      chalk.white(item.description),
    ]);
  }

  console.log("");
  console.log(table.toString());
  console.log(
    chalk.dim("  Session commands: ") +
      chalk.hex("#00ff66")("/whoami  /clear  /logout  /exit\n")
  );
}

async function authenticateCliOperator(): Promise<AuthContext | null> {
  while (true) {
    const wantsLogin = await confirm({
      message: chalk.hex("#aaff00")("Do you want to login?"),
      default: true,
    });

    if (!wantsLogin) {
      const wantsRegister = await confirm({
        message: chalk.hex("#ffaa00")("Create a new account instead?"),
        default: false,
      });

      if (!wantsRegister) {
        return null;
      }

      try {
        const totalUsers = await prisma.user.count();
        const fullName = await input({
          message: chalk.hex("#aaff00")("Full Name:"),
          validate: (v) => (v.trim().length >= 2 ? true : "Enter at least 2 characters"),
        });

        const emailRaw = await input({
          message: chalk.hex("#aaff00")("Email:"),
          validate: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? true : "Valid email required"),
        });
        const email = emailRaw.trim().toLowerCase();

        const plainPass = await password({
          message: chalk.hex("#aaff00")("Password (min 6 chars):"),
          mask: "*",
          validate: (v) => (v.length >= 6 ? true : "Password must be at least 6 characters"),
        });

        let assignedRole: Role = Role.GUEST;
        let assignedDept: Department | null = null;
        if (totalUsers === 0) {
          assignedRole = await select({
            message: chalk.hex("#ffaa00")("First account role:"),
            choices: [
              { name: "SUPER_ADMIN", value: Role.SUPER_ADMIN },
              { name: "GUEST", value: Role.GUEST },
            ],
          });
          if (assignedRole === Role.SUPER_ADMIN) {
            assignedDept = Department.MANAGEMENT;
          }
        }

        const spinner = ora({ text: chalk.hex("#aaff00")("Processing registration..."), color: "yellow" }).start();
        const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (existing) {
          spinner.fail(chalk.redBright("An account with this email already exists."));
          continue;
        }

        const created = await prisma.user.create({
          data: {
            name: fullName.trim(),
            email,
            passwordHash: hashPassword(plainPass),
            role: assignedRole,
            department: assignedDept,
            phone: null,
          },
          select: { id: true, name: true, email: true, role: true, department: true },
        });

        const token = createSessionToken({
          id: created.id,
          email: created.email,
          role: created.role,
          name: created.name,
        });
        if (!verifySessionToken(token)) {
          spinner.fail(chalk.redBright("Session token check failed. Verify JWT_SECRET."));
          continue;
        }

        spinner.stop();
        return {
          userId: created.id,
          name: created.name,
          email: created.email,
          role: created.role,
          department: created.department || null,
          authenticated: true,
        };
      } catch (err: any) {
        console.error(chalk.redBright(`✖ ${err?.message || "Registration failed"}`));
        continue;
      }
    }

    // Login: Email -> Masked Password -> Spinner -> Output-only authenticated session
    try {
      const emailRaw = await input({
        message: chalk.hex("#aaff00")("Email:"),
        validate: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? true : "Valid email required"),
      });
      const email = emailRaw.trim().toLowerCase();

      const plainPass = await password({
        message: chalk.hex("#aaff00")("Password:"),
        mask: "*",
        validate: (v) => (v.length > 0 ? true : "Password is required"),
      });

      const spinner = ora({ text: chalk.hex("#aaff00")("Authenticating..."), color: "green" }).start();

      const user = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          name: true,
          email: true,
          passwordHash: true,
          role: true,
          department: true,
        },
      });

      if (!user || !user.passwordHash || !verifyPassword(plainPass, user.passwordHash)) {
        spinner.fail(chalk.redBright("Invalid email or password."));
        continue;
      }

      const token = createSessionToken({
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      });
      if (!verifySessionToken(token)) {
        spinner.fail(chalk.redBright("Session verification failed. Check JWT_SECRET."));
        continue;
      }

      spinner.stop();
      return {
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department || null,
        authenticated: true,
      };
    } catch (err: any) {
      console.error(chalk.redBright(`✖ ${err?.message || "Login failed"}`));
    }
  }
}

async function callDirectMcpSlashTool(
  mcpClient: MCPClient,
  toolName: string,
  args: Record<string, unknown>,
  label: string
) {
  const spinner = ora({ text: chalk.hex("#aaff00")(`Fetching ${label}...`), color: "green" }).start();
  try {
    const raw = await mcpClient.callTool({ name: toolName, arguments: args });
    const { payload, isError } = unwrapMcpCallResult(raw);
    if (isError) {
      spinner.fail(chalk.redBright(payload.message || "Action failed."));
      return;
    }
    spinner.stop();
    renderCliDataTable(payload);
    const summary = formatToolStepSummary(toolName, payload, false);
    if (summary) renderAssistantText(summary);
  } catch (err: any) {
    spinner.fail(chalk.redBright(err?.message || "MCP tool execution failed."));
  }
}

async function handleSlashToolShortcut(
  rawInput: string,
  mcpClient: MCPClient
): Promise<"handled" | { reroutePrompt: string } | "not_slash"> {
  if (!rawInput.startsWith("/")) return "not_slash";

  const [cmdRaw, ...rest] = rawInput.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const argText = rest.join(" ").trim();

  switch (cmd) {
    case "/allrooms":
      await callDirectMcpSlashTool(mcpClient, "manage_room", { action: "LIST_ROOMS" }, "all rooms");
      return "handled";

    case "/availablerooms": {
      const dates = argText.match(/\d{4}-\d{2}-\d{2}/g);
      const checkInDate =
        dates?.[0] ||
        (await input({
          message: chalk.hex("#aaff00")("Check-in date (YYYY-MM-DD):"),
          validate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? true : "Use YYYY-MM-DD"),
        })).trim();
      const checkOutDate =
        dates?.[1] ||
        (await input({
          message: chalk.hex("#aaff00")("Check-out date (YYYY-MM-DD):"),
          validate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? true : "Use YYYY-MM-DD"),
        })).trim();
      await callDirectMcpSlashTool(
        mcpClient,
        "manage_room",
        { action: "CHECK_AVAILABILITY", checkInDate, checkOutDate },
        "available rooms"
      );
      return "handled";
    }

    case "/managerooms":
      if (argText) return { reroutePrompt: `Use manage_room tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("What room action do you want to perform?") }) };

    case "/allbookings":
      await callDirectMcpSlashTool(mcpClient, "list_bookings", {}, "bookings");
      return "handled";

    case "/getbooking": {
      const code =
        argText ||
        (await input({
          message: chalk.hex("#aaff00")("Booking code:"),
          validate: (v) => (v.trim().length > 0 ? true : "Booking code is required"),
        }));
      await callDirectMcpSlashTool(
        mcpClient,
        "get_booking",
        { bookingCode: code.trim().toUpperCase() },
        `booking ${code.trim().toUpperCase()}`
      );
      return "handled";
    }

    case "/managebooking":
      if (argText) return { reroutePrompt: `Use manage_booking tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("Describe the booking change or creation:") }) };

    case "/invoice": {
      const code =
        argText ||
        (await input({
          message: chalk.hex("#aaff00")("Booking code for invoice:"),
          validate: (v) => (v.trim().length > 0 ? true : "Booking code is required"),
        }));
      await callDirectMcpSlashTool(
        mcpClient,
        "get_booking_invoice",
        { bookingCode: code.trim().toUpperCase() },
        `invoice ${code.trim().toUpperCase()}`
      );
      return "handled";
    }

    case "/operations":
      await callDirectMcpSlashTool(mcpClient, "manage_operation", { action: "LIST_DAILY" }, "daily operations");
      return "handled";

    case "/manageops":
      if (argText) return { reroutePrompt: `Use manage_operation tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("Describe the operation task action:") }) };

    case "/payments":
      if (argText) return { reroutePrompt: `Use manage_payment tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("Describe the payment/refund action:") }) };

    case "/guestdetails":
      if (argText) return { reroutePrompt: `Use update_guest_details tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("Describe guest profile or special request:") }) };

    case "/users":
      await callDirectMcpSlashTool(mcpClient, "manage_user", { action: "LIST_USERS" }, "users");
      return "handled";

    case "/manageusers":
      if (argText) return { reroutePrompt: `Use manage_user tool for: ${argText}` };
      return { reroutePrompt: await input({ message: chalk.hex("#ffaa00")("Describe user creation or update:") }) };

    case "/dashboard":
      await callDirectMcpSlashTool(mcpClient, "get_hotel_status", {}, "dashboard");
      return "handled";

    default:
      console.log(chalk.yellow(`Unknown command '${cmd}'. Type /tools to see available commands.`));
      return "handled";
  }
}

async function runCliAgentTurn(params: {
  prompt: string;
  history: ModelMessage[];
  auth: AuthContext;
  aiTools: Record<string, any>;
  toolSummaries: McpToolSummary[];
}): Promise<{ updatedHistory: ModelMessage[] }> {
  const { prompt, history, auth, aiTools, toolSummaries } = params;
  const candidates = buildModelCandidates();
  if (candidates.length === 0) {
    console.log(
      chalk.redBright("✖ No cloud AI keys configured (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY).")
    );
    return { updatedHistory: history };
  }

  const systemPrompt = buildSystemPrompt(auth, toolSummaries);
  const compactHistory = history.slice(-6);
  const baseMessages: ModelMessage[] = [...compactHistory, { role: "user", content: prompt }];
  const expectedStepCount = countRequestedSteps(prompt);

  const spinner = ora({ text: chalk.hex("#aaff00")("Processing..."), color: "green" }).start();

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];

    try {
      let result = await generateText({
        model: candidate.model,
        system: systemPrompt,
        messages: baseMessages,
        tools: aiTools,
        prepareStep: compactStepMessagesForLlm as any,
        stopWhen: stepCountIs(10),
        maxOutputTokens: 512,
        temperature: 0.2,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(candidate.providerLabel === "Google Gemini" ? 6500 : 11000),
      });

      let rawToolResults = result.steps.flatMap((s) => s.toolResults || []);
      if (
        expectedStepCount > 1 &&
        rawToolResults.length > 0 &&
        rawToolResults.length < expectedStepCount &&
        !rawToolResults.some((tr) => unwrapMcpCallResult(tr.output).payload.errorCode === "FORBIDDEN")
      ) {
        result = await generateText({
          model: candidate.model,
          system: systemPrompt,
          messages: [
            ...baseMessages,
            ...(result.response.messages as ModelMessage[]),
            {
              role: "user",
              content: `You ran ${rawToolResults.length} tool(s), which appears fewer than the ${expectedStepCount} requested parts. Execute any remaining requested MCP tools now before replying.`,
            },
          ],
          tools: aiTools,
          stopWhen: stepCountIs(8),
          maxOutputTokens: 512,
          temperature: 0.2,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(6500),
        });
        rawToolResults = [...rawToolResults, ...result.steps.flatMap((s) => s.toolResults || [])];
      }

      const executedTools: ToolExecutionStep[] = rawToolResults.map((tr, idx) => {
        const { payload, isError } = unwrapMcpCallResult(tr.output);
        return {
          step: idx + 1,
          name: tr.toolName,
          args: tr.input && typeof tr.input === "object" ? (tr.input as Record<string, unknown>) : {},
          isError,
          errorCode: payload.errorCode || null,
          summary: formatToolStepSummary(tr.toolName, payload, isError),
          result: payload,
        };
      });

      const finalText = result.text?.trim() || "";
      if (executedTools.length === 0 && isModelSafetyRefusal(finalText)) {
        continue;
      }

      spinner.stop();

      // Output-based display: clean tables for structured results + crisp assistant reply
      for (const step of executedTools) {
        if (step.isError) {
          console.log(chalk.redBright(`  ✖ ${step.name}: ${step.summary}`));
        } else {
          renderCliDataTable(step.result);
        }
      }

      const cleanOutput =
        finalText ||
        executedTools.map((s) => s.summary).filter(Boolean).join("\n") ||
        "Done.";
      renderAssistantText(cleanOutput);

      const nextHistory: ModelMessage[] = [
        ...compactHistory,
        { role: "user", content: prompt },
        { role: "assistant", content: cleanOutput.slice(0, 350) },
      ];
      return { updatedHistory: nextHistory };
    } catch {
      // Try next configured model silently for clean UI
    }
  }

  spinner.fail(chalk.redBright("Unable to reach AI providers right now."));
  return { updatedHistory: history };
}

async function main() {
  if (process.argv.includes("--banner")) {
    renderHackerLogo();
    return;
  }

  renderHackerLogo();

  while (true) {
    const auth = await authenticateCliOperator();
    if (!auth) {
      console.log(chalk.dim("\nSession closed."));
      break;
    }

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcpServer = createHotelMcpServer(auth);
    await mcpServer.connect(serverTransport);

    const mcpClient: MCPClient = await createMCPClient({
      transport: clientTransport as any,
      name: "hotel-cli-mcp-client",
      version: "1.0.0",
    });

    try {
      const [listResult, aiTools] = await Promise.all([mcpClient.listTools(), mcpClient.tools()]);
      const toolSummaries: McpToolSummary[] = listResult.tools.map((t) => ({
        name: t.name,
        description: t.description,
      }));

      console.clear();
      renderHackerLogo();
      renderSessionHeader(auth);

      let history: ModelMessage[] = [];
      let shouldExitProgram = false;

      while (true) {
        const promptInput = await input({
          message: chalk.hex("#aaff00")("❯"),
        });

        const trimmed = promptInput.trim();
        if (!trimmed) continue;

        if (trimmed === "/exit" || trimmed === "/quit") {
          shouldExitProgram = true;
          break;
        }
        if (trimmed === "/logout") {
          console.clear();
          renderHackerLogo();
          break;
        }
        if (trimmed === "/clear") {
          console.clear();
          renderHackerLogo();
          renderSessionHeader(auth);
          continue;
        }
        if (trimmed === "/whoami") {
          renderSessionHeader(auth);
          continue;
        }
        if (trimmed === "/tools" || trimmed === "/help") {
          renderToolsDirectory();
          continue;
        }

        const slashOutcome = await handleSlashToolShortcut(trimmed, mcpClient);
        if (slashOutcome === "handled") {
          continue;
        }

        const effectivePrompt =
          typeof slashOutcome === "object" ? slashOutcome.reroutePrompt : trimmed;
        if (!effectivePrompt.trim()) continue;

        const res = await runCliAgentTurn({
          prompt: effectivePrompt,
          history,
          auth,
          aiTools,
          toolSummaries,
        });
        history = res.updatedHistory;
      }

      if (shouldExitProgram) {
        console.log(chalk.dim("\nSession closed."));
        break;
      }
    } finally {
      await mcpClient.close().catch(() => {});
      await mcpServer.close().catch(() => {});
    }
  }
}

main()
  .catch((err) => {
    console.error(chalk.redBright("CLI Error:"), err?.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
