import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";
import { DEFAULT_BANKS } from "@/lib/types";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  name: string;
  sort_order: number;
}

function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

const sortRows = (rows: Row[]) =>
  rows.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

/** The user's banks. A user with none yet (new or existing account) gets the defaults. */
async function loadBanks(userId: string): Promise<Row[]> {
  const supabase = getSupabase();
  const read = async () => {
    const { data, error } = await supabase.from("banks").select("id, name, sort_order").eq("user_id", userId);
    if (error) throw new Error(error.message);
    return (data ?? []) as Row[];
  };

  let rows = await read();
  if (rows.length === 0) {
    // A concurrent request may seed at the same time; the unique (user_id, name)
    // constraint makes the loser fail harmlessly, so the error is ignored.
    await supabase
      .from("banks")
      .insert(DEFAULT_BANKS.map((name, i) => ({ user_id: userId, name, sort_order: i })));
    rows = await read();
  }
  return sortRows(rows);
}

function cleanName(value: unknown): string | null {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  return name && name.length <= 40 ? name : null;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  try {
    const rows = await loadBanks(auth.userId);
    return NextResponse.json({ banks: rows.map(({ id, name }) => ({ id, name })) });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Create: { name }
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body?.name);
    if (!name) return fail("Enter a bank name (max 40 characters)");

    const rows = await loadBanks(userId);
    if (rows.some((r) => sameName(r.name, name))) return fail("You already have a bank with that name", 409);
    if (rows.length >= 30) return fail("That's the maximum of 30 banks");

    const sort_order = rows.reduce((m, r) => Math.max(m, r.sort_order), -1) + 1;
    const { data, error } = await getSupabase()
      .from("banks")
      .insert({ user_id: userId, name, sort_order })
      .select("id, name")
      .single();
    if (error) {
      const dup = error.code === "23505";
      return fail(dup ? "You already have a bank with that name" : error.message, dup ? 409 : 500);
    }
    return NextResponse.json({ bank: data }, { status: 201 });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Rename: ?id=...  body { name }. Also renames it on the user's transactions.
export async function PATCH(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("Missing id");
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body?.name);
    if (!name) return fail("Enter a bank name (max 40 characters)");

    const rows = await loadBanks(userId);
    const current = rows.find((r) => r.id === id);
    if (!current) return fail("Bank not found", 404);
    if (rows.some((r) => r.id !== id && sameName(r.name, name))) {
      return fail("You already have a bank with that name", 409);
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("banks")
      .update({ name })
      .eq("id", id)
      .eq("user_id", userId)
      .select("id, name")
      .single();
    if (error) {
      const dup = error.code === "23505";
      return fail(dup ? "You already have a bank with that name" : error.message, dup ? 409 : 500);
    }

    if (name !== current.name) {
      const { error: moveError } = await supabase
        .from("transactions")
        .update({ bank: name })
        .eq("user_id", userId)
        .eq("bank", current.name);
      if (moveError) return fail(moveError.message, 500);
    }
    return NextResponse.json({ bank: data });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Delete: ?id=...&moveTo=<other bank name>. moveTo is required when the bank has transactions.
export async function DELETE(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return fail("Missing id");
    const moveTo = searchParams.get("moveTo");

    const rows = await loadBanks(userId);
    const current = rows.find((r) => r.id === id);
    if (!current) return fail("Bank not found", 404);
    if (rows.length <= 1) return fail("Keep at least one bank");

    const supabase = getSupabase();
    const { data: used, error: usedError } = await supabase
      .from("transactions")
      .select("id")
      .eq("user_id", userId)
      .eq("bank", current.name)
      .limit(5000);
    if (usedError) return fail(usedError.message, 500);

    const count = (used ?? []).length;
    if (count > 0) {
      if (!moveTo) {
        return fail(`"${current.name}" has ${count} transaction${count === 1 ? "" : "s"}. Choose where to move them.`, 409, {
          needsMove: true,
          count,
        });
      }
      const target = rows.find((r) => r.id !== id && r.name === moveTo);
      if (!target) return fail("Choose a different bank to move them to");
      const { error: moveError } = await supabase
        .from("transactions")
        .update({ bank: target.name })
        .eq("user_id", userId)
        .eq("bank", current.name);
      if (moveError) return fail(moveError.message, 500);
    }

    const { error } = await supabase.from("banks").delete().eq("id", id).eq("user_id", userId);
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
