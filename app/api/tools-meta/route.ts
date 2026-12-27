import { NextResponse } from "next/server";
import { prisma } from "@/db";
import { isNewRecord } from "@/tools/response";

export const dynamic = "force-dynamic";

/**
 * Returns DB-backed `isNew` flags (true when `addedAt` is within the last 5 days).
 * Falls back to raw SQL if an older HMR-cached PrismaClient lacks the `toolMetadata` delegate.
 */
export async function GET() {
  try {
    const delegate = (prisma as unknown as Record<string, any>).toolMetadata;
    const rows: Array<{ command: string; addedAt: Date | string }> =
      typeof delegate?.findMany === "function"
        ? await delegate.findMany({ select: { command: true, addedAt: true } })
        : await prisma.$queryRaw<Array<{ command: string; addedAt: Date }>>`
            SELECT "command", "addedAt" FROM "ToolMetadata"
          `;

    const newTools: Record<string, boolean> = {};
    for (const row of rows) {
      newTools[row.command] = isNewRecord(row.addedAt, 5);
    }
    return NextResponse.json({ success: true, newTools });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, newTools: {}, error: err?.message || "Failed to load tool metadata" },
      { status: 500 }
    );
  }
}
