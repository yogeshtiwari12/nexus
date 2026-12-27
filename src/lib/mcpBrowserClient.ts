"use client";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface DiscoveredMcpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, any>;
}

export interface DiscoveredMcpResource {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
}

export interface DiscoveredMcpPrompt {
  name: string;
  title?: string;
  description?: string;
  arguments?: Array<{
    name: string;
    description?: string;
    required?: boolean;
  }>;
}

export interface McpServerSnapshot {
  serverInfo: { name?: string; version?: string };
  capabilities: Record<string, unknown>;
  tools: DiscoveredMcpTool[];
  resources: DiscoveredMcpResource[];
  prompts: DiscoveredMcpPrompt[];
}

export interface McpWireLogEntry {
  id: string;
  timestamp: string;
  transport: string;
  method: string;
  params: Record<string, unknown>;
  response: unknown;
  isError: boolean;
  durationMs: number;
}

const wireLogHistory: McpWireLogEntry[] = [];
const wireListeners = new Set<(entries: McpWireLogEntry[]) => void>();

export function recordMcpWireEvent(entry: Omit<McpWireLogEntry, "id" | "timestamp">) {
  const full: McpWireLogEntry = {
    id: `rpc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString(),
    ...entry,
  };
  wireLogHistory.unshift(full);
  if (wireLogHistory.length > 60) {
    wireLogHistory.length = 60;
  }
  for (const listener of wireListeners) {
    listener([...wireLogHistory]);
  }
  return full;
}

export function getMcpWireHistory(): McpWireLogEntry[] {
  return [...wireLogHistory];
}

export function subscribeMcpWireLog(listener: (entries: McpWireLogEntry[]) => void): () => void {
  wireListeners.add(listener);
  listener([...wireLogHistory]);
  return () => {
    wireListeners.delete(listener);
  };
}

export function clearMcpWireHistory() {
  wireLogHistory.length = 0;
  for (const listener of wireListeners) {
    listener([]);
  }
}

let sharedClientState: { client: Client; transport: StreamableHTTPClientTransport } | null = null;
let sharedClientConnecting: Promise<Client> | null = null;

async function getSharedMcpClient(): Promise<Client> {
  if (sharedClientState) return sharedClientState.client;
  if (sharedClientConnecting) return sharedClientConnecting;

  sharedClientConnecting = (async () => {
    const endpoint = new URL("/api/mcp", window.location.origin);
    const transport = new StreamableHTTPClientTransport(endpoint, {
      requestInit: {
        credentials: "include",
      },
    });
    const client = new Client({
      name: "hotel-dashboard-browser-client",
      version: "1.0.0",
    });
    transport.onclose = () => {
      if (sharedClientState?.client === client) {
        sharedClientState = null;
      }
    };
    transport.onerror = () => {
      if (sharedClientState?.client === client) {
        sharedClientState = null;
      }
    };
    await client.connect(transport);
    sharedClientState = { client, transport };
    return client;
  })();

  try {
    return await sharedClientConnecting;
  } finally {
    sharedClientConnecting = null;
  }
}

export async function resetMcpBrowserClient() {
  const prev = sharedClientState;
  sharedClientState = null;
  sharedClientConnecting = null;
  if (prev) {
    await prev.client.close().catch(() => {});
    await prev.transport.close().catch(() => {});
  }
}

/**
 * Runs an operation against `/api/mcp` using a warm persistent MCP Client over Streamable HTTP.
 * Automatically reconnects once if the transport closes, eliminating per-call handshake latency.
 */
export async function withMcpBrowserClient<T>(
  fn: (client: Client) => Promise<T>
): Promise<T> {
  try {
    const client = await getSharedMcpClient();
    return await fn(client);
  } catch (err: any) {
    const msg = String(err?.message || "");
    // Retry once on transport/connection reset, never re-running timeouts
    if (!msg.includes("timed out")) {
      await resetMcpBrowserClient();
      const freshClient = await getSharedMcpClient();
      return await fn(freshClient);
    }
    throw err;
  }
}

export async function mcpListTools(): Promise<DiscoveredMcpTool[]> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const res = await client.listTools();
    const tools = res.tools.map((t) => ({
      name: t.name,
      title: (t as any).title,
      description: t.description,
      inputSchema: t.inputSchema as Record<string, any> | undefined,
    }));
    recordMcpWireEvent({
      transport: "Streamable HTTP (/api/mcp)",
      method: "tools/list",
      params: {},
      response: { count: tools.length, tools: tools.map((t) => t.name) },
      isError: false,
      durationMs: Math.round(performance.now() - start),
    });
    return tools;
  });
}

export async function mcpListResources(): Promise<DiscoveredMcpResource[]> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const res = await client.listResources();
    const resources = res.resources.map((r) => ({
      uri: r.uri,
      name: r.name,
      title: (r as any).title,
      description: r.description,
      mimeType: r.mimeType,
    }));
    recordMcpWireEvent({
      transport: "Streamable HTTP (/api/mcp)",
      method: "resources/list",
      params: {},
      response: { count: resources.length, uris: resources.map((r) => r.uri) },
      isError: false,
      durationMs: Math.round(performance.now() - start),
    });
    return resources;
  });
}

export async function mcpListPrompts(): Promise<DiscoveredMcpPrompt[]> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const res = await client.listPrompts();
    const prompts = res.prompts.map((p) => ({
      name: p.name,
      title: (p as any).title,
      description: p.description,
      arguments: p.arguments,
    }));
    recordMcpWireEvent({
      transport: "Streamable HTTP (/api/mcp)",
      method: "prompts/list",
      params: {},
      response: { count: prompts.length, prompts: prompts.map((p) => p.name) },
      isError: false,
      durationMs: Math.round(performance.now() - start),
    });
    return prompts;
  });
}

export async function mcpGetServerSnapshot(): Promise<McpServerSnapshot> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const serverInfo = client.getServerVersion() || { name: "hotel-management-mcp", version: "1.0.0" };
    const capabilities = (client.getServerCapabilities() || {}) as Record<string, unknown>;
    const [tRes, rRes, pRes] = await Promise.all([
      client.listTools(),
      client.listResources(),
      client.listPrompts(),
    ]);

    const tools = tRes.tools.map((t) => ({
      name: t.name,
      title: (t as any).title,
      description: t.description,
      inputSchema: t.inputSchema as Record<string, any> | undefined,
    }));
    const resources = rRes.resources.map((r) => ({
      uri: r.uri,
      name: r.name,
      title: (r as any).title,
      description: r.description,
      mimeType: r.mimeType,
    }));
    const prompts = pRes.prompts.map((p) => ({
      name: p.name,
      title: (p as any).title,
      description: p.description,
      arguments: p.arguments,
    }));

    recordMcpWireEvent({
      transport: "Streamable HTTP (/api/mcp)",
      method: "initialize + discover",
      params: {},
      response: {
        serverInfo,
        capabilities,
        toolsCount: tools.length,
        resourcesCount: resources.length,
        promptsCount: prompts.length,
      },
      isError: false,
      durationMs: Math.round(performance.now() - start),
    });

    return { serverInfo, capabilities, tools, resources, prompts };
  });
}

export async function mcpReadJsonResource<T = any>(uri: string): Promise<T> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    try {
      const res = await client.readResource({ uri });
      const textContent = res.contents?.find((c: any) => typeof c.text === "string") as
        | { text: string }
        | undefined;
      if (!textContent?.text) {
        throw new Error(`Empty MCP resource content for ${uri}`);
      }
      const parsed = JSON.parse(textContent.text) as T;
      recordMcpWireEvent({
        transport: "Streamable HTTP (/api/mcp)",
        method: "resources/read",
        params: { uri },
        response: parsed,
        isError: false,
        durationMs: Math.round(performance.now() - start),
      });
      return parsed;
    } catch (err: any) {
      recordMcpWireEvent({
        transport: "Streamable HTTP (/api/mcp)",
        method: "resources/read",
        params: { uri },
        response: { error: err?.message || "Failed to read resource" },
        isError: true,
        durationMs: Math.round(performance.now() - start),
      });
      throw err;
    }
  });
}

export async function mcpGetPrompt(
  name: string,
  args: Record<string, string> = {}
): Promise<{ description?: string; messages: Array<{ role: string; text: string }> }> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const cleanedArgs = Object.fromEntries(
      Object.entries(args).filter(([, v]) => typeof v === "string" && v.trim().length > 0)
    );
    try {
      const res = await client.getPrompt({ name, arguments: cleanedArgs });
      const messages = (res.messages || []).map((m: any) => ({
        role: m.role,
        text: typeof m.content?.text === "string" ? m.content.text : JSON.stringify(m.content),
      }));
      const out = { description: res.description, messages };
      recordMcpWireEvent({
        transport: "Streamable HTTP (/api/mcp)",
        method: "prompts/get",
        params: { name, arguments: cleanedArgs },
        response: out,
        isError: false,
        durationMs: Math.round(performance.now() - start),
      });
      return out;
    } catch (err: any) {
      recordMcpWireEvent({
        transport: "Streamable HTTP (/api/mcp)",
        method: "prompts/get",
        params: { name, arguments: cleanedArgs },
        response: { error: err?.message || "Failed to get prompt" },
        isError: true,
        durationMs: Math.round(performance.now() - start),
      });
      throw err;
    }
  });
}

function unwrapToolCallResponse(raw: any): { payload: any; isError: boolean } {
  let payload: any =
    raw.structuredContent && typeof raw.structuredContent === "object"
      ? raw.structuredContent
      : undefined;

  if (!payload && Array.isArray(raw.content)) {
    const firstText = raw.content.find((c: any) => c.type === "text") as
      | { type: "text"; text: string }
      | undefined;
    if (firstText?.text) {
      try {
        payload = JSON.parse(firstText.text);
      } catch {
        payload = { success: !raw.isError, message: firstText.text };
      }
    }
  }

  if (!payload) {
    payload = { success: !raw.isError };
  }

  const isError = Boolean(raw.isError || payload.success === false);
  return { payload, isError };
}

function callToolWithTimeout(
  client: Client,
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs = 15_000
) {
  return Promise.race([
    client.callTool({ name: toolName, arguments: args }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${toolName} timed out after ${timeoutMs}ms`)), timeoutMs)
    ),
  ]);
}

export async function mcpCallTool(
  toolName: string,
  args: Record<string, unknown> = {}
): Promise<{ payload: any; isError: boolean; raw: any; durationMs: number }> {
  return withMcpBrowserClient(async (client) => {
    const start = performance.now();
    const raw = await callToolWithTimeout(client, toolName, args);
    const { payload, isError } = unwrapToolCallResponse(raw);
    const durationMs = Math.round(performance.now() - start);

    recordMcpWireEvent({
      transport: "Streamable HTTP (/api/mcp)",
      method: "tools/call",
      params: { name: toolName, arguments: args },
      response: payload,
      isError,
      durationMs,
    });

    return { payload, isError, raw, durationMs };
  });
}

export interface BatchToolCallSpec {
  name: string;
  args: Record<string, unknown>;
}

export interface BatchToolCallResult {
  name: string;
  payload: any;
  isError: boolean;
  durationMs: number;
}

/**
 * Executes multiple MCP tool calls over ONE shared Streamable HTTP session (`initialize` once)
 * with bounded concurrency so DB connection pools stay fast and responsive.
 */
export async function mcpCallToolsBatch(
  calls: BatchToolCallSpec[],
  options?: {
    concurrency?: number;
    timeoutMs?: number;
    onItemDone?: (result: BatchToolCallResult) => void;
  }
): Promise<BatchToolCallResult[]> {
  const concurrency = Math.max(1, options?.concurrency ?? 1);
  const timeoutMs = options?.timeoutMs ?? 10_000;

  return withMcpBrowserClient(async (client) => {
    const results: BatchToolCallResult[] = new Array(calls.length);
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < calls.length) {
        const idx = nextIndex++;
        const spec = calls[idx];
        const start = performance.now();
        let entry: BatchToolCallResult;

        try {
          const raw = await callToolWithTimeout(client, spec.name, spec.args, timeoutMs);
          const { payload, isError } = unwrapToolCallResponse(raw);
          entry = {
            name: spec.name,
            payload,
            isError,
            durationMs: Math.round(performance.now() - start),
          };
        } catch (err: any) {
          entry = {
            name: spec.name,
            payload: {
              success: false,
              errorCode: "TOOL_TIMEOUT",
              message: err?.message || `Failed to run ${spec.name}`,
            },
            isError: true,
            durationMs: Math.round(performance.now() - start),
          };
        }

        recordMcpWireEvent({
          transport: "Streamable HTTP (/api/mcp)",
          method: "tools/call",
          params: { name: spec.name, arguments: spec.args },
          response: entry.payload,
          isError: entry.isError,
          durationMs: entry.durationMs,
        });

        results[idx] = entry;
        options?.onItemDone?.(entry);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, calls.length) }, () => worker()));
    return results;
  });
}
