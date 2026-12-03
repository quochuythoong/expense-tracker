import { getSupabase } from "@/lib/supabaseServer";
import { DEFAULT_BANKS, DEFAULT_CATEGORIES } from "@/lib/types";

export interface CategoryRow {
  id: string;
  name: string;
  color: string;
  sort_order: number;
}

const sortRows = <T extends { sort_order: number; name: string }>(rows: T[]) =>
  rows.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

/** The user's categories. A user with none yet (new or existing account) gets the defaults. */
export async function loadCategories(userId: string): Promise<CategoryRow[]> {
  const supabase = getSupabase();
  const read = async () => {
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, color, sort_order")
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return (data ?? []) as CategoryRow[];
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

/**
 * Make sure the bank is in the user's list so no transaction points at a bank
 * that does not exist (for example one the shortcut detected). Matching ignores
 * capital letters; returns the name as stored in the list.
 */
export async function resolveBank(userId: string, name: string): Promise<string> {
  const supabase = getSupabase();
  const read = async () => {
    const { data } = await supabase.from("banks").select("id, name").eq("user_id", userId);
    return (data ?? []) as { id: string; name: string }[];
  };

  let rows = await read();
  if (rows.length === 0) {
    // First use: start from the default list (a concurrent seed fails harmlessly on the unique constraint)
    await supabase.from("banks").insert(DEFAULT_BANKS.map((n, i) => ({ user_id: userId, name: n, sort_order: i })));
    rows = await read();
  }
  const hit = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.name;
  if (rows.length >= 30) return name; // list full: keep the name on the transaction anyway
  await supabase.from("banks").insert({ user_id: userId, name, sort_order: rows.length });
  return name;
}

/**
 * Is the same payment already recorded? Same amount and bank within a minute of the
 * receipt's own time. Used when a receipt carries a date and time (an SMS and a
 * screenshot of the same payment must not both be saved).
 */
export async function findDuplicate(userId: string, amount: number, bank: string, when: Date): Promise<boolean> {
  const { data } = await getSupabase()
    .from("transactions")
    .select("id")
    .eq("user_id", userId)
    .eq("amount", amount)
    .eq("bank", bank)
    .gte("transaction_date", new Date(when.getTime() - 60_000).toISOString())
    .lte("transaction_date", new Date(when.getTime() + 60_000).toISOString())
    .limit(1);
  return !!data && data.length > 0;
}
