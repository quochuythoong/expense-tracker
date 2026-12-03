import { NextRequest, NextResponse } from "next/server";
import { authenticateCredentials, clearFailures, isBlocked, recordFailure } from "@/lib/auth";
import { parseNotificationText, parseAllExpenses, parseAmountString } from "@/lib/parser";
import { loadCategories } from "@/lib/userLists";
import { formatVND } from "@/lib/types";

export const dynamic = "force-dynamic";

/** "31.000 ₫ · Green SM · 28/11 14:48" */
function summarize(e: { amount: number; who: string; date: string | null; time: string | null }, prefix = ""): string {
  const when = [e.date?.slice(5).split("-").reverse().join("/"), e.time].filter(Boolean).join(" ");
  return [prefix, e.amount > 0 ? formatVND(e.amount) : "No amount found", e.who, when].filter(Boolean).join(" · ");
}

/**
 * Called by the iOS Shortcuts. Body (JSON):
 *   text    OCR text from the screenshot, or the merchant name for Apple Pay
 *   username, password   the shortcut owner's login
 *   bank    optional - set by the Apple Pay automation
 *   amount  optional - set by the Apple Pay automation
 * Returns the parsed fields, `categories` (the user's category names, for the
 * shortcut's menu), `direction` ("out" expense / "in" money received / "unknown"),
 * `receipts` (how many expenses were on a stacked screenshot), `expenses` (each of them),
 * `expenseCount`, `summary` (one line to
 * show as the menu prompt) and `quickUrl`, which opens the app with the popup filled in.
 * The OCR text is only parsed in memory: it is never stored or logged.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (isBlocked(req)) {
      return NextResponse.json({ error: "Too many attempts" }, { status: 429 });
    }
    const userId = await authenticateCredentials(
      String(body?.username ?? ""),
      String(body?.password ?? "")
    );
    if (!userId) {
      recordFailure(req);
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    clearFailures(req);

    const rawText = String(body?.text ?? "");
    const explicitBank = body?.bank ? String(body.bank) : undefined;
    const explicitAmount = parseAmountString(body?.amount);

    // Some screens (a history list) never show the bank's name: `defaultBank` fills that gap only
    const defaultBank = String(body?.defaultBank ?? "").trim().slice(0, 40);
    const bankOf = (b: string) => (b === "Other" && defaultBank ? defaultBank : b);

    const first = parseNotificationText(rawText, explicitBank);
    const parsed = { ...first, bank: bankOf(first.bank) };
    const amount = explicitAmount > 0 ? explicitAmount : parsed.amount;

    // Prefer the configured production address so a shortcut that still calls an
    // old preview URL opens the real app.
    const base = (process.env.APP_BASE_URL || req.nextUrl.origin).replace(/\/+$/, "");
    const quick = new URL(`${base}/`);
    quick.searchParams.set("quick", "1");
    if (amount > 0) quick.searchParams.set("amount", String(amount));
    if (parsed.bank) quick.searchParams.set("bank", parsed.bank);
    if (parsed.note) quick.searchParams.set("note", parsed.note);
    if (parsed.receiverName) quick.searchParams.set("to", parsed.receiverName);
    if (parsed.receiverBank) quick.searchParams.set("tobank", parsed.receiverBank);
    if (parsed.date) quick.searchParams.set("d", parsed.date);
    if (parsed.time) quick.searchParams.set("t", parsed.time);

    const summary = summarize(
      { amount, who: parsed.receiverName || parsed.note || parsed.bank, date: parsed.date, time: parsed.time },
      parsed.direction === "in" ? "Money received:" : ""
    );

    // Every expense on a stacked screenshot (up to 3), for the app's step-by-step popup
    const all = parseAllExpenses(rawText, explicitBank);
    const multiple = all.total >= 2;
    const expenses = all.expenses.map((e) => ({
      amount: e.amount,
      bank: bankOf(e.bank),
      note: e.note,
      receiverName: e.receiverName,
      receiverBank: e.receiverBank,
      date: e.date,
      time: e.time,
      summary: summarize({ amount: e.amount, who: e.receiverName || e.note || e.bank, date: e.date, time: e.time }),
    }));
    if (multiple) {
      const batch = Buffer.from(
        JSON.stringify(
          expenses.map((e) => ({ a: e.amount, b: e.bank, n: e.note, to: e.receiverName, tb: e.receiverBank, d: e.date, t: e.time }))
        )
      ).toString("base64url");
      quick.search = "";
      quick.searchParams.set("quick", "multi");
      quick.searchParams.set("batch", batch);
      if (all.total > expenses.length) quick.searchParams.set("more", String(all.total - expenses.length));
    }

    let categories: string[] = [];
    try {
      categories = (await loadCategories(userId)).map((c) => c.name);
    } catch {
      /* the shortcut can still fall back to quickUrl */
    }

    return NextResponse.json({
      categories,
      summary,
      direction: parsed.direction,
      expenseCount: all.total || 1,
      expenses,
      receipts: parsed.receipts,
      amount,
      bank: parsed.bank,
      note: parsed.note,
      receiverName: parsed.receiverName,
      receiverBank: parsed.receiverBank,
      date: parsed.date,
      time: parsed.time,
      quickUrl: quick.toString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
