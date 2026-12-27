import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import fs from "fs";
import path from "path";
import type { AuthContext } from "../auth";

export interface McpToolSummary {
  name: string;
  description?: string;
}

export interface ToolExecutionStep {
  step: number;
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  errorCode?: string | null;
  summary: string;
  result: Record<string, any>;
}

export interface CandidateModelSpec {
  id: string;
  providerLabel: string;
  tier: string;
  index: number;
  model: LanguageModel;
}

export function readEnvSetting(name: string): string | null {
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return fromEnv;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const pattern = new RegExp(`^${name}=["']?([^"'\\r\\n]+)["']?`, "m");
      const match = content.match(pattern);
      if (match?.[1]?.trim()) return match[1].trim();
    }
  } catch {
    // ignore
  }
  return null;
}

export function logModelTelemetry(model: string, index: number, total: number) {
  const ordinals = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"];
  const ord = ordinals[index - 1] || `${index}th`;
  console.log(
    `🤖 [AI SDK Agent] ${model} (${ord} used, ${index}/${total}) | Remaining: ${Math.max(0, total - index)}`
  );
}

export function isModelSafetyRefusal(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;
  return (
    /(?:^|\b)(?:i['’]?m sorry|sorry|i cannot|i can['’]?t|unable to)\b.{0,45}\b(?:help with that|assist with that|fulfill|comply|do that|provide that|modify)\b/i.test(
      normalized
    ) ||
    normalized === "i’m sorry, but i can’t help with that." ||
    normalized === "i'm sorry, but i can't help with that."
  );
}

export function unwrapMcpCallResult(rawResult: any): { payload: Record<string, any>; isError: boolean } {
  let payload: Record<string, any> | undefined =
    rawResult?.structuredContent && typeof rawResult.structuredContent === "object"
      ? (rawResult.structuredContent as Record<string, any>)
      : undefined;

  if (!payload && Array.isArray(rawResult?.content)) {
    const firstText = rawResult.content.find((c: any) => c.type === "text") as
      | { type: "text"; text: string }
      | undefined;
    if (firstText?.text) {
      try {
        payload = JSON.parse(firstText.text);
      } catch {
        payload = { success: !rawResult.isError, message: firstText.text };
      }
    }
  }

  const resolvedPayload: Record<string, any> =
    payload ||
    (rawResult && typeof rawResult === "object" && !Array.isArray(rawResult)
      ? { success: !rawResult.isError, ...rawResult }
      : { success: !rawResult?.isError });

  const isError = Boolean(rawResult?.isError || resolvedPayload.success === false);
  return { payload: resolvedPayload, isError };
}

export function formatToolStepSummary(
  toolName: string,
  parsedJson: Record<string, any>,
  isToolError: boolean
): string {
  if (isToolError) {
    return `[${parsedJson.errorCode || "ACTION_FAILED"}]: ${parsedJson.message || "Tool returned an error."}`;
  }
  switch (toolName) {
    case "get_hotel_status":
      return `Hotel Summary (${parsedJson.date}): Occupancy ${parsedJson.summary?.occupancyRate} (${parsedJson.summary?.occupiedRooms}/${parsedJson.summary?.totalRooms} rooms occupied), Check-ins today: ${parsedJson.todayActivity?.expectedCheckIns}, Collected: ${parsedJson.financialSummary?.collectedPaid}.`;
    case "list_bookings":
      return `Found ${parsedJson.totalFound ?? parsedJson.bookings?.length ?? 0} bookings${parsedJson.bookings?.length
        ? `: ${parsedJson.bookings
          .slice(0, 5)
          .map((b: any) => `${b.bookingCode} (${b.guest}, Room ${b.roomNumber}, ${b.status})`)
          .join("; ")}`
        : "."
        }`;
    case "get_booking": {
      if (!parsedJson.booking) return "Booking retrieved.";
      const rawTotal = parsedJson.booking.totalAmount;
      const formattedTotal =
        typeof rawTotal === "string" && rawTotal.startsWith("₹") ? rawTotal : `₹${rawTotal}`;
      return `Booking ${parsedJson.booking.bookingCode}: ${parsedJson.booking.guest?.name} in Room ${parsedJson.booking.room?.roomNumber} (${parsedJson.booking.room?.type}), Status: ${parsedJson.booking.status}, Payment: ${parsedJson.booking.paymentStatus}, Total: ${formattedTotal}.`;
    }
    case "manage_booking":
      return `${parsedJson.message || "Booking updated."} ${parsedJson.booking?.bookingCode ? `(${parsedJson.booking.bookingCode})` : ""}`.trim();
    case "manage_operation":
      return (
        parsedJson.message ||
        `Loaded ${parsedJson.totalOperations ?? parsedJson.operations?.length ?? 0} ${
          parsedJson.scope === "ALL_HISTORY" ? "total historical" : "daily"
        } operation(s).`
      );
    case "list_guests":
      return `Retrieved ${parsedJson.totalGuests ?? parsedJson.guests?.length ?? 0} guest(s) with stay details.`;
    case "list_staff":
      return `Loaded ${parsedJson.totalStaff ?? parsedJson.staff?.length ?? 0} staff member(s) & task metrics.`;
    case "manage_user":
      return parsedJson.message || `Retrieved ${parsedJson.totalUsers ?? parsedJson.users?.length ?? 0} users.`;
    case "manage_payment":
      return `Payment Record Updated: ${parsedJson.message}`;
    case "update_guest_details":
      return `Guest Record Updated: ${parsedJson.message}`;
    case "manage_room":
      return (
        parsedJson.message ||
        (typeof parsedJson.totalAvailable === "number"
          ? `Found ${parsedJson.totalAvailable} available room(s) from ${parsedJson.checkInDate} to ${parsedJson.checkOutDate}.`
          : `Loaded ${parsedJson.totalRooms ?? parsedJson.rooms?.length ?? 0} rooms.`)
      );
    case "get_booking_invoice": {
      const inv = parsedJson.invoice;
      return inv
        ? `Invoice ${inv.invoiceNumber}: ${inv.nights} night(s) in Room ${inv.roomNumber} (${inv.roomType}) @ ₹${inv.ratePerNight}/night. Total ₹${inv.totalAmount} · ${inv.paymentStatus} · Balance Due: ₹${inv.balanceDue}.`
        : "Invoice generated.";
    }
    default:
      return parsedJson.message || "Operation completed.";
  }
}

export function formatChainFlowReply(steps: ToolExecutionStep[], naturalReply?: string): string {
  if (steps.length <= 1) {
    return naturalReply?.trim() || steps[0]?.summary || "Operation completed successfully.";
  }
  const header = `MCP Flow Executed (${steps.length} steps: ${steps.map((s) => s.name).join(" -> ")}):`;
  const lines = steps.map(
    (s) => `Step ${s.step} [${s.name}${s.isError ? " - ERROR" : ""}]: ${s.summary}`
  );
  if (naturalReply?.trim()) {
    return `${header}\n${lines.join("\n")}\n\nSummary: ${naturalReply.trim()}`;
  }
  return `${header}\n${lines.join("\n")}`;
}

export function compactStepMessagesForLlm({
  stepNumber,
  messages,
}: {
  stepNumber: number;
  messages: any[];
}): { messages: any[] } | undefined {
  if (stepNumber === 0) return undefined;

  const compacted = messages.map((msg) => {
    if (msg?.role !== "tool" || !Array.isArray(msg.content)) return msg;
    return {
      ...msg,
      content: msg.content.map((part: any) => {
        if (part?.type !== "tool-result") return part;
        const { payload, isError } = unwrapMcpCallResult(part.output);
        const summary = formatToolStepSummary(part.toolName || "tool", payload, isError);
        const compactObj = {
          success: !isError,
          ...(payload.errorCode ? { errorCode: payload.errorCode } : {}),
          ...(payload.booking?.bookingCode ? { bookingCode: payload.booking.bookingCode } : {}),
          ...(payload.invoice?.bookingCode ? { bookingCode: payload.invoice.bookingCode } : {}),
          ...(Array.isArray(payload.bookings) && payload.bookings[0]?.bookingCode
            ? { firstBookingCode: payload.bookings[0].bookingCode }
            : {}),
          summary,
        };
        const rawStr = JSON.stringify(part.output);
        if (rawStr.length <= 450) return part;
        return {
          ...part,
          output: {
            type: "json",
            value: compactObj,
          },
        };
      }),
    };
  });

  return { messages: compacted };
}

export function buildSystemPrompt(auth: AuthContext, availableTools: McpToolSummary[]): string {
  return `Hotel Operations AI (MCP).
Session: Name=${JSON.stringify(auth.name || null)}, Email=${JSON.stringify(auth.email || null)}, Role="${auth.role}", Authenticated=${auth.authenticated}. Tools=${availableTools.length}.
Rules:
1. NEVER preface or state the user's name, email, or role (e.g. "You are ..., a ...") in responses unless explicitly asked "who am I".
2. Enforce server-side RBAC through the MCP server. Execute requested lookups/updates only via MCP tools.
3. Multi-tool: When a prompt asks for multiple independent tasks/steps (e.g. numbered lists or "and"/"phir"/"aur"), invoke ALL independent MCP tools together in parallel in Step 1 whenever possible, and chain any dependent follow-ups next.
4. Reply concisely in 1-2 plain sentences (no Markdown tables or \`**\`), matching English or Hinglish.`;
}

export function countRequestedSteps(prompt: string): number {
  const parts = prompt
    .split(/\r?\n+|->|=>|;|\b(?:and then|after that|followed by|uske baad|iske baad|phir|fir|then)\b|(?:^|\s)\d+\s*[.)]/gi)
    .map((p) => p.trim())
    .filter(Boolean);
  return Math.max(1, parts.length);
}

export function buildModelCandidates(): CandidateModelSpec[] {
  const candidates: CandidateModelSpec[] = [];
  const groqApiKey = readEnvSetting("GROQ_API_KEY");
  const geminiApiKey = readEnvSetting("GEMINI_API_KEY");
  const openRouterApiKey = readEnvSetting("OPENROUTER_API_KEY");
  const preferredOrModel = readEnvSetting("QWEN_MODEL");

  if (geminiApiKey) {
    const googleProvider = createGoogleGenerativeAI({ apiKey: geminiApiKey });
    candidates.push(
      {
        id: "gemini-3.1-flash-lite",
        providerLabel: "Google Gemini",
        tier: "Gemini 3.1 Flash-Lite",
        index: candidates.length + 1,
        model: googleProvider("gemini-3.1-flash-lite"),
      },
      {
        id: "gemini-flash-latest",
        providerLabel: "Google Gemini",
        tier: "Gemini Flash Latest",
        index: candidates.length + 2,
        model: googleProvider("gemini-flash-latest"),
      },
      {
        id: "gemini-3.5-flash-lite",
        providerLabel: "Google Gemini",
        tier: "Gemini 3.5 Flash-Lite",
        index: candidates.length + 3,
        model: googleProvider("gemini-3.5-flash-lite"),
      }
    );
  }

  if (groqApiKey) {
    const groqProvider = createGroq({ apiKey: groqApiKey });
    candidates.push(
      {
        id: "qwen/qwen3.8-27b",
        providerLabel: "Groq LPU",
        tier: "Qwen 3.8 27B Parallel Tool Caller (~1.5s)",
        index: candidates.length + 1,
        model: groqProvider("qwen/qwen3.8-27b"),
      },
      {
        id: "openai/gpt-oss-120b",
        providerLabel: "Groq LPU",
        tier: "GPT-OSS 120B Multi-Step (~3.3s)",
        index: candidates.length + 2,
        model: groqProvider("openai/gpt-oss-120b"),
      },
      {
        id: "openai/gpt-oss-20b",
        providerLabel: "Groq LPU",
        tier: "Fast Tool-Caller LPU (~600ms)",
        index: candidates.length + 3,
        model: groqProvider("openai/gpt-oss-20b"),
      }
    );
  }

  if (openRouterApiKey) {
    const openRouter = createOpenAICompatible({
      name: "openrouter",
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: openRouterApiKey,
      headers: {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "Hotel Management MCP Server",
      },
    });
    const orModels = [
      ...(preferredOrModel && preferredOrModel !== "qwen/qwen3.8-27b:free"
        ? [{ id: preferredOrModel, tier: "Configured OpenRouter" }]
        : []),
      { id: "nvidia/nemotron-3.5-lightning:free", tier: "Nemotron 3.5 Lightning Free (~5.5s)" },
      { id: "openrouter/free", tier: "OpenRouter Free Auto-Router" },
    ].filter((v, i, a) => a.findIndex((t) => t.id === v.id) === i);

    for (const m of orModels) {
      candidates.push({
        id: m.id,
        providerLabel: "OpenRouter",
        tier: m.tier,
        index: candidates.length + 1,
        model: openRouter.chatModel(m.id),
      });
    }
  }

  return candidates;
}
