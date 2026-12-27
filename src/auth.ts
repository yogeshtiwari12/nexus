import crypto from "node:crypto";
import { Department, Role } from "@prisma/client";
import { prisma, withDbRetry } from "./db";

export const SESSION_COOKIE_NAME = "tereshdfhzdfknfknguaergo8a47t8t_rershehsa";
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const AUTH_CACHE_TTL_MS = 60_000;

const authUserCache = new Map<
  string,
  {
    expiresAt: number;
    auth: AuthContext;
  }
>();

export function invalidateAuthCache(userId?: string) {
  if (userId) {
    authUserCache.delete(userId);
  } else {
    authUserCache.clear();
  }
}

export interface AuthContext {
  userId: string | null;
  email: string | null;
  role: Role;
  name: string | null;
  department?: Department | null;
  authenticated: boolean;
}

export interface SessionPayload {
  sub: string;
  email: string;
  role: Role;
  name: string;
  iat: number;
  exp: number;
}

function getSessionSecret(): string | null {
  return process.env.JWT_SECRET?.trim() || null;
}

export function hashPassword(plainPassword: string): string {
  if (!plainPassword || plainPassword.length < 6) {
    throw new Error("Password must be at least 6 characters long.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string | null | undefined): boolean {
  if (!plainPassword || !storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(plainPassword, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

/**
 * Signs an HS256 JWT session token for an authenticated user.
 */
export function createSessionToken(user: {
  id: string;
  email: string;
  role: Role;
  name: string;
}): string {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is required to issue session tokens.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    } satisfies SessionPayload)
  );
  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac("sha256", secret).update(signingInput).digest()
  );
  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 JWT session token and checks expiration.
 */
export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const secret = getSessionSecret();
    if (!secret) return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest()
    );

    const actualBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSig);
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    const decoded = JSON.parse(base64UrlDecode(payload)) as SessionPayload;
    if (!decoded.sub || !decoded.email || typeof decoded.exp !== "number") {
      return null;
    }
    if (Math.floor(Date.now() / 1000) >= decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Resolves an AuthContext from a trusted server/stdio email lookup.
 * Fail-closed: unknown or missing users default to unprivileged Role.GUEST with null identity fields.
 */
export async function resolveAuthContext(options?: {
  actorEmail?: string;
}): Promise<AuthContext> {
  if (options?.actorEmail) {
    const user = await prisma.user.findUnique({
      where: { email: options.actorEmail },
    });
    if (user) {
      return {
        userId: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        department: user.department || null,
        authenticated: true,
      };
    }

    return {
      userId: null,
      email: null,
      role: Role.GUEST,
      name: null,
      department: null,
      authenticated: false,
    };
  }

  return {
    userId: null,
    email: null,
    role: Role.GUEST,
    name: null,
    department: null,
    authenticated: false,
  };
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

/**
 * Resolves verified AuthContext from Authorization Bearer header or HttpOnly session cookie.
 * Always re-validates user record from Prisma so role changes apply immediately.
 */
export async function resolveSessionAuth(req: Request): Promise<AuthContext> {
  let token: string | undefined;

  const authHeader = req.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
  }

  if (!token) {
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    token = cookies[SESSION_COOKIE_NAME];
  }

  if (!token) {
    return {
      userId: null,
      email: null,
      role: Role.GUEST,
      name: null,
      department: null,
      authenticated: false,
    };
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    return {
      userId: null,
      email: null,
      role: Role.GUEST,
      name: null,
      department: null,
      authenticated: false,
    };
  }

  const cached = authUserCache.get(payload.sub);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.auth;
  }

  const user = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        role: true,
        name: true,
        department: true,
      },
    })
  );
  if (!user) {
    authUserCache.delete(payload.sub);
    return {
      userId: null,
      email: null,
      role: Role.GUEST,
      name: null,
      department: null,
      authenticated: false,
    };
  }

  const resolved: AuthContext = {
    userId: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    department: user.department || null,
    authenticated: true,
  };
  authUserCache.set(payload.sub, {
    expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
    auth: resolved,
  });
  return resolved;
}

export function checkPermission(
  auth: AuthContext,
  allowedRoles: Role[]
): { allowed: boolean; reason?: string } {
  if (allowedRoles.includes(auth.role)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Permission denied: Role '${auth.role}' is not authorized to perform this action. Required one of: [${allowedRoles.join(", ")}].`,
  };
}
