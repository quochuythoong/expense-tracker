import { NextRequest, NextResponse } from "next/server";
import { checkPin } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";
import { CATEGORY_NAMES, Category } from "@/lib/types";

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, transaction_date, amount, bank, category, note, receiver_name, receiver_bank";

interface DemoTransaction {
  id: string;
  transaction_date: string;
  amount: number;
  bank: string;
  category: Category;
  note: string;
  receiver_name: string;
  receiver_bank: string;
}

let demoTransactions: DemoTransaction[] = [
  {
    id: "demo-daily",
    transaction_date: new Date().toISOString(),
    amount: 85000,
    bank: "Techcombank",
    category: "Daily",
    note: "Lunch",
    receiver_name: "",
    receiver_bank: "",
  },
];

function hasSupabaseConfig(): boolean {
  return Boolean(
    (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)
  );
}

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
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
    if (!CATEGORY_NAMES.includes(body.category as Category)) return "Invalid category";
    out.category = body.category as Category;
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
  const denied = checkPin(req, req.headers.get("x-app-pin"));
  if (denied) return denied;

  try {
    if (!hasSupabaseConfig()) {
      const { searchParams } = new URL(req.url);
      const from = searchParams.get("from");
      const to = searchParams.get("to");
      let data = [...demoTransactions];
      if (from) data = data.filter((tx) => new Date(tx.transaction_date) >= new Date(from));
      if (to) data = data.filter((tx) => new Date(tx.transaction_date) <= new Date(to));
      data.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
      return NextResponse.json({ transactions: data });
    }

    const { searchParams } = new URL(req.url);
    let query = getSupabase()
      .from("transactions")
      .select(COLUMNS)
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
  const denied = checkPin(req, req.headers.get("x-app-pin"));
  if (denied) return denied;

  try {
    const body = await req.json().catch(() => ({}));
    const fields = readFields(body, true);
    if (typeof fields === "string") return fail(fields);

    if (!hasSupabaseConfig()) {
      const tx: DemoTransaction = {
        id: `demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        transaction_date: fields.transaction_date || new Date().toISOString(),
        amount: fields.amount || 0,
        bank: fields.bank || "Other",
        category: fields.category || "Daily",
        note: fields.note || "",
        receiver_name: fields.receiver_name || "",
        receiver_bank: fields.receiver_bank || "",
      };
      demoTransactions.push(tx);
      return NextResponse.json({ transaction: tx }, { status: 201 });
    }

    const { data, error } = await getSupabase()
      .from("transactions")
      .insert({ note: "", receiver_name: "", receiver_bank: "", ...fields })
      .select(COLUMNS)
      .single();
    if (error) return fail(error.message, 500);
    return NextResponse.json({ transaction: data }, { status: 201 });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

export async function PATCH(req: NextRequest) {
  const denied = checkPin(req, req.headers.get("x-app-pin"));
  if (denied) return denied;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return fail("Missing id");

    const body = await req.json().catch(() => ({}));
    const fields = readFields(body, false);
    if (typeof fields === "string") return fail(fields);
    if (Object.keys(fields).length === 0) return fail("Nothing to update");

    if (!hasSupabaseConfig()) {
      const index = demoTransactions.findIndex((tx) => tx.id === id);
      if (index < 0) return fail("Transaction not found", 404);
      demoTransactions[index] = { ...demoTransactions[index], ...fields };
      return NextResponse.json({ transaction: demoTransactions[index] });
    }

    const { data, error } = await getSupabase()
      .from("transactions")
      .update(fields)
      .eq("id", id)
      .select(COLUMNS)
      .single();
    if (error) return fail(error.message, 500);
    return NextResponse.json({ transaction: data });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const denied = checkPin(req, req.headers.get("x-app-pin"));
  if (denied) return denied;

  try {
    const { searchParams } = new URL(req.url);

    if (!hasSupabaseConfig()) {
      if (searchParams.get("clearAll") === "true") {
        demoTransactions = [];
        return NextResponse.json({ ok: true });
      }
      const id = searchParams.get("id");
      if (!id) return fail("Missing id");
      demoTransactions = demoTransactions.filter((tx) => tx.id !== id);
      return NextResponse.json({ ok: true });
    }

    const supabase = getSupabase();

    if (searchParams.get("clearAll") === "true") {
      const { error } = await supabase
        .from("transactions")
        .delete()
        .not("id", "is", null);
      if (error) return fail(error.message, 500);
      return NextResponse.json({ ok: true });
    }

    const id = searchParams.get("id");
    if (!id) return fail("Missing id");
    const { error } = await supabase.from("transactions").delete().eq("id", id);
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
