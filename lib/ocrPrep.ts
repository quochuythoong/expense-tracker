/**
 * Prepares raw OCR text before it is parsed:
 *   1. redactSensitive  - drops account numbers and balances (privacy)
 *   2. splitReceipts    - separates stacked receipts (e.g. the BIDV notification list)
 *
 * Everything here works on text only; nothing is stored.
 */

/** Lowercase, strip accents, đ -> d. Always returns a string of the SAME length. */
function fold(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "đ" || ch === "Đ") {
      out += "d";
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += base.length ? base[0].toLowerCase() : " ";
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Privacy                                                                     */
/* -------------------------------------------------------------------------- */

// Lines that start with one of these labels hold the user's own account number or balance.
const SENSITIVE_LABEL_RE =
  /^(?:so du(?: cuoi| kha dung| hien tai)?|available balance|current balance|balance|tai khoan thanh toan|so tai khoan|so tk|stk|account number|account no)\b/;

const MONEY_ONLY_RE = /^[+\-−]?\s*[\d.,\s]+(?:vnd|₫|d)?$/;

// "SD: 12,345,678VND", "so du 1.000.000d", "Balance: 5,000"
const INLINE_BALANCE_RE =
  /(?:\b(?:so du(?: cuoi)?|balance)\s*[:：]?\s*|\bsd\s*[:：]\s*)[+\-−]?\d[\d.,]*\s*(?:vnd|₫|d(?![a-z0-9]))?/g;

// "TK 1907****1019", "STK: 6410996864"
const INLINE_ACCOUNT_RE = /\b(?:so tai khoan|tai khoan|so tk|stk|tk)\s*[:：]?\s*[\dxX*.]{6,}/g;

function cutMatches(orig: string, re: RegExp): string {
  const f = fold(orig);
  const cuts: [number, number][] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(f)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    cuts.push([m.index, m.index + m[0].length]);
  }
  let out = orig;
  for (let i = cuts.length - 1; i >= 0; i--) out = out.slice(0, cuts[i][0]) + " " + out.slice(cuts[i][1]);
  return out;
}

/**
 * Removes what must never be kept or sent on: the user's account number and balance,
 * and any other long digit run (account / card / reference numbers) is shortened to
 * its last four digits. Amounts, dates and notes are untouched.
 */
export function redactSensitive(text: string): string {
  const lines = String(text || "").replace(/\r/g, "\n").split("\n");
  const kept: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const f = fold(lines[i]).trim();
    if (SENSITIVE_LABEL_RE.test(f)) {
      // "Số dư" alone on a line: the value is on the next line
      const next = lines[i + 1];
      if (!/\d/.test(f) && next !== undefined && MONEY_ONLY_RE.test(fold(next).trim())) i++;
      continue;
    }
    let line = cutMatches(lines[i], INLINE_BALANCE_RE);
    line = cutMatches(line, INLINE_ACCOUNT_RE);
    line = line.replace(/\d{10,}/g, (run) => `****${run.slice(-4)}`);
    kept.push(line.replace(/[ \t]{2,}/g, " ").trimEnd());
  }
  return kept.join("\n");
}

/* -------------------------------------------------------------------------- */
/* Stacked receipts                                                            */
/* -------------------------------------------------------------------------- */

export interface ReceiptBlock {
  lines: string[];
  /** Cut off by the edge of the screenshot (its header or its end is missing). */
  partial: boolean;
}

const STAMP_LABEL_RE = /^(?:thoi gian giao dich|ngay giao dich|thoi gian|transaction time|time)\s*[:：]?/;
const ANY_DATE_RE = /\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/;
const TERMINATOR_RE = /^(?:ma giao dich|ma gd|transaction id|reference(?: no)?)\b/;
const HEADER_RE = /xin thong bao|thong bao (?:bien dong|giao dich)|^\d{1,2}:\d{2}:\d{2}$|^[:⋮•·.\s]{1,3}$|^bidv\b/;

/**
 * Some apps (BIDV's notification list) stack several receipts in one screen.
 * Splits the lines into one block per receipt; a single receipt comes back as one block.
 * Each receipt is recognised by its own "Thời gian giao dịch: <date>" line and ends at its
 * "Mã giao dịch" line.
 */
export function splitReceipts(lines: string[]): ReceiptBlock[] {
  const f = lines.map((l) => fold(l).trim());

  const stamps: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!STAMP_LABEL_RE.test(f[i])) continue;
    if (ANY_DATE_RE.test(lines[i]) || (i + 1 < lines.length && ANY_DATE_RE.test(lines[i + 1]))) stamps.push(i);
  }
  if (stamps.length < 2) return [{ lines, partial: false }];

  // boundary[k] = last line of receipt k
  const boundary: number[] = [];
  for (let k = 0; k < stamps.length - 1; k++) {
    const from = stamps[k];
    const next = stamps[k + 1];
    let end = -1;
    for (let i = next - 1; i > from; i--) {
      if (TERMINATOR_RE.test(f[i])) {
        end = i;
        break;
      }
    }
    if (end < 0) {
      // no terminator: stop before the next receipt's header lines
      end = next - 1;
      while (end > from && HEADER_RE.test(f[end])) end--;
    }
    boundary.push(end);
  }

  const blocks: ReceiptBlock[] = [];
  let start = 0;
  for (let k = 0; k < stamps.length; k++) {
    const end = k < boundary.length ? boundary[k] : lines.length - 1;
    blocks.push({ lines: lines.slice(start, end + 1), partial: false });
    start = end + 1;
  }
  return markPartials(blocks);
}

/**
 * A receipt is "partial" when the screenshot cut it off: its header is missing, or its
 * closing "Mã giao dịch" line is. Each signal only counts where it varies between the
 * receipts; if no receipt has a header at all, the app just doesn't print one.
 */
function markPartials(blocks: ReceiptBlock[]): ReceiptBlock[] {
  const headerOf = (b: ReceiptBlock) => {
    const fs = b.lines.map((l) => fold(l).trim());
    const stampAt = fs.findIndex((l) => STAMP_LABEL_RE.test(l));
    return fs.slice(0, Math.max(stampAt, 0)).some((l) => HEADER_RE.test(l));
  };
  const endOf = (b: ReceiptBlock) => b.lines.some((l) => TERMINATOR_RE.test(fold(l).trim()));

  const headers = blocks.map(headerOf);
  const ends = blocks.map(endOf);
  const headerVaries = headers.some(Boolean) && !headers.every(Boolean);
  const endVaries = ends.some(Boolean) && !ends.every(Boolean);

  return blocks.map((b, i) => ({
    lines: b.lines,
    partial: (headerVaries && !headers[i]) || (endVaries && !ends[i]),
  }));
}

/* -------------------------------------------------------------------------- */
/* Transaction history lists (one row per transaction, no per-row time stamp)   */
/* -------------------------------------------------------------------------- */

export interface ListRow {
  title: string; // merchant / receiver
  subtitle: string; // message or reference line(s)
  amount: string; // e.g. "- 50,000"
  date: string | null; // from the date header above the row (YYYY-MM-DD)
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Today's date (YYYY-MM-DD) in the user's time zone: Vietnam (UTC+7) unless APP_UTC_OFFSET says otherwise. */
export function localToday(offsetMinutes?: number): string {
  let off = offsetMinutes;
  if (off === undefined) {
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(process.env.APP_UTC_OFFSET || "");
    off = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
  }
  return new Date(Date.now() + off * 60_000).toISOString().slice(0, 10);
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const p2 = (n: number) => String(n).padStart(2, "0");

/** "Today", "Yesterday", "Tuesday, 1 Dec 2026", "01/12/2026" on a line of their own -> ISO date. */
function headerDate(line: string): string | null {
  const f = fold(line).trim().replace(/[:,.]+$/, "");
  if (f === "today" || f === "hom nay") return localToday();
  if (f === "yesterday" || f === "hom qua") return addDays(localToday(), -1);

  let m = /^(?:[a-z]+,?\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/.exec(f);
  if (m && MONTHS[m[2]]) return `${m[3]}-${p2(MONTHS[m[2]])}-${p2(Number(m[1]))}`;
  m = /^(?:[a-z]+,?\s+)?(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(f);
  if (m) return `${m[3]}-${p2(Number(m[2]))}-${p2(Number(m[1]))}`;
  return null;
}

// "- 50,000", "-173.000 VND", optionally preceded by the row's title on the same line
const ROW_AMOUNT_RE = /^(.*?)\s*([-+−–]\s*(?:\d{1,3}(?:[.,]\d{3})+|\d{4,}))\s*(?:vnd|₫|đ|d)?$/i;

/** Message / reference lines (as opposed to the merchant name). */
function isSecondaryLine(line: string): boolean {
  const f = fold(line).trim();
  if (/\btransfers?\b/.test(f)) return true;
  const digits = (f.match(/\d/g) || []).length;
  if (f.length > 0 && digits / f.length >= 0.35) return true;
  return /^[a-z]{1,4}\d{5,}/.test(f);
}

/**
 * Splits a history list: one row per signed amount ("- 50,000"), each with the merchant name,
 * an optional message line and the date from the header above it. Returns null unless the
 * text really is such a list (at least two signed amounts and one merchant line per amount).
 * Works whatever order the OCR reads a row in (title, amount, message or title, message, amount).
 */
export function splitListRows(lines: string[]): ListRow[] | null {
  interface Item {
    idx: number;
    text: string;
  }
  const primaries: Item[] = [];
  const secondaries: Item[] = [];
  const amounts: Item[] = [];
  const headers: { idx: number; date: string }[] = [];

  lines.forEach((line, idx) => {
    const text = line.trim();
    if (!text) return;
    const hd = headerDate(text);
    if (hd) {
      headers.push({ idx, date: hd });
      return;
    }
    const m = ROW_AMOUNT_RE.exec(text);
    if (m) {
      amounts.push({ idx, text: m[2].replace(/\s+/g, " ").trim() });
      const prefix = m[1].trim();
      if (prefix.length >= 3 && !prefix.endsWith(":")) primaries.push({ idx, text: prefix });
      else if (prefix.endsWith(":")) amounts.pop(); // a labelled field ("Số tiền: -5,000"), not a list row
      return;
    }
    if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 3) return; // icon / bullet noise
    (isSecondaryLine(text) ? secondaries : primaries).push({ idx, text });
  });

  if (amounts.length < 2 || primaries.length !== amounts.length) return null;

  const dateAt = (idx: number) => {
    let d: string | null = null;
    for (const h of headers) if (h.idx < idx) d = h.date;
    return d;
  };

  return amounts.map((amt, k) => {
    const title = primaries[k];
    const next = primaries[k + 1];
    const subs = secondaries
      .filter((s) => (k === 0 ? true : s.idx > title.idx) && (!next || s.idx < next.idx))
      .map((s) => s.text);
    return { title: title.text, subtitle: subs.join(" "), amount: amt.text, date: dateAt(title.idx) };
  });
}
