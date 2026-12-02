import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";
import { DEFAULT_CATEGORIES, PALETTE_KEYS } from "@/lib/types";

export const dynamic = "force-dynamic";

const COLUMNS = "id, name, color, sort_order";

interface Row {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

function fail(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

const sortRows = (rows: Row[]) =>
  rows.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

/** The user's categories. A user with none yet (new or existing account) gets the defaults. */
async function loadCategories(userId: string): Promise<Row[]> {
  const supabase = getSupabase();
  const read = async () => {
    const { data, error } = await supabase.from("categories").select(COLUMNS).eq("user_id", userId);
    if (error) throw new Error(error.message);
    return (data ?? []) as Row[];
  };

  let rows = await read();
  if (rows.length === 0) {
    // A concurrent request may seed at the same time; the unique (user_id, name)
    // constraint makes the loser fail harmlessly, so the error is ignored.
    await supabase
      .from("categories")
      .insert(DEFAULT_CATEGORIES.map((c, i) => ({ user_id: userId, name: c.name, color: c.color, sort_order: i })));
    rows = await read();
  }
  return sortRows(rows);
}

function cleanName(value: unknown): string | null {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  return name && name.length <= 30 ? name : null;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  try {
    const rows = await loadCategories(auth.userId);
    return NextResponse.json({ categories: rows.map(({ id, name, color }) => ({ id, name, color })) });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Create: { name, color }
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body?.name);
    if (!name) return fail("Enter a category name (max 30 characters)");
    const color = PALETTE_KEYS.includes(body?.color) ? body.color : "sage";

    const rows = await loadCategories(userId);
    if (rows.some((r) => sameName(r.name, name))) return fail("You already have a category with that name", 409);
    if (rows.length >= 30) return fail("That's the maximum of 30 categories");

    const sort_order = rows.reduce((m, r) => Math.max(m, r.sort_order), -1) + 1;
    const { data, error } = await getSupabase()
      .from("categories")
      .insert({ user_id: userId, name, color, sort_order })
      .select("id, name, color")
      .single();
    if (error) return fail(error.code === "23505" ? "You already have a category with that name" : error.message, error.code === "23505" ? 409 : 500);
    return NextResponse.json({ category: data }, { status: 201 });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Edit: ?id=...  body { name?, color? }. Renaming also renames it on the user's transactions.
export async function PATCH(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("Missing id");
    const body = await req.json().catch(() => ({}));

    const rows = await loadCategories(userId);
    const current = rows.find((r) => r.id === id);
    if (!current) return fail("Category not found", 404);

    const update: { name?: string; color?: string } = {};
    if (body?.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return fail("Enter a category name (max 30 characters)");
      if (rows.some((r) => r.id !== id && sameName(r.name, name))) {
        return fail("You already have a category with that name", 409);
      }
      update.name = name;
    }
    if (body?.color !== undefined) {
      if (!PALETTE_KEYS.includes(body.color)) return fail("Unknown colour");
      update.color = body.color;
    }
    if (Object.keys(update).length === 0) return fail("Nothing to update");

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("categories")
      .update(update)
      .eq("id", id)
      .eq("user_id", userId)
      .select("id, name, color")
      .single();
    if (error) return fail(error.code === "23505" ? "You already have a category with that name" : error.message, error.code === "23505" ? 409 : 500);

    if (update.name && update.name !== current.name) {
      const { error: moveError } = await supabase
        .from("transactions")
        .update({ category: update.name })
        .eq("user_id", userId)
        .eq("category", current.name);
      if (moveError) return fail(moveError.message, 500);
    }
    return NextResponse.json({ category: data });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

// Delete: ?id=...&moveTo=<other category name>. moveTo is required when the category has transactions.
export async function DELETE(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return fail("Missing id");
    const moveTo = searchParams.get("moveTo");

    const rows = await loadCategories(userId);
    const current = rows.find((r) => r.id === id);
    if (!current) return fail("Category not found", 404);
    if (rows.length <= 1) return fail("Keep at least one category");

    const supabase = getSupabase();
    const { data: used, error: usedError } = await supabase
      .from("transactions")
      .select("id")
      .eq("user_id", userId)
      .eq("category", current.name)
      .limit(5000);
    if (usedError) return fail(usedError.message, 500);

    if ((used ?? []).length > 0) {
      const count = (used ?? []).length;
      if (!moveTo) {
        return fail(`"${current.name}" has ${count} transaction${count === 1 ? "" : "s"}. Choose where to move them.`, 409, {
          needsMove: true,
          count,
        });
      }
      const target = rows.find((r) => r.id !== id && r.name === moveTo);
      if (!target) return fail("Choose a different category to move them to");
      const { error: moveError } = await supabase
        .from("transactions")
        .update({ category: target.name })
        .eq("user_id", userId)
        .eq("category", current.name);
      if (moveError) return fail(moveError.message, 500);
    }

    const { error } = await supabase.from("categories").delete().eq("id", id).eq("user_id", userId);
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
