export interface ToolResponsePayload extends Record<string, unknown> {
  success: boolean;
  errorCode?: string;
  message?: string;
}

/**
 * Formats a standard MCP CallToolResult containing both readable text JSON
 * and typed structuredContent, setting `isError: true` consistently on failures.
 */
export function cleanOptionalString(val?: string | null): string | undefined {
  const trimmed = typeof val === "string" ? val.trim() : "";
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isValidIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function isValidEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

/**
 * Computes whether a DB record's `createdAt` timestamp is within the last N days (default: 5 days).
 */
export function isNewRecord(createdAt?: Date | string | null, days = 5): boolean {
  if (!createdAt) return false;
  const ts = typeof createdAt === "string" ? new Date(createdAt).getTime() : createdAt.getTime();
  if (Number.isNaN(ts)) return false;
  const ageMs = Date.now() - ts;
  return ageMs >= -60_000 && ageMs <= days * 24 * 60 * 60 * 1000;
}

export function buildToolResult<T extends ToolResponsePayload>(
  payload: T,
  forceError?: boolean
) {
  const isError = forceError ?? !payload.success;
  return {
    ...(isError ? { isError: true } : {}),
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}
