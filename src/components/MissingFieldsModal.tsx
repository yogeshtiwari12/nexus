"use client";

import React from "react";

export interface MissingFieldDescriptor {
  key: string;
  label: string;
  type?: "text" | "email" | "number" | "date" | "password" | "select";
  placeholder?: string;
  hint?: string;
  options?: string[];
}

interface MissingFieldsModalProps {
  open: boolean;
  command: string;
  fields: MissingFieldDescriptor[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  submitting?: boolean;
}

export function MissingFieldsModal({
  open,
  command,
  fields,
  values,
  onChange,
  onConfirm,
  onCancel,
  submitting,
}: MissingFieldsModalProps) {
  if (!open || fields.length === 0) return null;

  const stillMissing = fields.some((f) => !(values[f.key] || "").trim());

  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(3, 6, 10, 0.78)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 520,
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--warning-border)",
          borderRadius: 10,
          overflow: "hidden",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.65)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 16px",
            backgroundColor: "var(--warning-bg)",
            borderBottom: "1px solid var(--warning-border)",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge badge-pending">REQUIRED</span>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.84rem",
                fontWeight: 700,
                color: "var(--warning-text)",
              }}
            >
              Missing Details for {command}
            </span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            style={{
              background: "none",
              border: "none",
              color: "var(--text-muted)",
              fontFamily: "var(--font-mono)",
              fontSize: "0.8rem",
              cursor: "pointer",
            }}
          >
            [ESC]
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
            Data save karne ke liye neeche di gayi {fields.length} required detail(s) missing hain. Yahin fill karke save karein:
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: "50vh", overflowY: "auto" }}>
            {fields.map((f) => {
              const val = values[f.key] || "";
              return (
                <div
                  key={f.key}
                  style={{
                    backgroundColor: "var(--bg-input)",
                    border: `1px solid ${val.trim() ? "var(--success-border)" : "var(--border-strong)"}`,
                    borderRadius: 6,
                    padding: "9px 11px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <label
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: val.trim() ? "var(--success-text)" : "var(--warning-text)",
                      }}
                    >
                      {f.label} *
                    </label>
                    {f.hint && (
                      <span style={{ fontSize: "0.68rem", color: "var(--text-dim)" }}>{f.hint}</span>
                    )}
                  </div>

                  {f.type === "select" && Array.isArray(f.options) ? (
                    <select
                      value={val}
                      onChange={(e) => onChange(f.key, e.target.value)}
                      style={{
                        width: "100%",
                        backgroundColor: "var(--bg-page)",
                        border: "1px solid var(--border)",
                        color: "var(--text-main)",
                        padding: "7px 10px",
                        borderRadius: 5,
                        fontSize: "0.82rem",
                        fontFamily: "var(--font-mono)",
                        outline: "none",
                      }}
                    >
                      <option value="">Select {f.label}...</option>
                      {f.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type || "text"}
                      value={val}
                      onChange={(e) => onChange(f.key, e.target.value)}
                      placeholder={f.placeholder || `Enter ${f.label.toLowerCase()}...`}
                      style={{
                        width: "100%",
                        backgroundColor: "var(--bg-page)",
                        border: "1px solid var(--border)",
                        color: "var(--text-main)",
                        padding: "7px 10px",
                        borderRadius: 5,
                        fontSize: "0.82rem",
                        fontFamily: "var(--font-mono)",
                        outline: "none",
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 4 }}>
            <button type="button" onClick={onCancel} className="btn-secondary" style={{ fontSize: "0.78rem" }}>
              Cancel
            </button>
            <button
              type="button"
              disabled={stillMissing || submitting}
              onClick={onConfirm}
              className="btn-primary"
              style={{ fontSize: "0.78rem" }}
            >
              {submitting ? "Saving..." : "Complete & Save →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
