"use client";

import React, { useEffect, useMemo, useState } from "react";

export interface LoadingTaskItem {
  name: string;
  status: "running" | "done" | "error";
  durationMs?: number;
}

export interface McpLoadingData {
  title: string;
  subtitle?: string;
  compact?: boolean;
  tasks?: LoadingTaskItem[];
}

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function getRotatingPhrases(title: string, subtitle?: string, hasTasks?: boolean): string[] {
  const lower = title.toLowerCase();
  if (lower.includes("auth")) {
    return [
      subtitle || "Verifying session credentials...",
      "Checking RBAC clearance...",
      "Syncing secure token...",
    ];
  }
  if (lower.includes("dashboard") || hasTasks) {
    return [
      subtitle || "Dispatching parallel MCP tools...",
      "Aggregating rooms, bookings & operations...",
      "Computing live DB occupancy & ratios...",
      "Rendering multi-chart telemetry...",
    ];
  }
  if (lower.includes("agent")) {
    return [
      "Analyzing intent & context...",
      "Selecting optimal MCP tool chain...",
      "Executing Streamable HTTP calls...",
      "Synthesizing structured output...",
    ];
  }
  return [
    subtitle || "Connecting over Streamable HTTP...",
    "Validating Zod input schema...",
    "Querying PostgreSQL records...",
    "Formatting structured response...",
  ];
}

export function McpLoadingIndicator({
  title,
  subtitle,
  compact = false,
  tasks,
}: McpLoadingData) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [frameIdx, setFrameIdx] = useState(0);
  const [phraseIdx, setPhraseIdx] = useState(0);

  const phrases = useMemo(
    () => getRotatingPhrases(title, subtitle, Boolean(tasks && tasks.length > 0)),
    [title, subtitle, tasks]
  );

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - start), 100);
    const spin = setInterval(() => setFrameIdx((i) => (i + 1) % BRAILLE_FRAMES.length), 85);
    const rotate = setInterval(() => setPhraseIdx((i) => (i + 1) % phrases.length), 1500);
    return () => {
      clearInterval(timer);
      clearInterval(spin);
      clearInterval(rotate);
    };
  }, [phrases.length]);

  const doneCount = tasks ? tasks.filter((t) => t.status !== "running").length : 0;
  const activePhrase = phrases[phraseIdx % phrases.length];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 0 : 8 }}>
      {/* Modern CLI Spinner + Rotating Status Verb + Elapsed Timer */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.9rem",
              lineHeight: 1,
              color: "var(--info-text)",
              width: 12,
              textAlign: "center",
              flexShrink: 0,
            }}
          >
            {BRAILLE_FRAMES[frameIdx]}
          </span>

          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.75rem",
              fontWeight: 500,
              color: "var(--info-text)",
              flexShrink: 0,
            }}
          >
            {title}
          </span>

          <span
            key={activePhrase}
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.72rem",
              color: "var(--text-muted)",
              animation: "mcp-phrase-in 0.22s ease-out",
            }}
          >
            {activePhrase}
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: "var(--font-mono)",
            fontSize: "0.69rem",
            color: "var(--text-dim)",
          }}
        >
          {tasks && tasks.length > 0 && (
            <span style={{ color: "var(--success-text)" }}>
              {doneCount}/{tasks.length}
            </span>
          )}
          <span>[{(elapsedMs / 1000).toFixed(1)}s]</span>
        </div>
      </div>

      {/* Live Ghost-Trail Multi-Tool Chips (e.g. /dashboard) */}
      {tasks && tasks.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {tasks.map((t) => {
            const isDone = t.status === "done";
            const isErr = t.status === "error";
            return (
              <span
                key={t.name}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.68rem",
                  padding: "2px 8px",
                  borderRadius: 4,
                  backgroundColor: "var(--bg-input)",
                  border: `1px solid ${
                    isDone ? "var(--success-border)" : isErr ? "var(--danger-border)" : "var(--border)"
                  }`,
                  color: isDone
                    ? "var(--success-text)"
                    : isErr
                      ? "var(--danger-text)"
                      : "var(--text-muted)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <span>{isDone ? "✔" : isErr ? "✖" : BRAILLE_FRAMES[frameIdx]}</span>
                <span>{t.name}</span>
                {typeof t.durationMs === "number" && (
                  <span style={{ color: "var(--text-dim)" }}>{t.durationMs}ms</span>
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* Subtle Shimmer Preview */}
      {!compact && (
        <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingTop: 2 }}>
          <div className="mcp-shimmer-line" style={{ height: 7, width: "100%" }} />
          <div className="mcp-shimmer-line" style={{ height: 7, width: "78%" }} />
        </div>
      )}
    </div>
  );
}
