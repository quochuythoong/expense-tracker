import { NextRequest, NextResponse } from "next/server";
import { authenticateCredentials, clearFailures, isBlocked, recordFailure } from "@/lib/auth";
import { getSupabase } from "@/lib/supabaseServer";
import { parseAmountString } from "@/lib/parser";
import { findDuplicate, loadCategories, resolveBank } from "@/lib/userLists";
import { formatVND } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Saves an expense straight from the iOS Shortcut, so no browser tab is opened.
 * Body (JSON):
 *   username, password   the shortcut owner's login
 *   category             one of the user's category names (required)
 *   amount               required
 *   bank, note, receiverName, receiverBank
 *   date (YYYY-MM-DD), time (HH:MM)   as read from the receipt, in the local time zone
 *   direction            "in" = money received: nothing is saved (this app tracks expenses)
 *   allowDuplicate       true to save even if the same payment is already recorded
 * Returns { ok, saved, message } where message is ready to show as a notification.
 */

// Receipts carry local time without a zone. Vietnam is UTC+7; override with APP_UTC_OFFSET.
const UTC_OFFSET = /^[+-]\d{2}:\d{2}$/.test(process.env.APP_UTC_OFFSET || "") ? process.env.APP_UTC_OFFSET! : "+07:00";

function offsetMinutes(offset: string): number {
  const sign = offset.startsWith("-") ? -1 : 1;
  const [h, m] = offset.slice(1).split(":").map(Number);
  return sign * (h * 60 + m);
}

function whenFrom(date: unknown, time: unknown): Date {
  const now = new Date();
  const d = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : null;
  const t = typeof time === "string" && /^\d{2}:\d{2}$/.test(time.trim()) ? time.trim() : null;
  if (!d && !t) return now;

  // "Today" and "now" in the user's local zone
  const local = new Date(now.getTime() + offsetMinutes(UTC_OFFSET) * 60_000);
  const day = d ?? local.toISOString().slice(0, 10);
  const clock = t ?? local.toISOString().slice(11, 16);
  const parsed = new Date(`${day}T${clock}:00${UTC_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? now : parsed;
}

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (isBlocked(req)) return fail("Too many attempts", 429);
    const userId = await authenticateCredentials(String(body?.username ?? ""), String(body?.password ?? ""));
    if (!userId) {
      recordFailure(req);
      return fail("Unauthorized", 401);
    }
    clearFailures(req);

    // Money received is not an expense
    if (String(body?.direction ?? "").toLowerCase() === "in") {
      return NextResponse.json({ ok: true, saved: false, message: "Skipped: money received, not an expense" });
    }

    const amount = Math.round(parseAmountString(body?.amount));
    if (!(amount > 0) || amount > 99_999_999_999) return fail("Invalid amount");

    const wanted = String(body?.category ?? "").trim();
    const categories = await loadCategories(userId);
    const category = categories.find((c) => c.name.toLowerCase() === wanted.toLowerCase());
    if (!category) return fail(`Unknown category "${wanted}"`);

    const bankRaw = String(body?.bank ?? "").trim().slice(0, 40) || "Other";
    const bank = await resolveBank(userId, bankRaw);
    const when = whenFrom(body?.date, body?.time);
    const supabase = getSupabase();

    // The same payment can arrive twice (an SMS and a screenshot of the same receipt).
    // Only when the receipt itself carried a date and time: same amount and bank within a minute.
    const hasStamp = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date ?? "").trim()) && /^\d{2}:\d{2}$/.test(String(body?.time ?? "").trim());
    if (hasStamp && body?.allowDuplicate !== true) {
      if (await findDuplicate(userId, amount, bank, when)) {
        return NextResponse.json({
          ok: true,
          saved: false,
          duplicate: true,
          message: `Already saved: ${formatVND(amount)} (${bank})`,
        });
      }
    }

    const { error } = await supabase
      .from("transactions")
      .insert({
        user_id: userId,
        amount,
        bank,
        category: category.name,
        note: String(body?.note ?? "").trim().slice(0, 300),
        receiver_name: String(body?.receiverName ?? "").trim().slice(0, 120),
        receiver_bank: String(body?.receiverBank ?? "").trim().slice(0, 60),
        transaction_date: when.toISOString(),
      });
    if (error) return fail(error.message, 500);

    return NextResponse.json({ ok: true, saved: true, message: `Saved ${formatVND(amount)} to ${category.name}` });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unexpected error", 500);
  }
}
