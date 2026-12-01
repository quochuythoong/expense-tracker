# Expense Tracker (PWA)

Personal expense tracker for iPhone. A shortcut reads a bank notification or transfer
receipt, a popup opens with amount / bank / receiver / note / time already filled in, and
**one tap on a category** saves it. At month end you scroll the list and check it.

**Categories:** Daily · Company Claim · Shared - Spouse · Shared - Friends
**Stack:** Next.js 14 (App Router) + Tailwind · Supabase (free tier) · Vercel (free tier)

```
app/page.tsx                 main screen: month review, list, edit
app/api/parse/route.ts       called by the iOS Shortcuts -> parsed fields + quickUrl
app/api/transactions/route.ts  list / add / edit / delete (PIN protected)
app/api/auth/route.ts        PIN check for the lock screen
components/TransactionSheet.tsx  the popup (quick save, add, edit)
lib/parser.ts                OCR text -> amount, bank, receiver, note, date/time
lib/supabaseServer.ts        server-side Supabase client
scripts/test-parser.ts       parser tests (real samples included)
supabase_schema.sql          database table (safe to re-run)
```

## 1. Database (Supabase)

1. Create a project at supabase.com (free tier).
2. **SQL Editor → New query →** paste `supabase_schema.sql` → **Run**.
   It is safe to run on top of an existing `transactions` table: it only adds the missing
   columns (`receiver_name`, `receiver_bank`, `created_at`) and keeps your data.
3. **Project Settings → API:** copy the **Project URL** and the **service_role** key.

## 2. Run on your laptop

Needs Node.js 18.18 or newer.

```bash
npm install
cp .env.example .env.local      # then fill in the 3 values
npm run dev                     # http://localhost:3000
```

For a local UI test before setting up Supabase, no `.env.local` is required.
The app uses a temporary in-memory demo list and accepts PIN `123456`.
Changes are kept only until the Next.js server restarts. Supabase is used automatically
when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured.

`.env.local`:

| Variable | What |
|---|---|
| `APP_PIN` | PIN for the app and API. Use 6+ digits. |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase **service_role** key (secret, server only) |
| `APP_BASE_URL` | *Optional.* Your production address. The shortcut then always opens that address. |

Other commands: `npm run build` · `npm run typecheck` · `npm run test:parser`

## 3. Deploy to Vercel

1. Push the project to GitHub, then **Vercel → Add New → Project →** import it.
2. Add the same environment variables (Settings → Environment Variables), then deploy.
3. Set `APP_BASE_URL` to your production domain (for example `https://my-expenses.vercel.app`).
4. In the shortcuts, always use the **production domain**, not a per-deployment URL
   (`...-a260q74iz-...vercel.app`). Preview URLs can sit behind Vercel's Deployment
   Protection, which returns an HTML page instead of JSON.

## 4. Install on the iPhone

Open the production address in **Safari → Share → Add to Home Screen**.

Note: the shortcut's "Open URLs" step opens **Safari**, not the home-screen app, and
Safari and the home-screen app keep separate saved PINs. Open the site once in Safari and
enter the PIN there; after that the popup opens already unlocked.

## 5. The two shortcuts

Both call `POST https://YOUR-DOMAIN/api/parse` with header `x-app-pin: YOUR_PIN`
and a **JSON** body. The reply contains `quickUrl`; "Open URLs" opens it.

**Shortcut 1 – Apple Pay (Automation → Transaction → Run Immediately)**
1. Get Contents of URL – URL `https://YOUR-DOMAIN/api/parse`, Method POST,
   Header `x-app-pin` = your PIN, Request Body **JSON**:
   `amount` (Text) = Shortcut Input → Amount · `bank` (Text) = `Apple Pay` ·
   `text` (Text) = Shortcut Input → Merchant
2. Get Dictionary Value – key `quickUrl` from Contents of URL
3. Open URLs – the Dictionary Value

**Shortcut 2 – "Log Expense" (Back Tap)**
1. Take Screenshot
2. Extract Text from Image (the Screenshot)
3. Get Contents of URL – same URL / POST / header, Request Body **JSON**: `text` (Text) = Text from Image
4. Get Dictionary Value – key `quickUrl`
5. Open URLs – the Dictionary Value

Then Settings → Accessibility → Touch → Back Tap → Double Tap → **Log Expense**.
Trigger it while a notification banner or the transfer receipt is on screen.
(Pressing Play inside the Shortcuts app screenshots the Shortcuts app itself.)

If the shortcut shows "couldn't convert from Rich Text to Dictionary", the server did not
return JSON: check that the URL ends in `/api/parse`, the PIN matches, and the body is JSON.
Add a **Show Result** after "Get Contents of URL" to see what came back.

## 6. When a screenshot is read badly

The parser works on the OCR text, so fix it from real text:

1. In Shortcut 2 add **Copy to Clipboard** (or Show Result) right after "Extract Text from Image".
2. Trigger it on the problem screen and paste the text as a new case in `scripts/test-parser.ts`
   with the values you expected.
3. `npm run test:parser`, adjust `lib/parser.ts` until it passes (or send me the case).

Things worth knowing:
- Amount: a signed, currency-marked number (`-6.300đ`, `-VND 119,980`) wins. Balances (`SD:`),
  fees, dates, clock times and account numbers are ignored. On Techcombank receipts that show
  a rewards line, the amount taken is the cash debited (`119,980`), not the total (`120,000`).
- Unlabelled receipts (OCB OMNI drops its labels in OCR) are read by position, so the receiver
  name there is best-effort. Everything can be corrected in the popup (open **Details**).
- Apple Pay: the card's bank is not known to the app. It is saved as `Apple Pay`.
