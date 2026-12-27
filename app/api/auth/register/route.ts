import { NextRequest, NextResponse } from "next/server";
import { Department, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/db";
import {
  createSessionToken,
  hashPassword,
  resolveSessionAuth,
  SESSION_COOKIE_NAME,
} from "@/auth";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  email: z.string().trim().email("Valid email required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  phone: z.string().trim().optional().nullable(),
  role: z.nativeEnum(Role).optional(),
  department: z.nativeEnum(Department).optional().nullable(),
});

// POST /api/auth/register - Register a new user with scrypt-hashed password (no dummy defaults)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerSchema.parse(body);
    const normalizedEmail = parsed.email.toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const existingUserCount = await prisma.user.count();
    const caller = await resolveSessionAuth(req);

    let assignedRole: Role = Role.GUEST;
    let assignedDepartment: Department | null = null;

    if (existingUserCount === 0) {
      // First-time bootstrap: allow creating the initial administrator or requested role
      assignedRole = parsed.role || Role.SUPER_ADMIN;
      assignedDepartment = parsed.department || (assignedRole === Role.SUPER_ADMIN ? Department.MANAGEMENT : null);
    } else if (parsed.role && parsed.role !== Role.GUEST) {
      if (!caller.authenticated || caller.role !== Role.SUPER_ADMIN) {
        return NextResponse.json(
          {
            success: false,
            error: "Only an authenticated SUPER_ADMIN can assign privileged staff/admin roles.",
          },
          { status: 403 }
        );
      }
      assignedRole = parsed.role;
      assignedDepartment = parsed.department || null;
    }

    const passwordHash = hashPassword(parsed.password);
    const user = await prisma.user.create({
      data: {
        name: parsed.name,
        email: normalizedEmail,
        passwordHash,
        role: assignedRole,
        department: assignedDepartment,
        phone: parsed.phone || null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        phone: true,
      },
    });

    const token = createSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    const response = NextResponse.json(
      {
        success: true,
        message: `Account created for ${user.name} (${user.role}).`,
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department || null,
          phone: user.phone || null,
        },
      },
      { status: 201 }
    );

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Registration failed" },
      { status: 400 }
    );
  }
}
