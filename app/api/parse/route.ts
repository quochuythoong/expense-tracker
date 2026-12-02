import { NextRequest, NextResponse } from "next/server";
import { authenticateCredentials, clearFailures, isBlocked, recordFailure } from "@/lib/auth";
import { parseNotificationText, parseAmountString } from "@/lib/parser";
import { loadCategories } from "@/lib/userLists";

export const dynamic = "force-dynamic";

/**
 * Called by the iOS Shortcuts. Body (JSON):
 *   text    OCR text from the screenshot, or the merchant name for Apple Pay
 *   username, password   the shortcut owner's login
 *   bank    optional - set by the Apple Pay automation
 *   amount  optional - set by the Apple Pay automation
 * Returns the parsed fields, `categories` (the user's category names, for the
 * shortcut's menu) and `quickUrl`, which opens the app with the popup filled in.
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

    const parsed = parseNotificationText(rawText, explicitBank);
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

    let categories: string[] = [];
    try {
      categories = (await loadCategories(userId)).map((c) => c.name);
    } catch {
      /* the shortcut can still fall back to quickUrl */
    }

    return NextResponse.json({
      categories,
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
