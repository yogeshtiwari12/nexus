import { NextRequest, NextResponse } from "next/server";
import { resolveSessionAuth } from "@/auth";

export const dynamic = "force-dynamic";

// GET /api/auth/me - Return verified session identity derived from HttpOnly cookie or Bearer token
export async function GET(req: NextRequest) {
  const auth = await resolveSessionAuth(req);
  return NextResponse.json({
    authenticated: auth.authenticated,
    user: {
      id: auth.userId || null,
      name: auth.name || null,
      email: auth.email || null,
      role: auth.role,
      department: auth.department || null,
    },
  });
}
