import { NextRequest, NextResponse } from "next/server";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  stepCountIs,
  streamText,
  type ModelMessage,
  type UIMessage,
} from "ai";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resolveSessionAuth } from "@/auth";
import { createHotelMcpServer } from "@/mcp/server";
import {
  buildModelCandidates,
  buildSystemPrompt,
  compactStepMessagesForLlm,
  countRequestedSteps,
  formatChainFlowReply,
  formatToolStepSummary,
  isModelSafetyRefusal,
  logModelTelemetry,
  unwrapMcpCallResult,
  type McpToolSummary,
  type ToolExecutionStep,
} from "@/lib/aiMcpAgent";

export const dynamic = "force-dynamic";

interface ChatHistoryTurn {
  role: "user" | "assistant";
  text: string;
}

// -----------------------------------------------------------------------------
// Shared Metadata Payload Builder (Zero Duplication Across Stream/JSON)
// -----------------------------------------------------------------------------

function buildChatMetaPayload(params: {
  prompt: string;
  executedTools: ToolExecutionStep[];
  reply: string;
  explanation: string;
  discoveredToolCount: number;
  modelUsed: string | null;
  providerUsed: string | null;
  modelTier: string | null;
  modelUsageIndex: number;
  totalModelsCount: number;
  remainingModelsList: string[];
  agentMeta?: Record<string, any> | null;
}) {
  const { executedTools } = params;
  const lastTool = executedTools[executedTools.length - 1];
  const primaryTool = executedTools[0];
  const isAnyError = executedTools.some((t) => t.isError);
  const errorObj = executedTools.find((t) => t.isError);
  const idx = params.modelUsageIndex;
  const ordinalUsed = idx > 0 ? `${idx}${idx === 1 ? "st" : idx === 2 ? "nd" : idx === 3 ? "rd" : "th"}` : null;

  return {
    success: true,
    prompt: params.prompt,
    selectedTool:
      executedTools.length > 1
        ? executedTools.map((t) => t.name).join(" → ")
        : primaryTool?.name || null,
    executedTools,
    toolFlow: {
      isChain: executedTools.length > 1,
      totalSteps: executedTools.length,
      pipeline: executedTools.map((t) => t.name).join(" -> ") || null,
      steps: executedTools,
    },
    toolArguments: primaryTool?.args || null,
    discoveredToolCount: params.discoveredToolCount,
    explanation: params.explanation,
    mcpResponse: lastTool?.result || params.agentMeta || { success: true, reply: params.reply },
    isError: isAnyError,
    errorCode: errorObj?.errorCode || null,
    errorMessage: errorObj?.result?.message || null,
    reply: params.reply,
    modelUsed: params.modelUsed || null,
    providerUsed: params.providerUsed || null,
    modelTier: params.modelTier || null,
    modelUsageIndex: idx,
    totalModelsCount: params.totalModelsCount,
    ordinalUsed,
    remainingFallbackModelsCount: Math.max(0, params.totalModelsCount - idx),
    remainingModelsList: params.remainingModelsList,
  };
}

function compactUiMessagesForModel(uiMessages: UIMessage[]): UIMessage[] {
  const recent = uiMessages
    .filter((m) => m.id !== "welcome-msg" && !m.id?.startsWith("logout_"))
    .slice(-5);

  return recent.map((m, idx) => {
    const isLatestTurn = idx === recent.length - 1;
    if (m.role !== "assistant" || isLatestTurn || !Array.isArray(m.parts)) {
      return m;
    }

    // Drop bulky historical JSON tool payloads from earlier turns to stay well below small TPM caps
    const textOnly = m.parts
      .filter((p: any) => p?.type === "text" && typeof p.text === "string")
      .map((p: any) => p.text)
      .join(" ")
      .trim()
      .slice(0, 350);

    return {
      ...m,
      parts: [{ type: "text", text: textOnly || "Completed previous MCP request." }],
    } as UIMessage;
  });
}

function extractUserPromptFromUiMessages(uiMessages: UIMessage[]): string {
  for (let i = uiMessages.length - 1; i >= 0; i--) {
    const m = uiMessages[i];
    if (m.role !== "user") continue;
    if (Array.isArray(m.parts)) {
      const text = m.parts
        .filter((p: any) => p?.type === "text" && typeof p.text === "string")
        .map((p: any) => p.text)
        .join(" ")
        .trim();
      if (text) return text;
    }
    if (typeof (m as any).content === "string" && (m as any).content.trim()) {
      return (m as any).content.trim();
    }
  }
  return "";
}

// -----------------------------------------------------------------------------
// POST /api/chat — Supports BOTH AI SDK UI Streaming (`messages[]`) & JSON (`prompt`)
// -----------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  let mcpClient: MCPClient | null = null;
  let mcpServer: ReturnType<typeof createHotelMcpServer> | null = null;

  try {
    const body = await req.json();
    const isUiStreamRequest = Array.isArray(body?.messages);
    const uiMessages = isUiStreamRequest ? (body.messages as UIMessage[]) : [];
    const prompt = isUiStreamRequest ? extractUserPromptFromUiMessages(uiMessages) : body?.prompt;
    const rawHistory = Array.isArray(body?.history) ? body.history : [];

    if (!prompt || typeof prompt !== "string") {
      return NextResponse.json({ error: "Prompt or messages array is required" }, { status: 400 });
    }

    const history: ChatHistoryTurn[] = rawHistory
      .filter(
        (h: any) =>
          h &&
          (h.role === "user" || h.role === "assistant") &&
          typeof h.text === "string" &&
          h.text.trim().length > 0
      )
      .slice(-4)
      .map((h: any) => ({ role: h.role, text: h.text.slice(0, 350) }));

    // 1. Resolve verified session identity (never from untrusted body)
    const auth = await resolveSessionAuth(req);

    // 2. Connect @ai-sdk/mcp Client <-> McpServer over InMemoryTransport
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    mcpServer = createHotelMcpServer(auth);
    await mcpServer.connect(serverTransport);

    mcpClient = await createMCPClient({
      transport: clientTransport as any,
      name: "hotel-web-ai-host",
      version: "1.0.0",
    });

    // 3. Auto-discover live tools & convert directly to AI SDK ToolSet
    const [listResult, aiTools] = await Promise.all([
      mcpClient.listTools(),
      mcpClient.tools(),
    ]);
    const mcpToolSummaries: McpToolSummary[] = listResult.tools.map((t) => ({
      name: t.name,
      description: t.description,
    }));

    const systemPrompt = buildSystemPrompt(auth, mcpToolSummaries);
    let baseMessages: ModelMessage[];
    if (isUiStreamRequest) {
      try {
        baseMessages = await convertToModelMessages(compactUiMessagesForModel(uiMessages), {
          tools: aiTools,
          ignoreIncompleteToolCalls: true,
        });
      } catch {
        baseMessages = [{ role: "user", content: prompt }];
      }
    } else {
      baseMessages = [
        ...history.map((h) => ({ role: h.role, content: h.text })),
        { role: "user", content: prompt },
      ];
    }

    const expectedStepCount = countRequestedSteps(prompt);
    const candidates = buildModelCandidates();
    const totalCandidates = candidates.length;

    // -------------------------------------------------------------------------
    // STREAMING MODE (AI SDK UI `useChat` -> `createUIMessageStreamResponse`)
    // -------------------------------------------------------------------------
    if (isUiStreamRequest) {
      const activeClient = mcpClient;
      const activeServer = mcpServer;
      mcpClient = null; // ownership transferred into stream execute finally
      mcpServer = null;

      const stream = createUIMessageStream({
        execute: async ({ writer }) => {
          try {
            let streamServed = false;

            for (let i = 0; i < candidates.length; i++) {
              const candidate = candidates[i];
              const remainingList = candidates
                .slice(i + 1)
                .map((c) => `${c.providerLabel} (${c.id})`);
              let committed = false;
              let streamResultRef: { steps: PromiseLike<any> } | null = null;
              const pendingToolCalls = new Map<string, string>();

              try {
                const isMulti = expectedStepCount > 1 || /[,;]|\band\b/i.test(prompt);
                const streamTimeoutMs =
                  candidate.providerLabel === "Google Gemini"
                    ? isMulti
                      ? 38000
                      : 22000
                    : isMulti
                      ? 42000
                      : 26000;
                const streamResult = streamText({
                  model: candidate.model,
                  system: systemPrompt,
                  messages: baseMessages,
                  tools: aiTools,
                  prepareStep: compactStepMessagesForLlm as any,
                  stopWhen: stepCountIs(10),
                  maxOutputTokens: 1536,
                  temperature: 0.2,
                  maxRetries: 0,
                  abortSignal: AbortSignal.timeout(streamTimeoutMs),
                });
                streamResultRef = streamResult;

                const uiStream = streamResult.toUIMessageStream({
                  sendFinish: false,
                });
                const reader = uiStream.getReader();
                const buffered: any[] = [];
                let failedEarly = false;
                let midStreamError = false;
                let bufferedText = "";

                const trackChunk = (chunk: any) => {
                  if (!chunk || typeof chunk !== "object") return;
                  if (chunk.type === "tool-input-start" || chunk.type === "tool-input-available") {
                    if (typeof chunk.toolCallId === "string") {
                      pendingToolCalls.set(chunk.toolCallId, String(chunk.toolName || "tool"));
                    }
                  } else if (
                    chunk.type === "tool-output-available" ||
                    chunk.type === "tool-output-error" ||
                    chunk.type === "tool-input-error"
                  ) {
                    if (typeof chunk.toolCallId === "string") {
                      pendingToolCalls.delete(chunk.toolCallId);
                    }
                  }
                };

                while (true) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  if (!value) continue;

                  if (value.type === "error") {
                    if (!committed) {
                      failedEarly = true;
                      await reader.cancel().catch(() => { });
                      break;
                    }
                    midStreamError = true;
                    await reader.cancel().catch(() => { });
                    break;
                  }

                  trackChunk(value);

                  if (!committed) {
                    buffered.push(value);
                    if (value.type === "text-delta" && typeof value.delta === "string") {
                      bufferedText += value.delta;
                      if (bufferedText.length >= 48) {
                        if (isModelSafetyRefusal(bufferedText)) {
                          failedEarly = true;
                          await reader.cancel().catch(() => { });
                          break;
                        }
                        committed = true;
                        for (const b of buffered) writer.write(b);
                        buffered.length = 0;
                      }
                    } else if (
                      value.type === "tool-input-available" ||
                      value.type === "tool-output-available"
                    ) {
                      committed = true;
                      for (const b of buffered) writer.write(b);
                      buffered.length = 0;
                    }
                  } else {
                    writer.write(value);
                  }
                }

                if (failedEarly) {
                  console.warn(`[AI SDK UI Stream] ${candidate.providerLabel} (${candidate.id}) fell back.`);
                  continue;
                }

                if (!committed) {
                  if (!bufferedText.trim() || isModelSafetyRefusal(bufferedText)) {
                    continue;
                  }
                  committed = true;
                  for (const b of buffered) writer.write(b);
                }

                const [steps, finalText] = await Promise.all([
                  Promise.resolve(streamResult.steps).catch(() => []),
                  Promise.resolve(streamResult.text).catch(() => ""),
                ]);
                const rawToolResults = (steps || []).flatMap((s: any) => s.toolResults || []);
                for (const [tcId] of pendingToolCalls.entries()) {
                  const matched = rawToolResults.find((tr: any) => tr?.toolCallId === tcId);
                  if (matched) {
                    writer.write({ type: "tool-output-available", toolCallId: tcId, output: matched.output } as any);
                  } else {
                    writer.write({
                      type: "tool-output-error",
                      toolCallId: tcId,
                      errorText: "Tool execution timed out before finishing.",
                    } as any);
                  }
                }
                pendingToolCalls.clear();

                const executedTools: ToolExecutionStep[] = rawToolResults.map((tr: any, idx: number) => {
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

                const resolvedReply = formatChainFlowReply(executedTools, finalText);
                if (midStreamError && !finalText.trim() && executedTools.length > 0) {
                  const fallbackTextId = `mcp_summary_${Date.now()}`;
                  writer.write({ type: "text-start", id: fallbackTextId });
                  writer.write({ type: "text-delta", id: fallbackTextId, delta: resolvedReply });
                  writer.write({ type: "text-end", id: fallbackTextId });
                }

                const meta = buildChatMetaPayload({
                  prompt,
                  executedTools,
                  reply: resolvedReply,
                  explanation:
                    executedTools.length > 1
                      ? `AI SDK UI Stream (${candidate.providerLabel} · ${candidate.id}) executed ${executedTools.length} tools.`
                      : `AI SDK UI Stream (${candidate.providerLabel} · ${candidate.id}) completed.`,
                  discoveredToolCount: mcpToolSummaries.length,
                  modelUsed: candidate.id,
                  providerUsed: `${candidate.providerLabel} (AI SDK Stream)`,
                  modelTier: candidate.tier,
                  modelUsageIndex: candidate.index,
                  totalModelsCount: totalCandidates,
                  remainingModelsList: remainingList,
                });

                logModelTelemetry(`${candidate.providerLabel} (${candidate.id})`, candidate.index, totalCandidates);
                writer.write({ type: "data-mcp-meta", data: meta } as any);
                writer.write({ type: "finish", finishReason: "stop" });
                streamServed = true;
                break;
              } catch (err: any) {
                console.warn(
                  `[AI SDK UI Stream] ${candidate.providerLabel} (${candidate.id}) failed:`,
                  err?.message || err
                );
                if (committed) {
                  const steps = streamResultRef
                    ? await Promise.resolve(streamResultRef.steps).catch(() => [])
                    : [];
                  const rawToolResults = (steps || []).flatMap((s: any) => s.toolResults || []);
                  for (const [tcId] of pendingToolCalls.entries()) {
                    const matched = rawToolResults.find((tr: any) => tr?.toolCallId === tcId);
                    if (matched) {
                      writer.write({ type: "tool-output-available", toolCallId: tcId, output: matched.output } as any);
                    } else {
                      writer.write({
                        type: "tool-output-error",
                        toolCallId: tcId,
                        errorText: err?.message || "Stream interrupted mid-execution.",
                      } as any);
                    }
                  }
                  const executedTools: ToolExecutionStep[] = rawToolResults.map((tr: any, idx: number) => {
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
                  const meta = buildChatMetaPayload({
                    prompt,
                    executedTools,
                    reply: executedTools.length > 0 ? formatChainFlowReply(executedTools) : "Request interrupted mid-stream.",
                    explanation: `Stream completed with partial interruption (${err?.message || "timeout"}).`,
                    discoveredToolCount: mcpToolSummaries.length,
                    modelUsed: candidate.id,
                    providerUsed: `${candidate.providerLabel} (AI SDK Stream)`,
                    modelTier: candidate.tier,
                    modelUsageIndex: candidate.index,
                    totalModelsCount: totalCandidates,
                    remainingModelsList: remainingList,
                  });
                  writer.write({ type: "data-mcp-meta", data: meta } as any);
                  writer.write({ type: "finish", finishReason: "stop" });
                  streamServed = true;
                  break;
                }
              }
            }

            if (!streamServed) {
              writer.write({ type: "start" });
              writer.write({
                type: "error",
                errorText:
                  candidates.length === 0
                    ? "No AI API keys configured (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY required)."
                    : "All configured cloud LLM providers failed or timed out.",
              });
              writer.write({ type: "finish", finishReason: "error" });
            }
          } finally {
            await activeClient.close().catch(() => { });
            await activeServer.close().catch(() => { });
          }
        },
      });

      return createUIMessageStreamResponse({ stream });
    }

    // -------------------------------------------------------------------------
    // JSON MODE (Direct REST / CLI / API Calls via `{ prompt }`)
    // -------------------------------------------------------------------------
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const remainingList = candidates
        .slice(i + 1)
        .map((c) => `${c.providerLabel} (${c.id})`);

      try {
        const isMulti = expectedStepCount > 1 || /[,;]|\band\b/i.test(prompt);
        const timeoutMs =
          candidate.providerLabel === "Google Gemini"
            ? isMulti
              ? 35000
              : 22000
            : isMulti
              ? 40000
              : 25000;
        let result = await generateText({
          model: candidate.model,
          system: systemPrompt,
          messages: baseMessages,
          tools: aiTools,
          prepareStep: compactStepMessagesForLlm as any,
          stopWhen: stepCountIs(10),
          maxOutputTokens: 1536,
          temperature: 0.2,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(timeoutMs),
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
                content: `You ran ${rawToolResults.length} tool(s), which appears fewer than the ${expectedStepCount} requested parts of the original request. Execute any remaining requested MCP tools now before giving your final reply.`,
              },
            ],
            tools: aiTools,
            stopWhen: stepCountIs(8),
            maxOutputTokens: 1536,
            temperature: 0.2,
            maxRetries: 0,
            abortSignal: AbortSignal.timeout(25000),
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
            errorCode: payload.errorCode,
            summary: formatToolStepSummary(tr.toolName, payload, isError),
            result: payload,
          };
        });

        const finalText = result.text?.trim() || "";
        if (executedTools.length === 0 && isModelSafetyRefusal(finalText)) {
          continue;
        }
        if (executedTools.length === 0 && !finalText) {
          continue;
        }

        logModelTelemetry(`${candidate.providerLabel} (${candidate.id})`, candidate.index, totalCandidates);
        const formattedReply = formatChainFlowReply(executedTools, finalText);

        return NextResponse.json(
          buildChatMetaPayload({
            prompt,
            executedTools,
            reply: formattedReply,
            explanation:
              executedTools.length > 1
                ? `Vercel AI SDK (${candidate.providerLabel} · ${candidate.id}) executed ${executedTools.length}-step MCP flow.`
                : `Vercel AI SDK (${candidate.providerLabel} · ${candidate.id}) completed.`,
            discoveredToolCount: mcpToolSummaries.length,
            modelUsed: candidate.id,
            providerUsed: `${candidate.providerLabel} (AI SDK)`,
            modelTier: candidate.tier,
            modelUsageIndex: candidate.index,
            totalModelsCount: totalCandidates,
            remainingModelsList: remainingList,
            agentMeta: {
              success: true,
              agent: `${candidate.providerLabel} (${candidate.id})`,
              modelResponse: formattedReply,
            },
          })
        );
      } catch (err: any) {
        console.warn(`[AI SDK] ${candidate.providerLabel} (${candidate.id}) failed:`, err?.message || err);
      }
    }

    return NextResponse.json(
      {
        success: false,
        prompt,
        selectedTool: null,
        executedTools: [],
        toolFlow: null,
        toolArguments: null,
        mcpResponse: null,
        modelUsed: null,
        providerUsed: null,
        error:
          candidates.length === 0
            ? "No AI API keys configured (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY required)."
            : "All configured cloud LLM providers failed or timed out.",
      },
      { status: 503 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to process chat prompt" },
      { status: 500 }
    );
  } finally {
    await mcpClient?.close().catch(() => { });
    await mcpServer?.close().catch(() => { });
  }
}
