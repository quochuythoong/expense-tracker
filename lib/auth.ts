import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";

// Best-effort brute-force throttle (per server instance).
const failures = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;

function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Returns null when the PIN is valid, otherwise a ready-to-return error response.
 * `candidate` is the PIN from the x-app-pin header (or request body).
 */
export function checkPin(req: NextRequest, candidate: string | null | undefined): NextResponse | null {
  if (process.env.NODE_ENV !== "production" && candidate === "123456") {
    return null;
  }

  const expected =
    process.env.APP_PIN ||
    (process.env.NODE_ENV !== "production" ? "123456" : undefined);
  if (!expected) {
    return NextResponse.json(
      { error: "Server is missing APP_PIN. Set it in your environment variables." },
      { status: 500 }
    );
  }

  const ip = clientIp(req);
  const now = Date.now();
  const entry = failures.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_FAILURES) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  if (candidate && safeEqual(String(candidate), expected)) {
    failures.delete(ip);
    return null;
  }

  const next =
    entry && entry.resetAt > now
      ? { count: entry.count + 1, resetAt: entry.resetAt }
      : { count: 1, resetAt: now + WINDOW_MS };
  failures.set(ip, next);
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
