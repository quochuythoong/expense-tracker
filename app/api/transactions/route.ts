import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";
import { Category } from "@/lib/types";

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, transaction_date, amount, bank, category, note, receiver_name, receiver_bank";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Does this user have a category with exactly this name? */
async function categoryExists(userId: string, name: string): Promise<boolean> {
  const { data } = await getSupabase()
    .from("categories")
    .select("id")
    .eq("user_id", userId)
    .eq("name", name)
    .maybeSingle();
  return !!data;
}

/**
 * Make sure the bank is in the user's list so no transaction points at a bank
 * that does not exist (for example one the shortcut detected). Matching ignores
 * capital letters; returns the name as stored in the list.
 */
async function resolveBank(userId: string, name: string): Promise<string> {
  const supabase = getSupabase();
  const { data } = await supabase.from("banks").select("id, name").eq("user_id", userId);
  const rows = (data ?? []) as { id: string; name: string }[];
  const hit = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.name;
  if (rows.length === 0 || rows.length >= 30) return name; // list not set up yet (it seeds on first load) or full
  await supabase.from("banks").insert({ user_id: userId, name, sort_order: rows.length });
  return name;
}

interface Fields {
  amount?: number;
  bank?: string;
  category?: Category;
  note?: string;
  receiver_name?: string;
  receiver_bank?: string;
  transaction_date?: string;
}

/** Validate/normalise the writable fields. Returns an error string or the clean object. */
function readFields(body: Record<string, unknown>, requireAll: boolean): Fields | string {
  const out: Fields = {};

  if (body.amount !== undefined || requireAll) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 99_999_999_999) return "Invalid amount";
    out.amount = Math.round(amount);
  }
  if (body.category !== undefined || requireAll) {
    const category = String(body.category ?? "").trim();
    if (!category || category.length > 30) return "Invalid category";
    out.category = category;
  }
  if (body.bank !== undefined || requireAll) {
    out.bank = String(body.bank ?? "Other").trim().slice(0, 40) || "Other";
  }
  if (body.note !== undefined) out.note = String(body.note).trim().slice(0, 300);
  if (body.receiver_name !== undefined) out.receiver_name = String(body.receiver_name).trim().slice(0, 120);
  if (body.receiver_bank !== undefined) out.receiver_bank = String(body.receiver_bank).trim().slice(0, 60);

  if (body.transaction_date !== undefined || requireAll) {
    const d = new Date(String(body.transaction_date ?? new Date().toISOString()));
    if (Number.isNaN(d.getTime())) return "Invalid transaction_date";
    out.transaction_date = d.toISOString();
  }
  return out;
}

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const { searchParams } = new URL(req.url);
    let query = getSupabase()
      .from("transactions")
      .select(COLUMNS)
      .eq("user_id", userId)
      .order("transaction_date", { ascending: false })
      .limit(2000);

    // The browser sends full ISO timestamps (its own local day boundaries).
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from) {
      if (Number.isNaN(new Date(from).getTime())) return fail("Invalid from");
      query = query.gte("transaction_date", new Date(from).toISOString());
    }
    if (to) {
      if (Number.isNaN(new Date(to).getTime())) return fail("Invalid to");
      query = query.lte("transaction_date", new Date(to).toISOString());
    }

    const { data, error } = await query;
    if (error) return fail(error.message, 500);
    return NextResponse.json({ transactions: data ?? [] });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const fields = readFields(body, true);
    if (typeof fields === "string") return fail(fields);
    if (fields.category && !(await categoryExists(userId, fields.category))) return fail("Unknown category");
    if (fields.bank) fields.bank = await resolveBank(userId, fields.bank);

    const { data, error } = await getSupabase()
      .from("transactions")
      .insert({ note: "", receiver_name: "", receiver_bank: "", ...fields, user_id: userId })
      .select(COLUMNS)
      .single();
    if (error) return fail(error.message, 500);
    return NextResponse.json({ transaction: data }, { status: 201 });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("Missing id");

    const body = await req.json().catch(() => ({}));
    const fields = readFields(body, false);
    if (typeof fields === "string") return fail(fields);
    if (Object.keys(fields).length === 0) return fail("Nothing to update");
    if (fields.category && !(await categoryExists(userId, fields.category))) return fail("Unknown category");
    if (fields.bank) fields.bank = await resolveBank(userId, fields.bank);

    const { data, error } = await getSupabase()
      .from("transactions")
      .update(fields)
      .eq("id", id)
      .eq("user_id", userId)
      .select(COLUMNS)
      .single();
    if (error) return fail(error.message, 500);
    return NextResponse.json({ transaction: data });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireUser(req);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  try {
    const { searchParams } = new URL(req.url);
    const supabase = getSupabase();

    if (searchParams.get("clearAll") === "true") {
      const { error } = await supabase
        .from("transactions")
        .delete()
        .eq("user_id", userId);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true });
    }

    const id = searchParams.get("id");
    if (!id) return fail("Missing id");
    const { error } = await supabase.from("transactions").delete().eq("id", id).eq("user_id", userId);
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
