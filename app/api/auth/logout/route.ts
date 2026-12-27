import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/auth";

// POST /api/auth/logout - Clear signed HttpOnly session cookie
export async function POST() {
  const response = NextResponse.json({
    success: true,
    message: "Session cleared. Reverted to anonymous guest.",
  });

  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });

  return response;
}
