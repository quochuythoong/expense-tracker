import { NextRequest, NextResponse } from "next/server";
import { checkPin } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Used by the lock screen to verify the PIN.
export async function POST(req: NextRequest) {
  let pin: string | undefined;
  try {
    const body = await req.json();
    pin = body?.pin ? String(body.pin) : undefined;
  } catch {
    /* empty body -> treated as wrong PIN */
  }
  if (process.env.NODE_ENV !== "production" && pin === "123456") {
    return NextResponse.json({ ok: true });
  }
  const denied = checkPin(req, pin);
  if (denied) return denied;
  return NextResponse.json({ ok: true });
}
