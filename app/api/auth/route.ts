import { NextRequest, NextResponse } from "next/server";
import {
  checkPin,
  clearFailures,
  clearSessionCookie,
  getUserId,
  hashPassword,
  isThrottled,
  recordFailure,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

// Who am I? (used on app start to restore the session)
export async function GET(req: NextRequest) {
  const uid = getUserId(req);
  if (!uid) return fail("Not logged in", 401);
  const { data } = await getSupabase().from("users").select("id, username").eq("id", uid).maybeSingle();
  if (!data) return fail("Not logged in", 401);
  return NextResponse.json({ user: data });
}

// action = "register" | "login" | "logout"
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");

    if (action === "logout") {
      const res = NextResponse.json({ ok: true });
      clearSessionCookie(res);
      return res;
    }

    const username = String(body?.username ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    if (!username || username.length > 30) return fail("Enter a username (max 30 characters)");
    if (password.length < 4 || password.length > 200) return fail("Password must be at least 4 characters");

    const supabase = getSupabase();

    if (action === "register") {
      // The family code (APP_PIN) stops strangers from creating accounts
      const denied = checkPin(req, body?.familyCode);
      if (denied) {
        return denied.status === 401 ? fail("Wrong family code", 401) : denied;
      }
      const { data, error } = await supabase
        .from("users")
        .insert({ username, password_hash: hashPassword(password) })
        .select("id, username")
        .single();
      if (error) {
        return error.code === "23505" ? fail("That username is already taken", 409) : fail(error.message, 500);
      }
      const res = NextResponse.json({ user: data }, { status: 201 });
      setSessionCookie(res, data.id);
      return res;
    }

    if (action === "login") {
      if (isThrottled(req)) return fail("Too many attempts. Try again later.", 429);
      const { data } = await supabase
        .from("users")
        .select("id, username, password_hash")
        .eq("username", username)
        .maybeSingle();
      if (!data || !verifyPassword(password, data.password_hash)) {
        recordFailure(req);
        return fail("Wrong username or password", 401);
      }
      clearFailures(req);
      const res = NextResponse.json({ user: { id: data.id, username: data.username } });
      setSessionCookie(res, data.id);
      return res;
    }

    return fail("Unknown action");
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
