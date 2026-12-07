import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

// The account's saved settings. Only the colour theme for now.
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;

  // A missing column (the SQL was not run yet) just means "light", so nothing else breaks
  const { data } = await getSupabase().from("users").select("dark_mode").eq("id", auth.userId).maybeSingle();
  return NextResponse.json({ darkMode: data?.dark_mode === true });
}

// Body: { darkMode: true | false }
export async function PATCH(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.darkMode !== "boolean") return fail("darkMode must be true or false");

    const { error } = await getSupabase()
      .from("users")
      .update({ dark_mode: body.darkMode })
      .eq("id", auth.userId);
    if (error) {
      const missing = error.code === "42703" || /dark_mode/.test(error.message);
      return fail(missing ? "Run the latest supabase_schema.sql in Supabase first" : error.message, 500);
    }
    return NextResponse.json({ darkMode: body.darkMode });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
