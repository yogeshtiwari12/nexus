import { PrismaClient } from "@prisma/client";

declare global {
  var prisma: PrismaClient | undefined;
}

const existingPrisma = global.prisma;
const hasLatestModels = Boolean(
  existingPrisma && typeof (existingPrisma as unknown as Record<string, any>).toolMetadata?.findMany === "function"
);

export const prisma = hasLatestModels ? existingPrisma! : new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  global.prisma = prisma;
}

function isTransientDbDisconnect(err: any): boolean {
  const code = String(err?.code || "");
  const msg = String(err?.message || "");
  return (
    code === "P1017" ||
    code === "P1001" ||
    code === "P2024" ||
    /server has closed the connection|unexpected EOF|connection.*closed|timed out fetching a new connection/i.test(
      msg
    )
  );
}

/**
 * Retries a single Prisma operation once if remote pooled PostgreSQL drops an idle TLS socket.
 */
export async function withDbRetry<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err: any) {
    if (!isTransientDbDisconnect(err)) {
      throw err;
    }
    await prisma.$disconnect().catch(() => {});
    await new Promise((r) => setTimeout(r, 150));
    return op();
  }
}
