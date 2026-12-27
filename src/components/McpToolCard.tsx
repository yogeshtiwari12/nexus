"use client";

import React from "react";
import { McpChatDataTable } from "./McpChatDataTable";

export interface McpToolCardProps {
  name: string;
  args?: Record<string, unknown>;
  status: "running" | "completed" | "error";
  errorCode?: string;
  errorText?: string;
  payload?: any;
  durationMs?: number;
  serverLabel?: string;
}

export function McpToolCard({
  name,
  status,
  errorCode,
  errorText,
  payload,
  durationMs,
  serverLabel = "nexus-hotel-mcp",
}: McpToolCardProps) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        backgroundColor: "var(--bg-input)",
        border: `1px solid ${status === "error" ? "var(--danger-border)" : "var(--border)"}`,
        borderRadius: 6,
        overflow: "hidden",
      }}
    >
      {/* Clean Minimal Tool Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          padding: "7px 11px",
          backgroundColor: "var(--bg-card-subtle)",
          borderBottom: status === "completed" && payload ? "1px solid var(--border-subtle)" : status === "error" ? "1px solid var(--border-subtle)" : "none",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span
            style={{
              fontSize: "0.66rem",
              fontFamily: "var(--font-mono)",
              color: "var(--text-dim)",
            }}
          >
            {serverLabel}
          </span>
          <span style={{ color: "var(--border-strong)", fontSize: "0.7rem" }}>·</span>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.77rem",
              fontWeight: 500,
              color: "var(--info-text)",
            }}
          >
            {name}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {typeof durationMs === "number" && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.67rem", color: "var(--text-dim)" }}>
              {durationMs}ms
            </span>
          )}
          {status === "running" && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--info-text)" }}>
              • running
            </span>
          )}
          {status === "error" && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.68rem", color: "var(--danger-text)" }}>
              • {errorCode || "ERR"}
            </span>
          )}
        </div>
      </div>

      {/* Card Body (Only Data Table or Error Message — Zero Clutter) */}
      {status === "error" && (
        <div
          style={{
            padding: "8px 11px",
            backgroundColor: "var(--danger-bg)",
            color: "var(--danger-text)",
            fontSize: "0.76rem",
          }}
        >
          {errorText || "MCP tool execution failed."}
        </div>
      )}

      {status === "completed" && payload && (
        <div style={{ padding: "2px 10px 9px 10px" }}>
          <McpChatDataTable payload={payload} />
        </div>
      )}
    </div>
  );
}
