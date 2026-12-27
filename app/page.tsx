"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  getToolOrDynamicToolName,
  isToolUIPart,
  type UIMessage,
} from "ai";
import {
  clearMcpWireHistory,
  mcpCallTool,
  mcpCallToolsBatch,
  mcpGetServerSnapshot,
  recordMcpWireEvent,
  resetMcpBrowserClient,
  subscribeMcpWireLog,
  type McpServerSnapshot,
  type McpWireLogEntry,
} from "@/lib/mcpBrowserClient";
import { McpChatDataTable } from "@/components/McpChatDataTable";
import { McpLoadingIndicator, type LoadingTaskItem, type McpLoadingData } from "@/components/McpLoadingIndicator";
import { McpToolCard } from "@/components/McpToolCard";
import { SlashToolUiForm } from "@/components/SlashToolUiForm";

type AuthStage =
  | "checking"
  | "ask_login"
  | "ask_register"
  | "login_email"
  | "login_password"
  | "register_name"
  | "register_email"
  | "register_password"
  | "processing"
  | "authenticated";

interface VerifiedUser {
  id: string | null;
  name: string | null;
  email: string | null;
  role: string;
  department: string | null;
}

interface SlashToolItem {
  command: string;
  mcpTool: string;
  description: string;
  section: "Rooms & Inventory" | "Bookings, Invoices & Payments" | "Operations, Guests & Admin";
  needsParam?: "bookingCode" | "dateRange" | "freeText";
  superAdminOnly?: boolean;
}

const SLASH_TOOLS: SlashToolItem[] = [
  { command: "/allrooms", mcpTool: "manage_room", section: "Rooms & Inventory", description: "List all hotel rooms & live status" },
  { command: "/availablerooms", mcpTool: "manage_room", section: "Rooms & Inventory", description: "Check free rooms for check-in/out dates", needsParam: "dateRange" },
  { command: "/managerooms", mcpTool: "manage_room", section: "Rooms & Inventory", description: "Create or update room rate, type & status", needsParam: "freeText" },
  { command: "/allbookings", mcpTool: "list_bookings", section: "Bookings, Invoices & Payments", description: "List bookings scoped to your role" },
  { command: "/getbooking", mcpTool: "get_booking", section: "Bookings, Invoices & Payments", description: "Inspect details for a booking code", needsParam: "bookingCode" },
  { command: "/managebooking", mcpTool: "manage_booking", section: "Bookings, Invoices & Payments", description: "Create, check-in, check-out, modify or cancel booking", needsParam: "freeText" },
  { command: "/invoice", mcpTool: "get_booking_invoice", section: "Bookings, Invoices & Payments", description: "Generate checkout invoice / folio", needsParam: "bookingCode" },
  { command: "/payments", mcpTool: "manage_payment", section: "Bookings, Invoices & Payments", description: "Inspect, record or refund booking payment", needsParam: "freeText" },
  { command: "/operations", mcpTool: "manage_operation", section: "Operations, Guests & Admin", description: "View daily housekeeping & maintenance tasks" },
  { command: "/manageops", mcpTool: "manage_operation", section: "Operations, Guests & Admin", description: "View all operations history, assign or update tasks", needsParam: "freeText" },
  { command: "/allguests", mcpTool: "list_guests", section: "Operations, Guests & Admin", description: "List all guests with profile, ID proof, VIP tier & stay details" },
  { command: "/guestdetails", mcpTool: "update_guest_details", section: "Operations, Guests & Admin", description: "Update guest KYC/profile info or log special request", needsParam: "freeText" },
  { command: "/staff", mcpTool: "list_staff", section: "Operations, Guests & Admin", description: "SuperAdmin: full staff roster, departments & task load", superAdminOnly: true },
  { command: "/users", mcpTool: "manage_user", section: "Operations, Guests & Admin", description: "List registered hotel users & roles" },
  { command: "/manageusers", mcpTool: "manage_user", section: "Operations, Guests & Admin", description: "Create, update or delete users (email / phone)", needsParam: "freeText" },
  { command: "/dashboard", mcpTool: "multi_tool", section: "Operations, Guests & Admin", description: "Full visual hotel dashboard powered by live multi-tool MCP queries" },
];

// Crisp Claude-style pixel block logo for NEXUS-MCP
const LOGO_GLYPHS: Array<{ color: string; lines: string[] }> = [
  { color: "#d97757", lines: ["███╗   ██╗", "████╗  ██║", "██╔██╗ ██║", "██║╚██╗██║", "██║ ╚████║", "╚═╝  ╚═══╝"] },
  { color: "#e89874", lines: ["███████╗", "██╔════╝", "█████╗  ", "██╔══╝  ", "███████╗", "╚══════╝"] },
  { color: "#f5b895", lines: ["██╗  ██╗", "╚██╗██╔╝", " ╚███╔╝ ", " ██╔██╗ ", "██╔╝ ██╗", "╚═╝  ╚═╝"] },
  { color: "#93c5fd", lines: ["██╗   ██╗", "██║   ██║", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "] },
  { color: "#7dd3fc", lines: ["███████╗", "██╔════╝", "███████╗", "╚════██║", "███████║", "╚══════╝"] },
  { color: "#64748b", lines: ["      ", "      ", "█████╗", "╚════╝", "      ", "      "] },
  { color: "#6ee7b7", lines: ["███╗   ███╗", "████╗ ████║", "██╔████╔██║", "██║╚██╔╝██║", "██║ ╚═╝ ██║", "╚═╝     ╚═╝"] },
  { color: "#5eead4", lines: [" ██████╗", "██╔════╝", "██║     ", "██║     ", "╚██████╗", " ╚═════╝"] },
  { color: "#a5f3fc", lines: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔═══╝ ", "██║     ", "╚═╝     "] },
];

function NexusMcpLogoBanner() {
  return (
    <div
      style={{
        padding: "12px 24px",
        backgroundColor: "var(--bg-page)",
        borderBottom: "1px solid var(--border)",
        flexShrink: 0,
      }}
    >
      <div
        style={{
          border: "1px solid var(--border-strong)",
          borderRadius: 8,
          backgroundColor: "var(--bg-input)",
          padding: "12px 18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          overflowX: "auto",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 4, lineHeight: 1.04, fontFamily: "var(--font-mono)" }}>
          {LOGO_GLYPHS.map((glyph, idx) => (
            <pre
              key={idx}
              style={{
                margin: 0,
                fontSize: "0.68rem",
                fontWeight: 700,
                color: glyph.color,
                fontFamily: "var(--font-mono)",
                userSelect: "none",
              }}
            >
              {glyph.lines.join("\n")}
            </pre>
          ))}
        </div>

        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "0.72rem",
            color: "var(--text-dim)",
            lineHeight: 1.55,
            borderLeft: "1px solid var(--border)",
            paddingLeft: 14,
            whiteSpace: "nowrap",
          }}
        >
          <div style={{ color: "var(--text-secondary)" }}>nexus-hotel-mcp</div>
          <div>type /tools for commands</div>
        </div>
      </div>
    </div>
  );
}

function unwrapMcpPayload(raw: any): any {
  if (raw?.structuredContent && typeof raw.structuredContent === "object") {
    return raw.structuredContent;
  }
  const text = raw?.content?.[0]?.text;
  if (typeof text === "string") {
    try {
      return JSON.parse(text);
    } catch {
      return { success: !raw?.isError, message: text };
    }
  }
  return raw;
}

interface ParsedUiToolStep {
  toolCallId: string;
  step: number;
  name: string;
  args: any;
  isDone: boolean;
  isFailed: boolean;
  isRunning: boolean;
  isError: boolean;
  errorCode?: string;
  errorText?: string;
  payload: any;
}

function parseUiAssistantMessage(msg: UIMessage, isActivelyStreaming = false) {
  const parts = Array.isArray(msg.parts) ? msg.parts : [];
  const text = parts
    .filter((p: any) => p?.type === "text" && typeof p.text === "string")
    .map((p: any) => p.text)
    .join("");

  const metaPart = parts.find((p: any) => p?.type === "data-mcp-meta") as
    | { type: string; data?: Record<string, any> }
    | undefined;
  const toolsDirPart = parts.find((p: any) => p?.type === "data-tools-directory");
  const identityPart = parts.find((p: any) => p?.type === "data-identity-card") as
    | { type: string; data?: VerifiedUser }
    | undefined;
  const directToolPart = parts.find((p: any) => p?.type === "data-direct-tool") as
    | {
        type: string;
        data?: { toolName: string; args?: any; payload: any; isError?: boolean; summary?: string; durationMs?: number };
      }
    | undefined;
  const quickActionPart = parts.find((p: any) => p?.type === "data-quick-actions") as
    | { type: string; data?: { actions: Array<{ label: string; value: string }> } }
    | undefined;
  const toolFormPart = parts.find((p: any) => p?.type === "data-tool-form") as
    | { type: string; data?: { command: string; toolName: string; description?: string } }
    | undefined;
  const loadingPart = parts.find((p: any) => p?.type === "data-loading") as
    | { type: string; data?: McpLoadingData }
    | undefined;

  const metaExecuted: any[] = Array.isArray(metaPart?.data?.executedTools)
    ? metaPart!.data!.executedTools
    : [];
  const toolParts = parts.filter((p) => isToolUIPart(p));
  const usedMetaIndices = new Set<number>();

  const steps: ParsedUiToolStep[] = toolParts.map((part: any, idx) => {
    const name = getToolOrDynamicToolName(part);
    let isDone = part.state === "output-available";
    let isFailed = part.state === "output-error" || part.state === "output-denied";
    let unwrapped = isDone ? unwrapMcpPayload(part.output) : null;

    if (!isDone && !isFailed && metaExecuted.length > 0) {
      const matchedIdx = metaExecuted.findIndex(
        (m, mIdx) => !usedMetaIndices.has(mIdx) && m?.name === name && m?.result !== undefined
      );
      if (matchedIdx !== -1) {
        usedMetaIndices.add(matchedIdx);
        unwrapped = metaExecuted[matchedIdx].result;
        if (metaExecuted[matchedIdx].isError) {
          isFailed = true;
        } else {
          isDone = true;
        }
      }
    }

    if (!isDone && !isFailed && !isActivelyStreaming) {
      isFailed = true;
    }

    const isRunning = !isDone && !isFailed;
    const isError =
      isFailed ||
      Boolean(unwrapped && typeof unwrapped === "object" && unwrapped.success === false);
    const errorCode =
      unwrapped?.errorCode || (isFailed ? "TOOL_ERROR" : undefined);
    const errorText =
      part.errorText ||
      (isError && typeof unwrapped?.message === "string" ? unwrapped.message : undefined) ||
      (isFailed && !unwrapped ? "Execution interrupted before completion." : undefined);

    return {
      toolCallId: part.toolCallId || `${msg.id}-step-${idx + 1}`,
      step: idx + 1,
      name,
      args: part.input || {},
      isDone,
      isFailed,
      isRunning,
      isError,
      errorCode,
      errorText,
      payload: unwrapped,
    };
  });

  return {
    text,
    meta: metaPart?.data,
    showToolsDirectory: Boolean(toolsDirPart),
    identityCard: identityPart?.data || null,
    directTool: directToolPart?.data || null,
    quickActions: quickActionPart?.data?.actions || null,
    toolForm: toolFormPart?.data || null,
    loadingState: loadingPart?.data || null,
    steps,
  };
}

function formatChatLeadText(text: string, mcpJson?: any, toolSteps?: any[]): string {
  if (Array.isArray(toolSteps) && toolSteps.length > 1) {
    return `${toolSteps.length} MCP tools executed:`;
  }

  const hasStructuredVisual = Boolean(
    mcpJson &&
      typeof mcpJson === "object" &&
      mcpJson.success !== false &&
      (mcpJson.dashboard ||
        mcpJson.summary ||
        Array.isArray(mcpJson.bookings) ||
        Array.isArray(mcpJson.rooms) ||
        Array.isArray(mcpJson.operations) ||
        Array.isArray(mcpJson.guests) ||
        Array.isArray(mcpJson.staff) ||
        Array.isArray(mcpJson.users) ||
        mcpJson.invoice ||
        mcpJson.booking ||
        mcpJson.room ||
        mcpJson.task ||
        mcpJson.user ||
        mcpJson.deletedUser)
  );

  const hasRawMarkdownDump =
    /\|.*\|/.test(text) || /\*\*[^*]+\*\*/.test(text) || /^\s*[-*]\s+/m.test(text);

  if (hasStructuredVisual && hasRawMarkdownDump) {
    if (mcpJson.summary) return `Hotel status overview (${mcpJson.date || "today"}):`;
    if (mcpJson.invoice) return `Invoice ${mcpJson.invoice.invoiceNumber} for ${mcpJson.invoice.bookingCode}:`;
    if (mcpJson.booking) return `Booking ${mcpJson.booking.bookingCode} details:`;
    if (Array.isArray(mcpJson.bookings)) return `Found ${mcpJson.bookings.length} booking(s):`;
    if (Array.isArray(mcpJson.rooms)) return `Found ${mcpJson.rooms.length} room(s):`;
    if (Array.isArray(mcpJson.operations)) return `Loaded ${mcpJson.operations.length} daily operation(s):`;
    if (Array.isArray(mcpJson.guests)) return `Loaded ${mcpJson.guests.length} guest(s):`;
    if (Array.isArray(mcpJson.users)) return `Loaded ${mcpJson.users.length} user(s):`;
    if (mcpJson.message) return String(mcpJson.message);
  }

  return text.replace(/\*\*([^*]+)\*\*/g, "$1");
}

function makeUiMsg(idPrefix: string, role: "user" | "assistant", parts: any[]): UIMessage {
  return {
    id: `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    role,
    parts,
  } as UIMessage;
}

export default function HotelTerminalChat() {
  const [authStage, setAuthStage] = useState<AuthStage>("checking");
  const [sessionUser, setSessionUser] = useState<VerifiedUser | null>(null);
  const [pendingName, setPendingName] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [pendingSlashPrompt, setPendingSlashPrompt] = useState<SlashToolItem | null>(null);
  const [slashExecuting, setSlashExecuting] = useState(false);

  const [showInspector, setShowInspector] = useState(false);
  const [newToolsMap, setNewToolsMap] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [inspectorWidth, setInspectorWidth] = useState(420);
  const [isResizing, setIsResizing] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"wire" | "payload">("wire");
  const [expandedWireIds, setExpandedWireIds] = useState<Record<string, boolean>>({});
  const [copiedWireId, setCopiedWireId] = useState<string | null>(null);
  const [mcpSnapshot, setMcpSnapshot] = useState<McpServerSnapshot | null>(null);
  const [wireLog, setWireLog] = useState<McpWireLogEntry[]>([]);
  const [consoleOutput, setConsoleOutput] = useState<any>(null);
  const [consoleMeta, setConsoleMeta] = useState<{
    apiEndpoint: string;
    toolUsed: string;
    modelUsed?: string | null;
    providerUsed?: string | null;
    isError?: boolean;
    timestamp?: string;
  } | null>(null);

  const [userInput, setUserInput] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [selectedSuggestIdx, setSelectedSuggestIdx] = useState<number>(0);
  const [dismissedSuggestFor, setDismissedSuggestFor] = useState<string | null>(null);
  const historyDraftRef = useRef<string>("");
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const suggestItemRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const keyboardSuggestNavRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const lastSyncedMetaKeyRef = useRef<string>("");

  const chatTransport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        credentials: "include",
      }),
    []
  );

  const {
    messages: chatMessages,
    setMessages: setChatMessages,
    sendMessage,
    stop,
    status: chatStatus,
    error: chatError,
    clearError: clearChatError,
  } = useChat<UIMessage>({
    transport: chatTransport,
    messages: [],
  });

  const activeLoginPrompt = useMemo(
    () =>
      makeUiMsg("ask_login_init", "assistant", [
        { type: "text", text: "Do you want to login? (yes / no)" },
        {
          type: "data-quick-actions",
          data: {
            actions: [
              { label: "Yes, Login", value: "yes" },
              { label: "No", value: "no" },
            ],
          },
        },
      ]),
    []
  );

  const displayedMessages = useMemo(() => {
    if (authStage === "checking") {
      return [
        makeUiMsg("checking_session", "assistant", [
          {
            type: "data-loading",
            data: { title: "nexus-auth", subtitle: "Checking session...", compact: true },
          },
        ]),
      ];
    }

    if (authStage === "authenticated" && sessionUser) {
      const cleaned = chatMessages.filter(
        (m) => !m.id.startsWith("ask_login") && !m.id.startsWith("checking_session")
      );
      if (cleaned.length > 0) return cleaned;
      return [
        makeUiMsg("welcome_authed", "assistant", [
          { type: "data-identity-card", data: sessionUser },
        ]),
      ];
    }

    if (chatMessages.length > 0) {
      return chatMessages;
    }

    return authStage === "ask_login" ? [activeLoginPrompt] : [];
  }, [authStage, sessionUser, chatMessages, activeLoginPrompt]);

  const isStreaming = chatStatus === "submitted" || chatStatus === "streaming";
  const isBusy = isStreaming || slashExecuting || authStage === "processing";

  const getDisplayJson = (obj: any) => {
    if (!obj) return "// Structured MCP payload appears here after tool execution.";
    try {
      if (obj.content?.[0]?.text && typeof obj.content[0].text === "string") {
        try {
          return JSON.stringify(JSON.parse(obj.content[0].text), null, 2);
        } catch {
          // ignore
        }
      }
      return JSON.stringify(obj, null, 2);
    } catch {
      return String(obj);
    }
  };

  const syncConsoleFromMessage = (msg: UIMessage) => {
    const { meta, steps, directTool } = parseUiAssistantMessage(msg);
    if (directTool) {
      setConsoleMeta({
        apiEndpoint: "MCP Server (/api/mcp Streamable HTTP)",
        toolUsed: directTool.toolName,
        isError: Boolean(directTool.isError),
        timestamp: new Date().toLocaleTimeString(),
      });
      setConsoleOutput({
        _mcp_transport: "Streamable HTTP (/api/mcp)",
        _tool_used: directTool.toolName,
        _arguments: directTool.args || {},
        ...(directTool.payload || {}),
      });
      return;
    }

    if (!meta && steps.length === 0) return;

    const toolName =
      meta?.selectedTool ||
      (steps.length > 1
        ? steps.map((s) => s.name).join(" → ")
        : steps[0]?.name || "chat");

    setConsoleMeta({
      apiEndpoint: "MCP Host (InMemoryTransport)",
      toolUsed: toolName,
      modelUsed: meta?.modelUsed || null,
      providerUsed: meta?.providerUsed || null,
      isError: Boolean(meta?.isError) || steps.some((s) => s.isFailed || s.isError),
      timestamp: new Date().toLocaleTimeString(),
    });

    const primaryResponse = meta?.mcpResponse ?? steps[steps.length - 1]?.payload ?? {};
    setConsoleOutput({
      _mcp_transport: "InMemoryTransport (createHotelMcpServer)",
      _tool_used: toolName,
      _arguments: meta?.toolArguments || steps[0]?.args || {},
      ...(meta?.toolFlow ? { _tool_flow: meta.toolFlow } : {}),
      ...(typeof primaryResponse === "object" && primaryResponse !== null
        ? primaryResponse
        : { response: primaryResponse }),
    });
  };

  useEffect(() => {
    return subscribeMcpWireLog(setWireLog);
  }, []);

  useEffect(() => {
    if (!isResizing) return;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const handleMove = (e: MouseEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const containerWidth = splitContainerRef.current?.clientWidth || window.innerWidth;
      const maxAllowed = Math.max(420, containerWidth - 380);
      const nextWidth = Math.min(maxAllowed, Math.max(260, start.startWidth + (start.startX - e.clientX)));
      setInspectorWidth(nextWidth);
    };
    const handleUp = () => {
      dragStartRef.current = null;
      setIsResizing(false);
    };
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [isResizing]);

  const refreshMcpCapabilities = async () => {
    try {
      const snap = await mcpGetServerSnapshot();
      setMcpSnapshot(snap);
    } catch {
      // ignore if transport unreachable
    }
  };

  useEffect(() => {
    if (sessionUser) {
      void refreshMcpCapabilities();
    } else {
      setMcpSnapshot(null);
    }
  }, [sessionUser?.email, sessionUser?.role]);

  const refreshToolsMeta = async () => {
    try {
      const r = await fetch("/api/tools-meta", { credentials: "include", cache: "no-store" });
      const json = await r.json();
      if (json?.success && json.newTools && typeof json.newTools === "object") {
        setNewToolsMap(json.newTools);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("nexus_mcp_cmd_history");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setCommandHistory(parsed.filter((x) => typeof x === "string").slice(0, 50));
        }
      }
    } catch {
      // ignore storage errors
    }
    void refreshToolsMeta();
  }, [sessionUser?.email]);

  useEffect(() => {
    if (authStage !== "authenticated") return;
    const msgCommands = chatMessages
      .filter((m) => m.role === "user")
      .map((m) =>
        (m.parts || [])
          .filter((p: any) => p?.type === "text" && typeof p.text === "string")
          .map((p: any) => p.text.trim())
          .join(" ")
          .trim()
      )
      .filter((t) => t.length > 0 && t !== "••••••••" && !/^(yes|no)$/i.test(t))
      .reverse();

    if (msgCommands.length === 0) return;
    setCommandHistory((prev) => {
      let changed = false;
      const merged = [...prev];
      for (const cmd of msgCommands) {
        if (!merged.includes(cmd)) {
          merged.push(cmd);
          changed = true;
        }
      }
      if (!changed) return prev;
      const next = merged.slice(0, 50);
      try {
        window.localStorage.setItem("nexus_mcp_cmd_history", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [authStage, chatMessages.length]);

  const prevBusyRef = useRef(false);
  useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = isBusy;
    if (wasBusy && !isBusy && authStage === "authenticated") {
      const last = chatMessages[chatMessages.length - 1];
      const hasToolForm =
        last?.role === "assistant" &&
        Array.isArray(last.parts) &&
        last.parts.some((p: any) => p?.type === "data-tool-form");
      if (!hasToolForm) {
        promptInputRef.current?.focus();
      }
    }
  }, [isBusy, authStage, chatMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatStatus, authStage]);

  useEffect(() => {
    const lastAssistant = [...chatMessages].reverse().find((m) => m.role === "assistant");
    if (!lastAssistant) return;
    const { meta, steps } = parseUiAssistantMessage(lastAssistant);
    const doneCount = steps.filter((s) => s.isDone || s.isFailed).length;
    const key = `${lastAssistant.id}:${doneCount}:${meta ? "meta" : "live"}`;
    if ((meta || doneCount > 0) && lastSyncedMetaKeyRef.current !== key) {
      lastSyncedMetaKeyRef.current = key;
      syncConsoleFromMessage(lastAssistant);
      if (meta && Array.isArray(meta.executedTools) && meta.executedTools.length > 0) {
        recordMcpWireEvent({
          transport: `InMemoryTransport (${meta.providerUsed || "MCP"} · ${meta.modelUsed || "agent"})`,
          method: `tools/call (${meta.executedTools.length} step${meta.executedTools.length > 1 ? "s" : ""})`,
          params: { pipeline: meta.toolFlow?.pipeline || meta.selectedTool },
          response: meta.mcpResponse,
          isError: Boolean(meta.isError),
          durationMs: 0,
        });
        const resp = meta.mcpResponse;
        if (!meta.isError && resp && (resp.deleted || resp.deletedUser || resp.deletedTaskId)) {
          showToastPopup(resp.message || "Record deleted successfully.", "success");
        }
      }
    }
  }, [chatMessages]);

  // Check initial session on mount: if authenticated -> output Identity Card directly; else ask login yes/no in chat
  useEffect(() => {
    const initSession = async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        const me = await res.json();
        if (me?.authenticated && me?.user?.email) {
          const user: VerifiedUser = {
            id: me.user.id || null,
            name: me.user.name || null,
            email: me.user.email,
            role: me.user.role,
            department: me.user.department || null,
          };
          setSessionUser(user);
          setAuthStage("authenticated");
          setChatMessages([
            makeUiMsg("welcome_authed", "assistant", [
              { type: "data-identity-card", data: user },
            ]),
          ]);
          return;
        }
      } catch {
        // stay in ask_login
      }

      setAuthStage("ask_login");
      setChatMessages([
        makeUiMsg("ask_login", "assistant", [
          { type: "text", text: "Do you want to login? (yes / no)" },
          {
            type: "data-quick-actions",
            data: {
              actions: [
                { label: "Yes, Login", value: "yes" },
                { label: "No", value: "no" },
              ],
            },
          },
        ]),
      ]);
    };

    void initSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appendAssistant = (parts: any[]) => {
    setChatMessages((prev) => [...prev, makeUiMsg("bot", "assistant", parts)]);
  };

  const appendUser = (text: string) => {
    setChatMessages((prev) => [...prev, makeUiMsg("usr", "user", [{ type: "text", text }])]);
  };

  const showToastPopup = (message: string, kind: "success" | "error" = "success") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, kind });
    toastTimerRef.current = setTimeout(() => setToast(null), 5000);
  };

  const executeDirectMcpSlash = async (
    toolName: string,
    args: Record<string, unknown>,
    label: string
  ) => {
    setSlashExecuting(true);
    const loadingMsg = makeUiMsg("slash_loading", "assistant", [
      {
        type: "data-loading",
        data: {
          title: `nexus-hotel-mcp · ${toolName}`,
          subtitle: `Fetching ${label.toLowerCase()}...`,
        },
      },
    ]);
    setChatMessages((prev) => [...prev, loadingMsg]);

    try {
      const result = await mcpCallTool(toolName, args);
      const payload = result.payload;
      const isError = result.isError;
      const summary = isError
        ? payload?.message || `${toolName} returned an error.`
        : formatChatLeadText(payload?.message || `${label} loaded.`, payload);

      const finalMsg = makeUiMsg("slash_done", "assistant", [
        {
          type: "data-direct-tool",
          data: { toolName, args, payload, isError, summary, durationMs: result.durationMs },
        },
        ...(summary ? [{ type: "text", text: summary }] : []),
      ]);

      setChatMessages((prev) => prev.map((m) => (m.id === loadingMsg.id ? finalMsg : m)));
      syncConsoleFromMessage(finalMsg);
      if (!isError && (payload?.deleted || payload?.deletedUser || payload?.deletedTaskId || payload?.user || payload?.room)) {
        showToastPopup(payload?.message || `${toolName} completed successfully.`, "success");
      } else if (isError && payload?.message) {
        showToastPopup(payload.message, "error");
      }
    } catch (err: any) {
      const errMsg = makeUiMsg("slash_err", "assistant", [
        { type: "text", text: `Error executing ${toolName}: ${err?.message || "Request failed"}` },
      ]);
      setChatMessages((prev) => prev.map((m) => (m.id === loadingMsg.id ? errMsg : m)));
    } finally {
      setSlashExecuting(false);
    }
  };

  const executeDashboardSlash = async () => {
    setSlashExecuting(true);
    const isSuperAdmin = sessionUser?.role === "SUPER_ADMIN";
    const isStaffPlus =
      sessionUser?.role === "SUPER_ADMIN" ||
      sessionUser?.role === "ADMIN" ||
      sessionUser?.role === "STAFF";

    const tasks: Array<{ name: string; args: Record<string, unknown> }> = [];
    if (isSuperAdmin) {
      tasks.push({ name: "get_hotel_status", args: {} });
    }
    tasks.push({ name: "manage_room", args: { action: "LIST_ROOMS" } });
    tasks.push({ name: "list_bookings", args: {} });
    if (isStaffPlus) {
      tasks.push({ name: "manage_operation", args: { action: "LIST_DAILY" } });
    }

    let taskStates: LoadingTaskItem[] = tasks.map((t) => ({ name: t.name, status: "running" }));
    const loadingMsgId = `slash_dashboard_loading_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const buildDashLoadingMsg = (cur: LoadingTaskItem[]): UIMessage =>
      ({
        id: loadingMsgId,
        role: "assistant",
        parts: [
          {
            type: "data-loading",
            data: {
              title: "nexus-hotel-mcp · dashboard",
              subtitle: `Querying ${cur.length} live MCP tools...`,
              tasks: cur,
            },
          },
        ],
      }) as UIMessage;

    const loadingMsg = buildDashLoadingMsg(taskStates);
    setChatMessages((prev) => [...prev, loadingMsg]);

    try {
      const startedAt = performance.now();
      const results = await mcpCallToolsBatch(tasks, {
        concurrency: 1,
        timeoutMs: 25_000,
        onItemDone: (res) => {
          taskStates = taskStates.map((item) =>
            item.name === res.name
              ? { ...item, status: res.isError ? "error" : "done", durationMs: res.durationMs }
              : item
          );
          setChatMessages((prev) =>
            prev.map((m) => (m.id === loadingMsgId ? buildDashLoadingMsg(taskStates) : m))
          );
        },
      });
      const totalDurationMs = Math.round(performance.now() - startedAt);
      const byName = Object.fromEntries(results.map((r) => [r.name, r.payload]));

      const statusData = byName.get_hotel_status?.success !== false ? byName.get_hotel_status : null;
      const roomsData = byName.manage_room?.rooms || null;
      const bookingsData = byName.list_bookings?.bookings || null;
      const opsData = byName.manage_operation?.operations || null;
      const guestsData = byName.list_guests?.guests || null;
      const staffData = byName.list_staff?.staff || null;

      const dashboardPayload = {
        success: true,
        dashboard: {
          date: statusData?.date || new Date().toISOString().split("T")[0],
          summary: statusData?.summary || null,
          todayActivity: statusData?.todayActivity || null,
          financialSummary: statusData?.financialSummary || null,
          analytics: statusData?.analytics || null,
          rooms: roomsData,
          bookings: bookingsData,
          operations: opsData,
          guests: guestsData,
          staff: staffData,
          toolsCalledCount: results.length,
          toolsExecuted: results.map((r) => ({
            name: r.name,
            durationMs: r.durationMs,
            isError: r.isError,
          })),
        },
      };

      const failedResults = results.filter((r) => r.isError);
      const allFailed = failedResults.length === results.length;

      if (failedResults.length > 0 && !allFailed) {
        showToastPopup(
          `Partial dashboard: ${failedResults.map((f) => f.name).join(", ")} returned an error.`,
          "error"
        );
      }

      const finalMsg = makeUiMsg("slash_dashboard_done", "assistant", [
        {
          type: "data-direct-tool",
          data: {
            toolName: `dashboard (${results.length} MCP tools)`,
            args: { tools: tasks.map((t) => t.name) },
            payload: dashboardPayload,
            isError: allFailed,
            summary: allFailed
              ? failedResults[0]?.payload?.message || "All dashboard MCP tool calls failed."
              : `Dashboard aggregated from ${results.length} live MCP tool calls.`,
            durationMs: totalDurationMs,
          },
        },
      ]);

      setChatMessages((prev) => prev.map((m) => (m.id === loadingMsg.id ? finalMsg : m)));
      syncConsoleFromMessage(finalMsg);
    } catch (err: any) {
      const errMsg = makeUiMsg("slash_dashboard_err", "assistant", [
        { type: "text", text: `Error loading dashboard: ${err?.message || "Request failed"}` },
      ]);
      setChatMessages((prev) => prev.map((m) => (m.id === loadingMsg.id ? errMsg : m)));
    } finally {
      setSlashExecuting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // ignore
    }
    void resetMcpBrowserClient();
    setSessionUser(null);
    setPendingEmail("");
    setPendingName("");
    setPendingSlashPrompt(null);
    setAuthStage("ask_login");
    setChatMessages([
      makeUiMsg("logged_out", "assistant", [
        { type: "text", text: "Signed out. Do you want to login? (yes / no)" },
        {
          type: "data-quick-actions",
          data: {
            actions: [
              { label: "Yes, Login", value: "yes" },
              { label: "No", value: "no" },
            ],
          },
        },
      ]),
    ]);
  };

  const handleSlashInput = async (trimmed: string): Promise<boolean> => {
    const [cmdRaw, ...rest] = trimmed.split(/\s+/);
    const cmd = cmdRaw.toLowerCase();
    const argText = rest.join(" ").trim();

    if (cmd === "/tools" || cmd === "/help") {
      appendUser(trimmed);
      void refreshToolsMeta();
      appendAssistant([{ type: "data-tools-directory", data: true }]);
      return true;
    }
    if (cmd === "/clear") {
      setChatMessages(
        sessionUser
          ? [
              makeUiMsg("cleared", "assistant", [
                { type: "data-identity-card", data: sessionUser },
                { type: "text", text: "Output cleared. Type /tools for commands." },
              ]),
            ]
          : []
      );
      return true;
    }
    if (cmd === "/whoami") {
      appendUser(trimmed);
      if (sessionUser) {
        appendAssistant([{ type: "data-identity-card", data: sessionUser }]);
      } else {
        appendAssistant([{ type: "text", text: "Not logged in. Do you want to login? (yes / no)" }]);
      }
      return true;
    }
    if (cmd === "/logout") {
      await handleLogout();
      return true;
    }

    const matched = SLASH_TOOLS.find((t) => t.command === cmd);
    if (!matched || (matched.superAdminOnly && sessionUser?.role !== "SUPER_ADMIN")) {
      appendUser(trimmed);
      appendAssistant([
        {
          type: "text",
          text: matched?.superAdminOnly
            ? `Permission denied: '${cmd}' is strictly visible & accessible to SUPER_ADMIN only.`
            : `Unknown command '${cmd}'. Type /tools to see available commands.`,
        },
      ]);
      return true;
    }

    appendUser(trimmed);

    if (cmd === "/allrooms") {
      await executeDirectMcpSlash("manage_room", { action: "LIST_ROOMS" }, "Rooms");
      return true;
    }
    if (cmd === "/allbookings") {
      await executeDirectMcpSlash("list_bookings", {}, "Bookings");
      return true;
    }
    if (cmd === "/operations") {
      await executeDirectMcpSlash("manage_operation", { action: "LIST_DAILY" }, "Daily operations");
      return true;
    }
    if (cmd === "/allguests") {
      await executeDirectMcpSlash("list_guests", {}, "Guests");
      return true;
    }
    if (cmd === "/staff") {
      await executeDirectMcpSlash("list_staff", {}, "Staff roster");
      return true;
    }
    if (cmd === "/users") {
      await executeDirectMcpSlash("manage_user", { action: "LIST_USERS" }, "Users");
      return true;
    }
    if (cmd === "/dashboard") {
      await executeDashboardSlash();
      return true;
    }

    if (matched.needsParam === "bookingCode") {
      if (argText) {
        await executeDirectMcpSlash(
          matched.mcpTool,
          { bookingCode: argText.toUpperCase() },
          `${matched.mcpTool} (${argText.toUpperCase()})`
        );
      } else {
        appendAssistant([
          {
            type: "data-tool-form",
            data: {
              command: matched.command,
              toolName: matched.mcpTool,
              description: matched.description,
            },
          },
        ]);
      }
      return true;
    }

    if (matched.needsParam === "dateRange") {
      const dates = argText.match(/\d{4}-\d{2}-\d{2}/g);
      if (dates && dates.length >= 2) {
        await executeDirectMcpSlash(
          "manage_room",
          { action: "CHECK_AVAILABILITY", checkInDate: dates[0], checkOutDate: dates[1] },
          "Room availability"
        );
      } else {
        appendAssistant([
          {
            type: "data-tool-form",
            data: {
              command: matched.command,
              toolName: matched.mcpTool,
              description: matched.description,
            },
          },
        ]);
      }
      return true;
    }

    if (matched.needsParam === "freeText") {
      if (argText) {
        await sendMessage({ text: `Use ${matched.mcpTool} tool for: ${argText}` });
      } else {
        appendAssistant([
          {
            type: "data-tool-form",
            data: {
              command: matched.command,
              toolName: matched.mcpTool,
              description: matched.description,
            },
          },
        ]);
      }
      return true;
    }

    return true;
  };

  const handleSubmitText = async (overrideText?: string) => {
    const rawValue = overrideText !== undefined ? overrideText : userInput;
    if (isBusy) return;

    const trimmed = rawValue.trim();
    if (!trimmed) return;
    setUserInput("");
    setHistoryCursor(-1);
    historyDraftRef.current = "";
    setSelectedSuggestIdx(0);
    setDismissedSuggestFor(null);

    if (authStage === "authenticated" && !pendingSlashPrompt) {
      setCommandHistory((prev) => {
        const filtered = prev.filter((item) => item !== trimmed);
        const next = [trimmed, ...filtered].slice(0, 50);
        try {
          window.localStorage.setItem("nexus_mcp_cmd_history", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }

    // ---------------------------------------------------------
    // 1. IN-CHAT AUTHENTICATION FLOW (Zero separate form boxes)
    // ---------------------------------------------------------
    if (authStage !== "authenticated") {
      const lower = trimmed.toLowerCase();

      if (authStage === "ask_login") {
        appendUser(trimmed);
        if (lower === "yes" || lower === "y" || lower === "login") {
          setAuthStage("login_email");
          appendAssistant([{ type: "text", text: "Enter your email address:" }]);
        } else if (lower === "no" || lower === "n") {
          setAuthStage("ask_register");
          appendAssistant([
            { type: "text", text: "Do you want to create a new account? (yes / no)" },
            {
              type: "data-quick-actions",
              data: {
                actions: [
                  { label: "Yes, Register", value: "yes" },
                  { label: "No", value: "no" },
                ],
              },
            },
          ]);
        } else {
          appendAssistant([
            { type: "text", text: "Please reply with 'yes' or 'no' — do you want to login?" },
          ]);
        }
        return;
      }

      if (authStage === "ask_register") {
        appendUser(trimmed);
        if (lower === "yes" || lower === "y") {
          setAuthStage("register_name");
          appendAssistant([{ type: "text", text: "Enter your full name:" }]);
        } else if (lower === "no" || lower === "n") {
          setAuthStage("ask_login");
          appendAssistant([
            { type: "text", text: "Okay. Whenever you want to sign in, type 'yes' or click Login." },
            {
              type: "data-quick-actions",
              data: { actions: [{ label: "Yes, Login", value: "yes" }] },
            },
          ]);
        } else {
          appendAssistant([{ type: "text", text: "Reply 'yes' to register or 'no' to cancel." }]);
        }
        return;
      }

      if (authStage === "login_email") {
        appendUser(trimmed);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
          appendAssistant([{ type: "text", text: "Invalid email format. Enter a valid email address:" }]);
          return;
        }
        setPendingEmail(trimmed.toLowerCase());
        setAuthStage("login_password");
        appendAssistant([{ type: "text", text: "Enter your password:" }]);
        return;
      }

      if (authStage === "login_password") {
        appendUser("••••••••");
        setAuthStage("processing");
        const processingMsg = makeUiMsg("auth_proc", "assistant", [
          {
            type: "data-loading",
            data: { title: "nexus-auth", subtitle: "Authenticating credentials...", compact: true },
          },
        ]);
        setChatMessages((prev) => [...prev, processingMsg]);

        try {
          const [res] = await Promise.all([
            fetch("/api/auth/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ email: pendingEmail, password: rawValue }),
            }),
            new Promise((r) => setTimeout(r, 450)),
          ]);
          const json = await res.json();
          if (!res.ok || !json?.success || !json?.user) {
            setAuthStage("ask_login");
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === processingMsg.id
                  ? makeUiMsg("auth_fail", "assistant", [
                      {
                        type: "text",
                        text: `✖ ${json?.error || "Invalid email or password."} Do you want to login again? (yes / no)`,
                      },
                      {
                        type: "data-quick-actions",
                        data: {
                          actions: [
                            { label: "Yes, Retry", value: "yes" },
                            { label: "Register", value: "no" },
                          ],
                        },
                      },
                    ])
                  : m
              )
            );
            return;
          }

          const verified: VerifiedUser = {
            id: json.user.id || null,
            name: json.user.name || null,
            email: json.user.email,
            role: json.user.role,
            department: json.user.department || null,
          };
          setSessionUser(verified);
          setAuthStage("authenticated");
          // Clean output-based view right after login: show Name, Email & Role card
          setChatMessages([
            makeUiMsg("authed_card", "assistant", [
              { type: "data-identity-card", data: verified },
            ]),
          ]);
        } catch (err: any) {
          setAuthStage("ask_login");
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === processingMsg.id
                ? makeUiMsg("auth_neterr", "assistant", [
                    { type: "text", text: `✖ Login error: ${err?.message || "Network error"}. Retry? (yes / no)` },
                  ])
                : m
            )
          );
        }
        return;
      }

      if (authStage === "register_name") {
        appendUser(trimmed);
        if (trimmed.length < 2) {
          appendAssistant([{ type: "text", text: "Name must be at least 2 characters. Enter your full name:" }]);
          return;
        }
        setPendingName(trimmed);
        setAuthStage("register_email");
        appendAssistant([{ type: "text", text: "Enter your email address:" }]);
        return;
      }

      if (authStage === "register_email") {
        appendUser(trimmed);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
          appendAssistant([{ type: "text", text: "Invalid email format. Enter a valid email address:" }]);
          return;
        }
        setPendingEmail(trimmed.toLowerCase());
        setAuthStage("register_password");
        appendAssistant([{ type: "text", text: "Create a password (min 6 characters):" }]);
        return;
      }

      if (authStage === "register_password") {
        appendUser("••••••••");
        if (rawValue.length < 6) {
          appendAssistant([{ type: "text", text: "Password must be at least 6 characters. Try again:" }]);
          return;
        }
        setAuthStage("processing");
        const procMsg = makeUiMsg("reg_proc", "assistant", [
          {
            type: "data-loading",
            data: { title: "nexus-auth", subtitle: "Creating account & verifying session...", compact: true },
          },
        ]);
        setChatMessages((prev) => [...prev, procMsg]);

        try {
          const [res] = await Promise.all([
            fetch("/api/auth/register", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                name: pendingName,
                email: pendingEmail,
                password: rawValue,
              }),
            }),
            new Promise((r) => setTimeout(r, 450)),
          ]);
          const json = await res.json();
          if (!res.ok || !json?.success || !json?.user) {
            setAuthStage("ask_login");
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === procMsg.id
                  ? makeUiMsg("reg_fail", "assistant", [
                      {
                        type: "text",
                        text: `✖ ${json?.error || "Registration failed."} Do you want to login? (yes / no)`,
                      },
                    ])
                  : m
              )
            );
            return;
          }

          const verified: VerifiedUser = {
            id: json.user.id || null,
            name: json.user.name || null,
            email: json.user.email,
            role: json.user.role,
            department: json.user.department || null,
          };
          setSessionUser(verified);
          setAuthStage("authenticated");
          setChatMessages([
            makeUiMsg("reg_ok", "assistant", [
              { type: "data-identity-card", data: verified },
              {
                type: "text",
                text: "Account created & signed in. Ask any query or type /tools to view all commands.",
              },
            ]),
          ]);
        } catch (err: any) {
          setAuthStage("ask_login");
          appendAssistant([{ type: "text", text: `✖ Registration error: ${err?.message || "Network error"}` }]);
        }
        return;
      }
      return;
    }

    // ---------------------------------------------------------
    // 2. PENDING SLASH PARAMETER FOLLOW-UP
    // ---------------------------------------------------------
    if (pendingSlashPrompt && !trimmed.startsWith("/")) {
      const target = pendingSlashPrompt;
      setPendingSlashPrompt(null);
      appendUser(trimmed);

      if (target.needsParam === "bookingCode") {
        await executeDirectMcpSlash(
          target.mcpTool,
          { bookingCode: trimmed.toUpperCase() },
          `${target.mcpTool} (${trimmed.toUpperCase()})`
        );
        return;
      }
      if (target.needsParam === "dateRange") {
        const dates = trimmed.match(/\d{4}-\d{2}-\d{2}/g);
        if (!dates || dates.length < 2) {
          appendAssistant([
            { type: "text", text: "Please provide two YYYY-MM-DD dates (e.g. 2026-12-10 2026-12-12)." },
          ]);
          return;
        }
        await executeDirectMcpSlash(
          "manage_room",
          { action: "CHECK_AVAILABILITY", checkInDate: dates[0], checkOutDate: dates[1] },
          "Room availability"
        );
        return;
      }
      if (target.needsParam === "freeText") {
        await sendMessage({ text: `Use ${target.mcpTool} tool for: ${trimmed}` });
        return;
      }
    }

    // ---------------------------------------------------------
    // 3. SLASH COMMANDS (/tools, /allrooms, /managerooms, etc.)
    // ---------------------------------------------------------
    if (trimmed.startsWith("/")) {
      await handleSlashInput(trimmed);
      return;
    }

    // ---------------------------------------------------------
    // 4. NATURAL LANGUAGE AI SDK STREAMING CHAT
    // ---------------------------------------------------------
    clearChatError();
    try {
      await sendMessage({ text: trimmed });
    } catch (err: any) {
      appendAssistant([{ type: "text", text: `Stream failed: ${err?.message || "Unknown error"}` }]);
    }
  };

  const isPasswordStage = authStage === "login_password" || authStage === "register_password";
  const inputPlaceholder =
    authStage === "ask_login"
      ? "Reply yes or no..."
      : authStage === "ask_register"
        ? "Reply yes to register or no..."
        : authStage === "login_email" || authStage === "register_email"
          ? "name@company.com"
          : isPasswordStage
            ? "Enter password"
            : authStage === "register_name"
              ? "Full name"
              : pendingSlashPrompt
                ? `Enter value for ${pendingSlashPrompt.command}...`
                : "Ask a question or type /tools...";

  const visibleSlashTools = useMemo(
    () => SLASH_TOOLS.filter((t) => !t.superAdminOnly || sessionUser?.role === "SUPER_ADMIN"),
    [sessionUser?.role]
  );

  const toolSections = useMemo(
    () =>
      (["Rooms & Inventory", "Bookings, Invoices & Payments", "Operations, Guests & Admin"] as const).map((sec) => ({
        title: sec,
        items: visibleSlashTools.filter((t) => t.section === sec),
      })),
    [visibleSlashTools]
  );

  const slashSuggestions = useMemo(() => {
    if (authStage !== "authenticated" || isPasswordStage || historyCursor >= 0) return [];
    const raw = userInput.trimStart();
    if (!raw.startsWith("/") || raw.includes(" ")) return [];
    if (dismissedSuggestFor === userInput) return [];

    const q = raw.toLowerCase();
    const sessionItems: Array<{ command: string; mcpTool: string; description: string; superAdminOnly?: boolean }> = [
      { command: "/tools", mcpTool: "directory", description: "Show all registered commands" },
      { command: "/whoami", mcpTool: "session", description: "Show current signed-in identity" },
      { command: "/clear", mcpTool: "terminal", description: "Clear console output" },
      { command: "/logout", mcpTool: "auth", description: "Sign out of current session" },
    ];
    const pool = [...visibleSlashTools, ...sessionItems];

    const matches = pool.filter((item) => {
      if (q === "/") return true;
      const needle = q.slice(1);
      return (
        item.command.toLowerCase().includes(q) ||
        item.mcpTool.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle)
      );
    });

    // Rank prefix matches first (e.g. /das -> /dashboard on top)
    return matches.sort((a, b) => {
      const aPref = a.command.toLowerCase().startsWith(q) ? 0 : 1;
      const bPref = b.command.toLowerCase().startsWith(q) ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
      return a.command.localeCompare(b.command);
    });
  }, [authStage, isPasswordStage, historyCursor, userInput, dismissedSuggestFor, visibleSlashTools]);

  useEffect(() => {
    keyboardSuggestNavRef.current = false;
    setSelectedSuggestIdx(0);
  }, [userInput]);

  useEffect(() => {
    if (!keyboardSuggestNavRef.current) return;
    keyboardSuggestNavRef.current = false;
    suggestItemRefs.current[selectedSuggestIdx]?.scrollIntoView({ block: "nearest" });
  }, [selectedSuggestIdx]);

  return (
    <div
      style={{
        width: "100%",
        maxWidth: "1840px",
        margin: "0 auto",
        padding: "10px 20px",
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      {/* Main Content (Resizable Split View) */}
      <div
        ref={splitContainerRef}
        style={{
          display: "flex",
          flex: 1,
          minHeight: 0,
          alignItems: "stretch",
          gap: 4,
        }}
      >
        {/* Full-Height Cyber-Obsidian Admin MCP Console */}
        <div
          className="solid-panel"
          style={{
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            height: "100%",
            flex: 1,
            minWidth: 360,
            borderRadius: 8,
          }}
        >
          {/* Minimal Top Bar */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "9px 22px",
              backgroundColor: "var(--bg-card)",
              borderBottom: "1px solid var(--border)",
              gap: 12,
              flexWrap: "wrap",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  backgroundColor: sessionUser ? "#10b981" : "#f59e0b",
                  display: "inline-block",
                }}
              />
              <span
                style={{
                  fontSize: "0.78rem",
                  fontWeight: 500,
                  fontFamily: "var(--font-mono)",
                  color: "var(--text-secondary)",
                }}
              >
                NEXUS-MCP
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {sessionUser ? (
                <>
                  <span
                    style={{
                      fontSize: "0.74rem",
                      color: "var(--text-muted)",
                      fontFamily: "var(--font-mono)",
                    }}
                  >
                    {sessionUser.email || "null"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowInspector((v) => !v)}
                    className="btn-secondary"
                    style={{ padding: "4px 10px", fontSize: "0.72rem", fontFamily: "var(--font-mono)" }}
                  >
                    {showInspector ? "Hide Logs" : `Logs (${wireLog.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="btn-danger-outline"
                    style={{ padding: "4px 10px", fontSize: "0.72rem" }}
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <span style={{ fontSize: "0.72rem", color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>
                  Sign in required
                </span>
              )}
            </div>
          </div>

          {/* Lightweight Box-Drawing NEXUS-MCP Logo */}
          <NexusMcpLogoBanner />

          {/* Output Stream */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              padding: "16px 24px",
              display: "flex",
              flexDirection: "column",
              gap: 12,
              backgroundColor: "var(--bg-page)",
            }}
          >
            {displayedMessages.map((msg, i, arr) => {
              const isUser = msg.role === "user";
              const isLast = i === arr.length - 1;
              const isActivelyStreaming = !isUser && isLast && isStreaming;
              const {
                text,
                meta,
                showToolsDirectory,
                identityCard,
                directTool,
                quickActions,
                toolForm,
                loadingState,
                steps,
              } = isUser
                ? {
                    text: (msg.parts || [])
                      .filter((p: any) => p?.type === "text" && typeof p.text === "string")
                      .map((p: any) => p.text)
                      .join(""),
                    meta: undefined,
                    showToolsDirectory: false,
                    identityCard: null,
                    directTool: null,
                    quickActions: null,
                    toolForm: null,
                    loadingState: null,
                    steps: [] as ParsedUiToolStep[],
                  }
                : parseUiAssistantMessage(msg, isActivelyStreaming);
              const singlePayload =
                directTool?.payload ?? (steps.length === 1 ? steps[0].payload : meta?.mcpResponse);
              const leadText = formatChatLeadText(
                text,
                singlePayload,
                steps.length > 1 ? steps : undefined
              );

              return (
                <div
                  key={msg.id || i}
                  style={{
                    alignSelf: isUser ? "flex-end" : "flex-start",
                    maxWidth: isUser ? "72%" : "100%",
                    width: isUser ? "auto" : "100%",
                  }}
                >
                  {isUser ? (
                    <div
                      style={{
                        backgroundColor: "var(--bg-card-subtle)",
                        border: "1px solid var(--border-strong)",
                        color: "var(--text-main)",
                        padding: "7px 13px",
                        borderRadius: 8,
                        fontSize: "0.8rem",
                        fontWeight: 400,
                        lineHeight: 1.45,
                      }}
                    >
                      {text}
                    </div>
                  ) : (
                    <div
                      onClick={() => {
                        if (steps.length > 0 || meta || directTool) {
                          syncConsoleFromMessage(msg);
                        }
                      }}
                      style={{
                        backgroundColor: "var(--bg-card)",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: "11px 15px",
                        fontSize: "0.8rem",
                        fontWeight: 400,
                        lineHeight: 1.5,
                        color: "var(--text-secondary)",
                        cursor: steps.length > 0 || meta || directTool ? "pointer" : "default",
                      }}
                    >
                      {/* Section-wise Identity Summary (Name, Email, Role) */}
                      {identityCard && (
                        <div style={{ marginBottom: text ? 10 : 0 }}>
                          <div className="mcp-section-line" style={{ marginTop: 0 }}>Session Summary</div>
                          <div
                            style={{
                              backgroundColor: "var(--bg-input)",
                              border: "1px solid var(--border)",
                              borderRadius: 6,
                              padding: "8px 12px",
                              display: "flex",
                              flexWrap: "wrap",
                              gap: "8px 22px",
                              fontSize: "0.76rem",
                              fontFamily: "var(--font-mono)",
                            }}
                          >
                            <span>
                              <span style={{ color: "var(--text-dim)" }}>Name: </span>
                              <span style={{ color: "var(--text-main)" }}>{identityCard.name || "null"}</span>
                            </span>
                            <span>
                              <span style={{ color: "var(--text-dim)" }}>Email: </span>
                              <span style={{ color: "var(--info-text)" }}>{identityCard.email || "null"}</span>
                            </span>
                            <span>
                              <span style={{ color: "var(--text-dim)" }}>Role: </span>
                              <span style={{ color: "var(--success-text)" }}>{identityCard.role}</span>
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Section-wise /tools Directory */}
                      {showToolsDirectory && (
                        <div>
                          {toolSections.map((sec) =>
                            sec.items.length === 0 ? null : (
                              <div key={sec.title} style={{ marginBottom: 10 }}>
                                <div className="mcp-section-line">{sec.title}</div>
                                <div
                                  style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                                    gap: 8,
                                  }}
                                >
                                  {sec.items.map((item) => (
                                    <button
                                      key={item.command}
                                      type="button"
                                      className="mcp-cmd-card"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleSubmitText(item.command);
                                        if (!item.needsParam) {
                                          promptInputRef.current?.focus();
                                        }
                                      }}
                                    >
                                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                        <span
                                          style={{
                                            fontFamily: "var(--font-mono)",
                                            fontSize: "0.8rem",
                                            fontWeight: 500,
                                            color: "var(--info-text)",
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 7,
                                          }}
                                        >
                                          <span>{item.command}</span>
                                          {newToolsMap[item.command] && (
                                            <span
                                              title="Added within last 5 days"
                                              style={{
                                                fontSize: "0.58rem",
                                                fontWeight: 600,
                                                letterSpacing: "0.05em",
                                                color: "var(--success-text)",
                                                border: "1px solid var(--success-border)",
                                                backgroundColor: "var(--success-bg)",
                                                padding: "1px 5px",
                                                borderRadius: 3,
                                              }}
                                            >
                                              NEW
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          style={{
                                            fontFamily: "var(--font-mono)",
                                            fontSize: "0.66rem",
                                            color: item.superAdminOnly ? "var(--success-text)" : "var(--text-dim)",
                                          }}
                                        >
                                          {item.mcpTool}
                                        </span>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )
                          )}
                          <div
                            style={{
                              marginTop: 8,
                              fontSize: "0.71rem",
                              color: "var(--text-dim)",
                              fontFamily: "var(--font-mono)",
                            }}
                          >
                            Session: /whoami · /clear · /logout
                          </div>
                        </div>
                      )}

                      {/* Inline Interactive Tool Form Card */}
                      {toolForm && (
                        <SlashToolUiForm
                          command={toolForm.command}
                          toolName={toolForm.toolName}
                          description={toolForm.description}
                          disabled={slashExecuting}
                          onExecute={executeDirectMcpSlash}
                        />
                      )}

                      {/* Direct Slash Tool Result */}
                      {directTool && (
                        <McpToolCard
                          name={directTool.toolName}
                          args={directTool.args}
                          status={directTool.isError ? "error" : "completed"}
                          errorText={directTool.summary}
                          payload={directTool.payload}
                          durationMs={directTool.durationMs}
                        />
                      )}

                      {/* Live AI SDK Multi-Step Tool Execution Cards */}
                      {steps.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: leadText ? 8 : 0 }}>
                          {steps.map((step) => (
                            <McpToolCard
                              key={step.toolCallId}
                              name={step.name}
                              args={step.args}
                              status={
                                step.isRunning
                                  ? "running"
                                  : step.isFailed || step.isError
                                    ? "error"
                                    : "completed"
                              }
                              errorCode={step.errorCode}
                              errorText={step.errorText}
                              payload={step.payload}
                            />
                          ))}
                        </div>
                      )}

                      {/* Interactive Animated Loader */}
                      {loadingState && (
                        <McpLoadingIndicator
                          title={loadingState.title}
                          subtitle={loadingState.subtitle}
                          compact={loadingState.compact}
                          tasks={loadingState.tasks}
                        />
                      )}

                      {/* Text Output */}
                      {(leadText || (isActivelyStreaming && steps.length === 0)) && !showToolsDirectory && !loadingState && (
                        leadText ? (
                          <div
                            style={{
                              whiteSpace: "pre-line",
                              color: "var(--text-main)",
                              marginTop: directTool ? 8 : 0,
                            }}
                          >
                            {leadText}
                          </div>
                        ) : (
                          <McpLoadingIndicator
                            title="nexus-agent"
                            subtitle="Orchestrating MCP tools..."
                          />
                        )
                      )}

                      {/* Quick Reply Pills inside chat */}
                      {quickActions && quickActions.length > 0 && isLast && authStage !== "authenticated" && (
                        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                          {quickActions.map((act) => (
                            <button
                              key={act.value}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSubmitText(act.value);
                              }}
                              className="btn-secondary"
                              style={{
                                padding: "5px 12px",
                                fontSize: "0.76rem",
                                backgroundColor: "var(--bg-card)",
                                borderColor: "var(--border-strong)",
                                color: "var(--text-main)",
                              }}
                            >
                              {act.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {chatError && (
              <div
                style={{
                  backgroundColor: "var(--danger-bg)",
                  border: "1px solid var(--danger-border)",
                  color: "var(--danger-text)",
                  padding: "8px 12px",
                  borderRadius: 6,
                  fontSize: "0.78rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>{chatError.message}</span>
                <button
                  type="button"
                  onClick={() => clearChatError()}
                  className="btn-secondary"
                  style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                >
                  Dismiss
                </button>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Real-Time Filtered Command Popup (Docked Above Input Bar) */}
          {slashSuggestions.length > 0 && (
            <div
              style={{
                borderTop: "1px solid var(--border-strong)",
                backgroundColor: "var(--bg-card)",
                display: "flex",
                flexDirection: "column",
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "5px 22px",
                  borderBottom: "1px solid var(--border-subtle)",
                  backgroundColor: "var(--bg-input)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.66rem",
                  color: "var(--text-dim)",
                }}
              >
                <span>Commands ({slashSuggestions.length})</span>
                <span>↑/↓ navigate · Tab complete · Enter run · Esc close</span>
              </div>
              <div style={{ maxHeight: 200, overflowY: "auto" }}>
                {slashSuggestions.map((item, idx) => {
                  const isSelected = idx === Math.min(selectedSuggestIdx, slashSuggestions.length - 1);
                  return (
                    <button
                      key={item.command}
                      type="button"
                      ref={(el) => {
                        suggestItemRefs.current[idx] = el;
                      }}
                      onMouseEnter={() => {
                        keyboardSuggestNavRef.current = false;
                        setSelectedSuggestIdx(idx);
                      }}
                      onClick={() => {
                        void handleSubmitText(item.command);
                        promptInputRef.current?.focus();
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        border: "none",
                        borderLeft: `3px solid ${isSelected ? "var(--info-text)" : "transparent"}`,
                        borderBottom: "1px solid var(--border-subtle)",
                        backgroundColor: isSelected ? "var(--bg-card-subtle)" : "transparent",
                        padding: "7px 22px",
                        cursor: "pointer",
                        display: "grid",
                        gridTemplateColumns: "185px minmax(0, 1fr) auto",
                        alignItems: "center",
                        gap: 10,
                        fontFamily: "var(--font-mono)",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.75rem",
                          fontWeight: 500,
                          color: isSelected ? "var(--info-text)" : "var(--text-main)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span>{item.command}</span>
                        {newToolsMap[item.command] && (
                          <span
                            style={{
                              fontSize: "0.56rem",
                              fontWeight: 600,
                              color: "var(--success-text)",
                              border: "1px solid var(--success-border)",
                              backgroundColor: "var(--success-bg)",
                              padding: "0 4px",
                              borderRadius: 3,
                            }}
                          >
                            NEW
                          </span>
                        )}
                      </span>
                      <span
                        style={{
                          fontSize: "0.71rem",
                          color: "var(--text-muted)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontFamily: "sans-serif",
                        }}
                      >
                        {item.description}
                      </span>
                      <span
                        style={{
                          fontSize: "0.66rem",
                          color: item.superAdminOnly ? "var(--success-text)" : "var(--text-dim)",
                        }}
                      >
                        {item.mcpTool}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hacker Terminal Bottom Prompt Bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "11px 22px 11px 42px",
              backgroundColor: "var(--bg-card)",
              borderTop: "1px solid var(--border)",
              flexShrink: 0,
            }}
          >

            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.75rem",
                fontWeight: 500,
                color: "var(--success-text)",
                userSelect: "none",
                whiteSpace: "nowrap",
              }}
            >
              nexus@mcp:~$
            </span>
            <input
              ref={promptInputRef}
              type={isPasswordStage ? "password" : "text"}
              value={userInput}
              onChange={(e) => {
                setUserInput(e.target.value);
                setHistoryCursor(-1);
                setDismissedSuggestFor(null);
              }}
              onKeyDown={(e) => {
                // 1. Live `/` autocomplete popup controls
                if (slashSuggestions.length > 0) {
                  const safeIdx = Math.min(selectedSuggestIdx, slashSuggestions.length - 1);
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    keyboardSuggestNavRef.current = true;
                    setSelectedSuggestIdx((safeIdx + 1) % slashSuggestions.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    keyboardSuggestNavRef.current = true;
                    setSelectedSuggestIdx((safeIdx - 1 + slashSuggestions.length) % slashSuggestions.length);
                    return;
                  }
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const picked = slashSuggestions[safeIdx];
                    if (picked) {
                      setUserInput(picked.command);
                      setDismissedSuggestFor(picked.command);
                    }
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDismissedSuggestFor(userInput);
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    const picked = slashSuggestions[safeIdx];
                    void handleSubmitText(picked ? picked.command : undefined);
                    return;
                  }
                }

                // 2. Classic Terminal Up/Down History Navigation
                if (e.key === "ArrowUp" && authStage === "authenticated" && commandHistory.length > 0) {
                  e.preventDefault();
                  if (historyCursor === -1) {
                    historyDraftRef.current = userInput;
                  }
                  const nextIdx = Math.min(commandHistory.length - 1, historyCursor + 1);
                  setHistoryCursor(nextIdx);
                  setUserInput(commandHistory[nextIdx]);
                  return;
                }
                if (e.key === "ArrowDown" && historyCursor >= 0) {
                  e.preventDefault();
                  const nextIdx = historyCursor - 1;
                  if (nextIdx < 0) {
                    setHistoryCursor(-1);
                    setUserInput(historyDraftRef.current);
                  } else {
                    setHistoryCursor(nextIdx);
                    setUserInput(commandHistory[nextIdx]);
                  }
                  return;
                }

                if (e.key === "Enter") {
                  void handleSubmitText();
                }
              }}
              placeholder={inputPlaceholder}
              disabled={isBusy}
              autoFocus
              style={{
                flex: 1,
                backgroundColor: "var(--bg-input)",
                border: "1px solid var(--border-strong)",
                color: "var(--text-main)",
                padding: "9px 13px",
                borderRadius: 6,
                fontSize: "0.8rem",
                fontFamily: "var(--font-mono)",
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={() => {
                void handleSubmitText();
                promptInputRef.current?.focus();
              }}
              disabled={isBusy}
              className="btn-primary"
              style={{ padding: "9px 18px", fontSize: "0.78rem", fontFamily: "var(--font-mono)", borderRadius: 6 }}
            >
              {isBusy ? "Running..." : "Execute"}
            </button>
            {isStreaming && (
              <button
                type="button"
                onClick={() => stop()}
                className="btn-secondary"
                style={{ padding: "9px 12px", fontSize: "0.78rem", borderRadius: 6 }}
              >
                Stop
              </button>
            )}
          </div>
        </div>

        {/* Drag-to-Resize Splitter + Clean Collapsible Protocol Logs Drawer */}
        {showInspector && (
          <>
          <div
            role="separator"
            aria-orientation="vertical"
            title="Drag left or right to resize panel width"
            onMouseDown={(e) => {
              e.preventDefault();
              dragStartRef.current = { startX: e.clientX, startWidth: inspectorWidth };
              setIsResizing(true);
            }}
            className={`mcp-splitter ${isResizing ? "active" : ""}`}
          >
            <div className="mcp-splitter-bar" />
          </div>
          <div
            className="solid-panel"
            style={{
              width: inspectorWidth,
              flexShrink: 0,
              padding: 14,
              borderRadius: 8,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              height: "100%",
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setInspectorTab("wire")}
                  style={{
                    padding: "4px 10px",
                    fontSize: "0.72rem",
                    fontFamily: "var(--font-mono)",
                    borderRadius: 5,
                    cursor: "pointer",
                    backgroundColor: inspectorTab === "wire" ? "var(--info-bg)" : "var(--bg-input)",
                    border: `1px solid ${inspectorTab === "wire" ? "var(--info-border)" : "var(--border)"}`,
                    color: inspectorTab === "wire" ? "var(--info-text)" : "var(--text-muted)",
                  }}
                >
                  Protocol Logs ({wireLog.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab("payload")}
                  style={{
                    padding: "4px 10px",
                    fontSize: "0.72rem",
                    fontFamily: "var(--font-mono)",
                    borderRadius: 5,
                    cursor: "pointer",
                    backgroundColor: inspectorTab === "payload" ? "var(--info-bg)" : "var(--bg-input)",
                    border: `1px solid ${inspectorTab === "payload" ? "var(--info-border)" : "var(--border)"}`,
                    color: inspectorTab === "payload" ? "var(--info-text)" : "var(--text-muted)",
                  }}
                >
                  Last Payload
                </button>
              </div>
              {inspectorTab === "wire" && wireLog.length > 0 && (
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => {
                      const anyOpen = wireLog.some((e) => expandedWireIds[e.id]);
                      if (anyOpen) {
                        setExpandedWireIds({});
                      } else {
                        setExpandedWireIds(Object.fromEntries(wireLog.map((e) => [e.id, true])));
                      }
                    }}
                    className="btn-secondary"
                    style={{ padding: "3px 8px", fontSize: "0.68rem", fontFamily: "var(--font-mono)" }}
                  >
                    {wireLog.some((e) => expandedWireIds[e.id]) ? "Collapse" : "Expand"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedWireIds({});
                      clearMcpWireHistory();
                    }}
                    className="btn-secondary"
                    style={{ padding: "3px 8px", fontSize: "0.68rem" }}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {inspectorTab === "wire" ? (
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  backgroundColor: "var(--bg-input)",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                }}
              >
                {wireLog.length === 0 ? (
                  <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)", padding: "10px 12px" }}>
                    // Run any MCP tool to inspect live JSON-RPC traffic.
                  </div>
                ) : (
                  wireLog.map((entry, idx) => {
                    const isOpen = Boolean(expandedWireIds[entry.id]);
                    const jsonBundle = JSON.stringify({ params: entry.params, response: entry.response }, null, 2);
                    const targetLabel =
                      typeof (entry.params as any)?.name === "string"
                        ? (entry.params as any).name
                        : typeof (entry.params as any)?.pipeline === "string"
                          ? (entry.params as any).pipeline
                          : typeof (entry.params as any)?.uri === "string"
                            ? (entry.params as any).uri
                            : null;
                    const displayLabel = targetLabel || entry.method;
                    const isLastRow = idx === wireLog.length - 1;
                    return (
                      <div
                        key={entry.id}
                        style={{
                          borderBottom: isLastRow && !isOpen ? "none" : "1px solid var(--border-subtle)",
                          backgroundColor: isOpen ? "var(--bg-card-subtle)" : "transparent",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedWireIds((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                          }
                          style={{
                            width: "100%",
                            textAlign: "left",
                            background: "transparent",
                            border: "none",
                            padding: "7px 10px",
                            cursor: "pointer",
                            display: "grid",
                            gridTemplateColumns: "12px minmax(0, 1fr) 36px 52px 72px",
                            alignItems: "center",
                            gap: 6,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--text-dim)" }}>
                            {isOpen ? "▾" : "▸"}
                          </span>
                          <span
                            title={displayLabel}
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "0.72rem",
                              fontWeight: 500,
                              color: entry.isError ? "var(--danger-text)" : "var(--text-main)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {displayLabel}
                          </span>
                          <span
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "0.67rem",
                              fontWeight: 500,
                              color: entry.isError ? "var(--danger-text)" : "var(--success-text)",
                              textAlign: "right",
                            }}
                          >
                            {entry.isError ? "ERR" : "200"}
                          </span>
                          <span
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "0.66rem",
                              color: "var(--text-muted)",
                              textAlign: "right",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {entry.durationMs > 0 ? `${entry.durationMs}ms` : "—"}
                          </span>
                          <span
                            style={{
                              fontFamily: "var(--font-mono)",
                              fontSize: "0.65rem",
                              color: "var(--text-dim)",
                              textAlign: "right",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {entry.timestamp}
                          </span>
                        </button>

                        {isOpen && (
                          <div style={{ position: "relative", borderTop: "1px solid var(--border-subtle)" }}>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(jsonBundle);
                                setCopiedWireId(entry.id);
                                setTimeout(() => setCopiedWireId((curr) => (curr === entry.id ? null : curr)), 1500);
                              }}
                              className="btn-secondary"
                              style={{
                                position: "absolute",
                                top: 6,
                                right: 8,
                                zIndex: 2,
                                padding: "2px 7px",
                                fontSize: "0.63rem",
                                fontFamily: "var(--font-mono)",
                                opacity: 0.9,
                              }}
                            >
                              {copiedWireId === entry.id ? "Copied" : "Copy"}
                            </button>
                            <pre
                              style={{
                                margin: 0,
                                fontSize: "0.69rem",
                                color: "var(--text-secondary)",
                                backgroundColor: "var(--bg-page)",
                                padding: "10px 58px 10px 10px",
                                maxHeight: 240,
                                overflow: "auto",
                              }}
                            >
                              {jsonBundle}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                  {consoleMeta?.providerUsed ? `${consoleMeta.providerUsed} · ${consoleMeta.modelUsed}` : consoleMeta?.apiEndpoint || "Ready"}
                </div>
                <pre
                  style={{
                    backgroundColor: "var(--bg-input)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    padding: 10,
                    fontSize: "0.73rem",
                    color: "var(--text-secondary)",
                    overflow: "auto",
                    flex: 1,
                    margin: 0,
                  }}
                >
                  {getDisplayJson(consoleOutput)}
                </pre>
              </>
            )}
          </div>
          </>
        )}
      </div>

      {/* Bottom-Right Success / Error Popup Notification */}
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            right: 22,
            bottom: 22,
            zIndex: 60,
            maxWidth: 400,
            backgroundColor: "var(--bg-card)",
            border: `1px solid ${toast.kind === "success" ? "var(--success-border)" : "var(--danger-border)"}`,
            borderRadius: 7,
            padding: "10px 14px",
            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.78rem",
                fontWeight: 600,
                color: toast.kind === "success" ? "var(--success-text)" : "var(--danger-text)",
                flexShrink: 0,
              }}
            >
              {toast.kind === "success" ? "✔" : "✖"}
            </span>
            <span style={{ fontSize: "0.77rem", color: "var(--text-main)", lineHeight: 1.35 }}>
              {toast.message}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-dim)",
              cursor: "pointer",
              fontSize: "0.85rem",
              padding: "0 2px",
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
