import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { getSupabase } from "./supabaseServer";

/* ------------------------------ helpers ------------------------------ */

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/* --------------------- brute-force throttle (per instance) --------------------- */

const failures = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;

export function isThrottled(req: NextRequest): boolean {
  const e = failures.get(clientIp(req));
  return !!e && e.resetAt > Date.now() && e.count >= MAX_FAILURES;
}

export function recordFailure(req: NextRequest) {
  const ip = clientIp(req);
  const now = Date.now();
  const e = failures.get(ip);
  failures.set(
    ip,
    e && e.resetAt > now
      ? { count: e.count + 1, resetAt: e.resetAt }
      : { count: 1, resetAt: now + WINDOW_MS }
  );
}

export function clearFailures(req: NextRequest) {
  failures.delete(clientIp(req));
}

/** Alias used by the shortcut endpoint. */
export const isBlocked = isThrottled;

/* ----------------- family code / shortcut key (APP_PIN) ----------------- */

/**
 * APP_PIN is now the "family code": it protects the iOS Shortcut endpoint
 * (/api/parse) and is required to create an account.
 * Returns null when valid, otherwise a ready-to-return error response.
 */
export function checkPin(req: NextRequest, candidate: string | null | undefined): NextResponse | null {
  const expected = process.env.APP_PIN;
  if (!expected) {
    return NextResponse.json({ error: "Server is missing APP_PIN." }, { status: 500 });
  }
  if (isThrottled(req)) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }
  if (candidate && safeEqual(String(candidate), expected)) {
    clearFailures(req);
    return null;
  }
  recordFailure(req);
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/* ------------------------------ passwords ------------------------------ */

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = String(stored).split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Check a username + password. Returns the user id, or null. Used by the shortcut endpoint. */
export async function authenticateCredentials(username: string, password: string): Promise<string | null> {
  const name = username.trim().toLowerCase();
  if (!name || !password) return null;
  const { data } = await getSupabase()
    .from("users")
    .select("id, password_hash")
    .eq("username", name)
    .maybeSingle();
  if (!data || !verifyPassword(password, data.password_hash)) return null;
  return data.id as string;
}

/* ------------------------------- sessions ------------------------------- */

const COOKIE = "session";
const SESSION_DAYS = 90;

function secret(): string {
  const s =
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY;
  if (!s) throw new Error("Missing SESSION_SECRET (or SUPABASE_SERVICE_ROLE_KEY).");
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function makeSession(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 86_400_000 })
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function readSession(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof uid === "string" && typeof exp === "number" && exp > Date.now() ? uid : null;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: NextResponse, userId: string) {
  res.cookies.set(COOKIE, makeSession(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(COOKIE, "", { path: "/", maxAge: 0 });
}

export function getUserId(req: NextRequest): string | null {
  return readSession(req.cookies.get(COOKIE)?.value);
}

/** For data routes: the logged-in user's id, or a 401 response. */
export function requireUser(req: NextRequest): { userId: string } | NextResponse {
  const userId = getUserId(req);
  if (!userId) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  return { userId };
}
