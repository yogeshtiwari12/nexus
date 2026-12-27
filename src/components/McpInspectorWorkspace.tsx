"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  mcpCallTool,
  mcpGetPrompt,
  mcpReadJsonResource,
  type DiscoveredMcpPrompt,
  type DiscoveredMcpResource,
  type DiscoveredMcpTool,
} from "@/lib/mcpBrowserClient";
import { McpChatDataTable } from "./McpChatDataTable";

interface McpInspectorWorkspaceProps {
  mode: "tools" | "resources" | "prompts";
  tools: DiscoveredMcpTool[];
  resources: DiscoveredMcpResource[];
  prompts: DiscoveredMcpPrompt[];
  loading: boolean;
  onRefresh: () => void;
  onRunPromptInChat: (promptText: string) => void;
}

const fieldStyle: React.CSSProperties = {
  width: "100%",
  backgroundColor: "var(--bg-input)",
  border: "1px solid var(--border-strong)",
  color: "var(--text-main)",
  padding: "6px 9px",
  borderRadius: 5,
  fontSize: "0.78rem",
  fontFamily: "var(--font-mono)",
  outline: "none",
};

export function McpInspectorWorkspace({
  mode,
  tools,
  resources,
  prompts,
  loading,
  onRefresh,
  onRunPromptInChat,
}: McpInspectorWorkspaceProps) {
  // Tools tab state
  const [selectedToolName, setSelectedToolName] = useState<string>("");
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState("{}");
  const [toolRunning, setToolRunning] = useState(false);
  const [toolResult, setToolResult] = useState<{
    payload: any;
    isError: boolean;
    durationMs: number;
  } | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);

  // Resources tab state
  const [selectedUri, setSelectedUri] = useState<string>("");
  const [resourceLoading, setResourceLoading] = useState(false);
  const [resourceData, setResourceData] = useState<any>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);

  // Prompts tab state
  const [selectedPromptName, setSelectedPromptName] = useState<string>("");
  const [promptArgs, setPromptArgs] = useState<Record<string, string>>({});
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptPreview, setPromptPreview] = useState<{
    description?: string;
    messages: Array<{ role: string; text: string }>;
  } | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);

  useEffect(() => {
    if (tools.length > 0 && !tools.some((t) => t.name === selectedToolName)) {
      setSelectedToolName(tools[0].name);
      setFormValues({});
      setRawJsonText("{}");
      setToolResult(null);
      setToolError(null);
    }
  }, [tools, selectedToolName]);

  useEffect(() => {
    if (resources.length > 0 && !resources.some((r) => r.uri === selectedUri)) {
      setSelectedUri(resources[0].uri);
      setResourceData(null);
      setResourceError(null);
    }
  }, [resources, selectedUri]);

  useEffect(() => {
    if (prompts.length > 0 && !prompts.some((p) => p.name === selectedPromptName)) {
      setSelectedPromptName(prompts[0].name);
      setPromptArgs({});
      setPromptPreview(null);
      setPromptError(null);
    }
  }, [prompts, selectedPromptName]);

  const activeTool = useMemo(
    () => tools.find((t) => t.name === selectedToolName) || null,
    [tools, selectedToolName]
  );

  const activeResource = useMemo(
    () => resources.find((r) => r.uri === selectedUri) || null,
    [resources, selectedUri]
  );

  const activePrompt = useMemo(
    () => prompts.find((p) => p.name === selectedPromptName) || null,
    [prompts, selectedPromptName]
  );

  const schemaProps: Array<[string, any]> = useMemo(() => {
    const props = activeTool?.inputSchema?.properties;
    if (!props || typeof props !== "object") return [];
    return Object.entries(props);
  }, [activeTool]);

  const requiredFields: string[] = useMemo(() => {
    const req = activeTool?.inputSchema?.required;
    return Array.isArray(req) ? req : [];
  }, [activeTool]);

  const buildTypedArgsFromForm = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [key, propSchema] of schemaProps) {
      const raw = (formValues[key] ?? "").trim();
      if (!raw) continue;
      if (propSchema?.type === "number" || propSchema?.type === "integer") {
        const num = Number(raw);
        if (!Number.isNaN(num)) out[key] = num;
      } else if (propSchema?.type === "boolean") {
        out[key] = raw === "true";
      } else {
        out[key] = raw;
      }
    }
    return out;
  };

  const handleRunTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTool) return;
    setToolRunning(true);
    setToolError(null);
    try {
      let args: Record<string, unknown>;
      if (rawJsonMode) {
        args = JSON.parse(rawJsonText || "{}");
      } else {
        args = buildTypedArgsFromForm();
      }
      const res = await mcpCallTool(activeTool.name, args);
      setToolResult({
        payload: res.payload,
        isError: res.isError,
        durationMs: res.durationMs,
      });
    } catch (err: any) {
      setToolError(err?.message || "Failed to execute MCP tool");
    } finally {
      setToolRunning(false);
    }
  };

  const handleReadResource = async (uri: string) => {
    setSelectedUri(uri);
    setResourceLoading(true);
    setResourceError(null);
    try {
      const data = await mcpReadJsonResource(uri);
      setResourceData(data);
    } catch (err: any) {
      setResourceData(null);
      setResourceError(err?.message || "Failed to read resource");
    } finally {
      setResourceLoading(false);
    }
  };

  const handlePreviewPrompt = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activePrompt) return;
    setPromptLoading(true);
    setPromptError(null);
    try {
      const res = await mcpGetPrompt(activePrompt.name, promptArgs);
      setPromptPreview(res);
    } catch (err: any) {
      setPromptPreview(null);
      setPromptError(err?.message || "Failed to resolve prompt");
    } finally {
      setPromptLoading(false);
    }
  };

  if (mode === "tools") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 280px) minmax(0, 1fr)", flex: 1, minHeight: 0 }}>
        {/* Left Tools List */}
        <div style={{ borderRight: "1px solid var(--border)", overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "2px 4px 6px 4px" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              tools/list ({tools.length})
            </span>
            <button type="button" onClick={onRefresh} disabled={loading} className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.68rem" }}>
              {loading ? "..." : "Refresh"}
            </button>
          </div>
          {tools.map((t) => {
            const active = t.name === selectedToolName;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => {
                  setSelectedToolName(t.name);
                  setFormValues({});
                  setRawJsonText("{}");
                  setToolResult(null);
                  setToolError(null);
                }}
                style={{
                  textAlign: "left",
                  padding: "8px 10px",
                  borderRadius: 6,
                  cursor: "pointer",
                  backgroundColor: active ? "var(--bg-hover)" : "var(--bg-input)",
                  border: `1px solid ${active ? "var(--border-strong)" : "var(--border)"}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                }}
              >
                <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", fontWeight: 600, color: active ? "var(--info-text)" : "var(--text-main)" }}>
                  {t.name}
                </span>
                {t.title && <span style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>{t.title}</span>}
              </button>
            );
          })}
        </div>

        {/* Right Schema Runner + Output */}
        <div style={{ overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          {activeTool ? (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>
                <div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.92rem", fontWeight: 700, color: "var(--info-text)" }}>
                    {activeTool.name}
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 4, lineHeight: 1.45 }}>
                    {activeTool.description}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!rawJsonMode) {
                      setRawJsonText(JSON.stringify(buildTypedArgsFromForm(), null, 2));
                    }
                    setRawJsonMode((v) => !v);
                  }}
                  className="btn-secondary"
                  style={{ fontSize: "0.7rem", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}
                >
                  {rawJsonMode ? "Schema Form" : "Raw JSON"}
                </button>
              </div>

              <form onSubmit={handleRunTool} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {rawJsonMode ? (
                  <div>
                    <label style={{ display: "block", fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: 4 }}>
                      tools/call arguments JSON
                    </label>
                    <textarea
                      rows={5}
                      value={rawJsonText}
                      onChange={(e) => setRawJsonText(e.target.value)}
                      style={{ ...fieldStyle, resize: "vertical" }}
                    />
                  </div>
                ) : schemaProps.length === 0 ? (
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                    No parameters required (`{`{}`}`).
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                    {schemaProps.map(([key, prop]) => {
                      const isReq = requiredFields.includes(key);
                      const enumVals: string[] | undefined = Array.isArray(prop?.enum) ? prop.enum : undefined;
                      return (
                        <div key={key}>
                          <label style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: 3 }}>
                            <span style={{ fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                              {key}{isReq ? " *" : ""}
                            </span>
                            <span style={{ fontSize: "0.64rem", color: "var(--text-dim)" }}>{prop?.type || "string"}</span>
                          </label>
                          {enumVals ? (
                            <select
                              value={formValues[key] || ""}
                              onChange={(e) => setFormValues((prev) => ({ ...prev, [key]: e.target.value }))}
                              style={fieldStyle}
                            >
                              <option value="">-- optional --</option>
                              {enumVals.map((val) => (
                                <option key={val} value={val}>
                                  {val}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={prop?.type === "number" || prop?.type === "integer" ? "number" : "text"}
                              value={formValues[key] || ""}
                              onChange={(e) => setFormValues((prev) => ({ ...prev, [key]: e.target.value }))}
                              placeholder={prop?.description || key}
                              style={fieldStyle}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <button type="submit" disabled={toolRunning} className="btn-primary" style={{ fontSize: "0.78rem" }}>
                    {toolRunning ? "Calling tools/call..." : `Run ${activeTool.name}`}
                  </button>
                </div>
              </form>

              {toolError && (
                <div style={{ backgroundColor: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger-text)", padding: "8px 10px", borderRadius: 6, fontSize: "0.76rem" }}>
                  {toolError}
                </div>
              )}

              {toolResult && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className={`badge ${toolResult.isError ? "badge-failed" : "badge-completed"}`}>
                      {toolResult.isError ? toolResult.payload?.errorCode || "IS_ERROR" : "SUCCESS"}
                    </span>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.7rem", color: "var(--text-dim)" }}>
                      {toolResult.durationMs}ms · Streamable HTTP (/api/mcp)
                    </span>
                  </div>
                  {!toolResult.isError && <McpChatDataTable payload={toolResult.payload} />}
                  <pre style={{ margin: 0, backgroundColor: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 6, padding: 10, fontSize: "0.72rem", color: "var(--text-secondary)", maxHeight: 260, overflow: "auto" }}>
                    {JSON.stringify(toolResult.payload, null, 2)}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>Discovering MCP tools...</div>
          )}
        </div>
      </div>
    );
  }

  if (mode === "resources") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 300px) minmax(0, 1fr)", flex: 1, minHeight: 0 }}>
        <div style={{ borderRight: "1px solid var(--border)", overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "2px 4px 6px 4px" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              resources/list ({resources.length})
            </span>
            <button type="button" onClick={onRefresh} disabled={loading} className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.68rem" }}>
              {loading ? "..." : "Refresh"}
            </button>
          </div>
          {resources.map((r) => {
            const active = r.uri === selectedUri;
            return (
              <button
                key={r.uri}
                type="button"
                onClick={() => void handleReadResource(r.uri)}
                style={{
                  textAlign: "left",
                  padding: "9px 10px",
                  borderRadius: 6,
                  cursor: "pointer",
                  backgroundColor: active ? "var(--bg-hover)" : "var(--bg-input)",
                  border: `1px solid ${active ? "var(--border-strong)" : "var(--border)"}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                }}
              >
                <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.76rem", fontWeight: 600, color: active ? "var(--info-text)" : "var(--text-main)" }}>
                  {r.uri}
                </span>
                <span style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>{r.name}</span>
              </button>
            );
          })}
        </div>

        <div style={{ overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          {activeResource ? (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>
                <div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.9rem", fontWeight: 700, color: "var(--info-text)" }}>
                    {activeResource.uri}
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: 4 }}>
                    {activeResource.description}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReadResource(activeResource.uri)}
                  disabled={resourceLoading}
                  className="btn-primary"
                  style={{ fontSize: "0.76rem", whiteSpace: "nowrap" }}
                >
                  {resourceLoading ? "Reading..." : "resources/read"}
                </button>
              </div>

              {resourceError && (
                <div style={{ backgroundColor: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger-text)", padding: "8px 10px", borderRadius: 6, fontSize: "0.76rem" }}>
                  {resourceError}
                </div>
              )}

              {resourceData ? (
                <>
                  {Array.isArray(resourceData) && <McpChatDataTable payload={{ rooms: resourceData }} />}
                  {Array.isArray(resourceData?.tasks) && <McpChatDataTable payload={{ operations: resourceData.tasks, date: resourceData.date }} />}
                  <pre style={{ margin: 0, backgroundColor: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 6, padding: 12, fontSize: "0.73rem", color: "var(--text-secondary)", maxHeight: 420, overflow: "auto" }}>
                    {JSON.stringify(resourceData, null, 2)}
                  </pre>
                </>
              ) : (
                <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                  Click a resource or press `resources/read` to inspect live MCP resource contents.
                </div>
              )}
            </>
          ) : (
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No MCP resources discovered.</div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 280px) minmax(0, 1fr)", flex: 1, minHeight: 0 }}>
      <div style={{ borderRight: "1px solid var(--border)", overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "2px 4px 6px 4px" }}>
          <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
            prompts/list ({prompts.length})
          </span>
          <button type="button" onClick={onRefresh} disabled={loading} className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.68rem" }}>
            {loading ? "..." : "Refresh"}
          </button>
        </div>
        {prompts.map((p) => {
          const active = p.name === selectedPromptName;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => {
                setSelectedPromptName(p.name);
                setPromptArgs({});
                setPromptPreview(null);
                setPromptError(null);
              }}
              style={{
                textAlign: "left",
                padding: "9px 10px",
                borderRadius: 6,
                cursor: "pointer",
                backgroundColor: active ? "var(--bg-hover)" : "var(--bg-input)",
                border: `1px solid ${active ? "var(--border-strong)" : "var(--border)"}`,
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.77rem", fontWeight: 600, color: active ? "var(--info-text)" : "var(--text-main)" }}>
                {p.name}
              </span>
              {p.title && <span style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>{p.title}</span>}
            </button>
          );
        })}
      </div>

      <div style={{ overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        {activePrompt ? (
          <>
            <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.9rem", fontWeight: 700, color: "var(--info-text)" }}>
                {activePrompt.name}
              </div>
              <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: 4 }}>
                {activePrompt.description}
              </div>
            </div>

            <form onSubmit={handlePreviewPrompt} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {Array.isArray(activePrompt.arguments) && activePrompt.arguments.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                  {activePrompt.arguments.map((arg) => (
                    <div key={arg.name}>
                      <label style={{ display: "block", fontSize: "0.7rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)", marginBottom: 3 }}>
                        {arg.name}{arg.required ? " *" : ""}
                      </label>
                      <input
                        type="text"
                        value={promptArgs[arg.name] || ""}
                        onChange={(e) => setPromptArgs((prev) => ({ ...prev, [arg.name]: e.target.value }))}
                        placeholder={arg.description || arg.name}
                        style={fieldStyle}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                  No prompt arguments required.
                </div>
              )}

              <div style={{ display: "flex", gap: 8 }}>
                <button type="submit" disabled={promptLoading} className="btn-secondary" style={{ fontSize: "0.76rem" }}>
                  {promptLoading ? "Loading..." : "Preview prompts/get"}
                </button>
                {promptPreview?.messages?.[0]?.text && (
                  <button
                    type="button"
                    onClick={() => onRunPromptInChat(promptPreview.messages[0].text)}
                    className="btn-primary"
                    style={{ fontSize: "0.76rem" }}
                  >
                    Run Prompt in Chat →
                  </button>
                )}
              </div>
            </form>

            {promptError && (
              <div style={{ backgroundColor: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger-text)", padding: "8px 10px", borderRadius: 6, fontSize: "0.76rem" }}>
                {promptError}
              </div>
            )}

            {promptPreview && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {promptPreview.messages.map((m, idx) => (
                  <div key={idx} style={{ backgroundColor: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 6, padding: 10 }}>
                    <div style={{ fontSize: "0.66rem", fontFamily: "var(--font-mono)", color: "var(--text-dim)", textTransform: "uppercase", marginBottom: 4 }}>
                      role: {m.role}
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-main)", lineHeight: 1.5 }}>{m.text}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No MCP prompts discovered.</div>
        )}
      </div>
    </div>
  );
}
