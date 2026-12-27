import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { prisma } from "@/db";
import { checkPermission, resolveSessionAuth } from "@/auth";

export const dynamic = "force-dynamic";

// GET /api/auth/users - List verified database users (requires staff/admin auth; no hardcoded dummy accounts)
export async function GET(req: NextRequest) {
  try {
    const auth = await resolveSessionAuth(req);
    const perm = checkPermission(auth, [Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF]);
    if (!auth.authenticated || !perm.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: perm.reason || "Authentication required to list users.",
        },
        { status: 403 }
      );
    }

    const users = await prisma.user.findMany({
      orderBy: { role: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        phone: true,
      },
    });

    return NextResponse.json({
      success: true,
      total: users.length,
      users,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to list users" },
      { status: 500 }
    );
  }
}
