/**
 * Parses text read from a bank notification / transfer-receipt screenshot (iOS OCR)
 * into a transaction: amount, source bank, receiver, receiver bank, note, date/time.
 *
 * OCR output is messy (labels dropped, lines reordered, accents wrong), so every
 * rule is a scored heuristic with a safe fallback to "empty", never a wild guess.
 * The app pre-fills the popup with the result and the user can correct it.
 */

import { redactSensitive, splitListRows, splitReceipts } from "./ocrPrep";

export interface ParsedTransaction {
  amount: number; // VND, 0 when not found
  bank: string; // the bank/wallet the money left from
  note: string; // transfer message / content
  receiverName: string;
  receiverBank: string;
  date: string | null; // YYYY-MM-DD (as printed on the screen)
  time: string | null; // HH:mm
  /** "out" = money left the account (an expense), "in" = money received, "unknown" = can't tell */
  direction: "out" | "in" | "unknown";
  /** How many complete receipts were on the screenshot (1 normally; 2+ for a stacked list) */
  receipts: number;
}

/* -------------------------------------------------------------------------- */
/* Text helpers                                                                */
/* -------------------------------------------------------------------------- */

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

function clean(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:~*•>|\-–—]+/, "")
    .replace(/[\s.,;:~*•>|\-–—]+$/, "")
    .trim();
}

const hasLongDigits = (s: string) => /\d{6,}/.test(s);

function digitRatio(s: string): number {
  const compact = s.replace(/\s/g, "");
  if (!compact) return 0;
  return (compact.match(/\d/g) || []).length / compact.length;
}

/** Looks like an account number / transaction id / reference code. */
function isIdLike(s: string): boolean {
  if (hasLongDigits(s) || digitRatio(s) > 0.4) return true;
  // single token mixing letters and digits, e.g. "111V282119418", "FT26327482558783"
  return /^[A-Z0-9_\-*]{8,}$/i.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s);
}

function upperRatio(s: string): number {
  const letters = s.replace(/[^A-Za-zÀ-ỹ]/g, "");
  if (!letters) return 0;
  const upper = letters.replace(/[^A-ZÀ-Ỹ]/g, "");
  return upper.length / letters.length;
}

/* -------------------------------------------------------------------------- */
/* Bank dictionary                                                             */
/* -------------------------------------------------------------------------- */

interface BankDef {
  label: string;
  /** Brand names that appear in an app/notification ("Techcombank", "OCB OMNI") */
  brand: RegExp;
  /** Official full names used on receipts ("Ngân hàng TMCP Quân Đội") */
  full?: RegExp;
  /** Extra weak hints that the screen belongs to this app */
  cues?: RegExp;
}

// All patterns run against folded (lowercase, no accents) text.
const BANK_DEFS: BankDef[] = [
  { label: "Techcombank", brand: /\b(?:techcombank|tcb)\b/, full: /\bky thuong\b/ },
  {
    label: "BIDV",
    brand: /\bbidv\b/,
    full: /\bdau tu va phat trien\b/,
    cues: /xin thong bao toi quy khach|so tien gd|tai khoan thanh toan/,
  },
  { label: "OCB", brand: /\b(?:d?ocb|omni)\b/, full: /\bphuong dong\b/ },
  { label: "MB", brand: /\b(?:mbbank|mb bank|mb)\b/, full: /\bquan doi\b/ },
  {
    label: "MoMo",
    brand: /\b(?:momo|vi momo)\b/,
    cues: /tui than tai|luu nguoi nhan|qua trinh giao dich/,
  },
  { label: "VietinBank", brand: /\b(?:vietinbank|ipay)\b/, full: /\bcong thuong\b/ },
  { label: "Vietcombank", brand: /\b(?:vietcombank|vcb)\b/, full: /\bngoai thuong\b/ },
  { label: "Agribank", brand: /\bagribank\b/, full: /\bnong nghiep\b/ },
  { label: "Sacombank", brand: /\bsacombank\b/, full: /\bsai gon thuong tin\b/ },
  { label: "SHB", brand: /\bshb\b/, full: /\bsai gon ha noi\b/ },
  { label: "SCB", brand: /\bscb\b/ },
  { label: "ACB", brand: /\bacb\b/, full: /\ba chau\b/ },
  { label: "VPBank", brand: /\bvpbank\b/, full: /\bviet nam thinh vuong\b/ },
  { label: "TPBank", brand: /\btpbank\b/, full: /\btien phong\b/ },
  { label: "HDBank", brand: /\bhdbank\b/ },
  { label: "MSB", brand: /\bmsb\b/, full: /\bhang hai\b/ },
  { label: "VIB", brand: /\bvib\b/, full: /\bquoc te\b/ },
  { label: "SeABank", brand: /\bseabank\b/, full: /\bdong nam a\b/ },
  { label: "Eximbank", brand: /\beximbank\b/, full: /\bxuat nhap khau\b/ },
  { label: "LPBank", brand: /\b(?:lpbank|lienvietpostbank)\b/, full: /\bbuu dien lien viet\b/ },
  { label: "Nam A Bank", brand: /\bnam a bank\b/, full: /\bnam a\b/ },
  { label: "Bac A Bank", brand: /\bbac a bank\b/, full: /\bbac a\b/ },
  { label: "ZaloPay", brand: /\bzalopay\b/ },
  { label: "VNPay", brand: /\bvnpay\b/ },
  { label: "Viettel Money", brand: /\bviettel ?money\b/ },
  { label: "Apple Pay", brand: /\bapple ?pay\b/ },
];

/** Which bank does this (folded) line name? Brand or full official name. */
function bankFromText(f: string): string | null {
  for (const b of BANK_DEFS) {
    if (b.brand.test(f) || (b.full && b.full.test(f))) return b.label;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Line classification                                                         */
/* -------------------------------------------------------------------------- */

// Labels / UI strings that end a multi-line value. Folded text.
const STOP_RE = new RegExp(
  "^(?:" +
    [
      "from account", "to account", "message", "noi dung", "loi nhan", "tin nhan",
      "content", "description", "remarks?", "memo", "transaction id", "ma giao dich",
      "ma gd", "so tien", "amount", "total amount", "tong tien", "so the", "so tk",
      "so tai khoan", "account number", "ngan hang", "nguoi nhan", "nguoi gui",
      "nguoi thu huong", "ten nguoi", "ben nhan", "ben gui", "beneficiary", "receiver",
      "recipient", "sender", "payee", "trang thai", "thoi gian", "ngay giao dich",
      "tong phi", "mien phi", "phi giao dich", "danh muc", "category",
      "share receipt", "repeat transaction", "luu nguoi nhan", "lien he",
      "having trouble", "tinh nang moi", "chi tiet giao dich", "qua trinh giao dich",
      "tai khoan/the", "tai khoan nguon", "giao dich thanh cong", "chuyen tien thanh cong",
      "chuyen khoan thanh cong",
    ].join("|") +
    ")\\b|^(?:copy|luu|chuyen lai|thanh cong|success(?:ful)?)$"
);

const isStopLine = (f: string) => STOP_RE.test(f.trim());

const MONEY_TOKEN_RE = /\d{1,3}(?:[.,]\d{3})+|\d{4,}\s*(?:vnd|d|₫)\b|(?:vnd|₫)\s*\d/;

/** A short line that is just a bank name, e.g. "Techcombank". */
function isBankNameLine(orig: string, f: string): boolean {
  if (/\d/.test(orig)) return false;
  return f.length <= 28 && bankFromText(f) !== null && !isStopLine(f);
}

function isBankLine(orig: string, f: string): boolean {
  return f.includes("ngan hang") || isBankNameLine(orig, f);
}

function isNameLine(orig: string, f: string): boolean {
  const t = orig.trim();
  if (t.length < 2 || t.length > 80) return false;
  if (isStopLine(f) || isBankLine(t, f) || isIdLike(t)) return false;
  if (MONEY_TOKEN_RE.test(f)) return false;
  if (DATE_ANY_RE.test(t) || /^\d{1,2}[:h]\d{2}/.test(t)) return false;
  return true;
}

/* -------------------------------------------------------------------------- */
/* Date & time                                                                 */
/* -------------------------------------------------------------------------- */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_SLASH_RE = /(?<!\d)(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}|\d{2})(?!\d)/;
const DATE_DOT_RE = /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/;
const DATE_ISO_RE = /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/;
const DATE_TEXT_RE =
  /(?<!\d)(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})(?!\d)/i;
const DATE_ANY_RE = new RegExp(
  [DATE_SLASH_RE, DATE_DOT_RE, DATE_ISO_RE, DATE_TEXT_RE].map((r) => r.source).join("|"),
  "i"
);
const TIME_RE = /(?<!\d)([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?(?!\d)/;

const p2 = (n: number) => String(n).padStart(2, "0");

function validDate(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCMonth() !== m - 1) return null; // e.g. 31/02
  return `${y}-${p2(m)}-${p2(d)}`;
}

function findDateInLine(line: string): string | null {
  let m = line.match(DATE_ISO_RE);
  if (m) {
    const r = validDate(+m[1], +m[2], +m[3]);
    if (r) return r;
  }
  m = line.match(DATE_SLASH_RE);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const r = validDate(y, +m[2], +m[1]);
    if (r) return r;
  }
  m = line.match(DATE_DOT_RE);
  if (m) {
    const r = validDate(+m[3], +m[2], +m[1]);
    if (r) return r;
  }
  m = line.match(DATE_TEXT_RE);
  if (m) {
    const r = validDate(+m[3], MONTHS[m[2].toLowerCase().slice(0, 3)], +m[1]);
    if (r) return r;
  }
  return null;
}

function detectDateTime(lines: string[]): { date: string | null; time: string | null } {
  for (let i = 0; i < lines.length; i++) {
    const date = findDateInLine(lines[i]);
    if (!date) continue;

    // Time must sit next to the date: same line first, then a neighbouring
    // line that contains nothing but a time. This avoids the phone's status-bar clock.
    let time: string | null = null;
    const same = lines[i].match(TIME_RE);
    if (same) time = `${p2(+same[1])}:${same[2]}`;
    else {
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= lines.length) continue;
        const only = lines[j].match(/^\W*(\d{1,2})[:h]([0-5]\d)(?::[0-5]\d)?\W*$/);
        if (only && +only[1] <= 23) {
          time = `${p2(+only[1])}:${only[2]}`;
          break;
        }
      }
    }
    return { date, time };
  }

  // No date at all: a banner like "... luc 12:30" still gives a time (date = today on the client)
  for (const line of lines) {
    const m = line.match(/(?:luc|at|vao luc|time)\s*[:\-]?\s*(\d{1,2})[:h]([0-5]\d)(?!\d)/i);
    if (m && +m[1] <= 23) return { date: null, time: `${p2(+m[1])}:${m[2]}` };
  }
  return { date: null, time: null };
}

/* -------------------------------------------------------------------------- */
/* Amount                                                                      */
/* -------------------------------------------------------------------------- */

/** Blank out dates and clock times (same length) so their digits are never read as money. */
function maskDatesAndTimes(line: string): string {
  const blank = (m: string) => " ".repeat(m.length);
  return line
    .replace(/(?<!\d)\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}(?!\d)/g, blank)
    .replace(/(?<!\d)\d{4}-\d{1,2}-\d{1,2}(?!\d)/g, blank)
    .replace(/(?<!\d)\d{1,2}[:h]\d{2,3}(?::\d{2})?(?!\d)/g, blank);
}

/** Parse "6.300", "119,980", "50,000.00" -> integer VND. Null if it is not a plausible amount. */
function parseMoneyToken(token: string): { value: number; grouped: boolean } | null {
  let m = token.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{1,2})?$/);
  if (m) return { value: parseInt(m[1].replace(/[.,]/g, ""), 10), grouped: true };
  m = token.match(/^(\d{1,9})(?:[.,]\d{1,2})?$/);
  if (m) return { value: parseInt(m[1], 10), grouped: false };
  return null;
}

/** Public helper: "50.000", "50,000.00", "₫50000" -> 50000 (used for Apple Pay's `amount`). */
export function parseAmountString(raw: string | number | undefined | null): number {
  if (raw === undefined || raw === null) return 0;
  const s = String(raw).replace(/[^\d.,]/g, "");
  if (!s) return 0;
  const parsed = parseMoneyToken(s.replace(/^[.,]+|[.,]+$/g, ""));
  return parsed && parsed.value > 0 ? parsed.value : 0;
}

function detectAmount(
  lines: string[],
  flines: string[]
): { value: number; line: number; sign: "-" | "+" | "" } {
  let best: { value: number; score: number; line: number; sign: "-" | "+" | "" } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const masked = maskDatesAndTimes(lines[i]);
    const f = flines[i];
    // Short previous line = probably a label ("Số tiền", "Amount")
    const prev = i > 0 && lines[i - 1].length <= 30 ? flines[i - 1] : "";

    const re = /\d[\d.,]*\d|\d/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked)) !== null) {
      const token = m[0];
      const start = m.index;
      const end = start + token.length;

      const beforeCh = masked[start - 1] ?? " ";
      if (/[A-Za-z_]/.test(beforeCh)) continue; // part of an id like "VEXERE_1166..."

      const parsed = parseMoneyToken(token);
      if (!parsed) continue;

      const after = f.slice(end, end + 6);
      const suffixCurrency =
        /^(?:\s?vnd|\s?₫|d(?![a-z0-9]))/.test(after) ||
        (parsed.grouped && /^\sd(?![a-z0-9])/.test(after)); // OCR often puts a space before "đ"
      if (/^[A-Za-z]/.test(masked.slice(end, end + 1)) && !suffixCurrency) continue; // "111V2821..."

      const { value, grouped } = parsed;
      if (value < 1000 || value > 99_999_999_999) continue;

      const window = f.slice(Math.max(0, start - 16), start);
      const prefix = f.slice(0, start);
      const currencyBefore = /(?:vnd|₫)\s*$/.test(prefix);
      const currency = currencyBefore || suffixCurrency;

      // A bare 4-digit number in 1990-2100 with no money marker is a year.
      if (!grouped && !currency && token.length === 4 && value >= 1990 && value <= 2100) continue;

      let score = 0;
      if (grouped) score += 2;
      if (currency) score += 3;

      const beforeSign = prefix.replace(/(?:vnd|₫)\s*$/, "").trimEnd();
      const signCh = beforeSign.slice(-1);
      const hasSign = /[-+−–—]/.test(signCh) && !/[a-z0-9]/.test(beforeSign.slice(-2, -1));
      if (hasSign) score += 3;
      const sign: "-" | "+" | "" = hasSign ? (signCh === "+" ? "+" : "-") : "";

      const labelZone = `${prev} ${window}`;
      if (/(so tien|amount|tong tien|gia tri|\bgd\s*[:：]|\btotal\b|\bsotien\b)/.test(labelZone)) score += 2;
      if (/(so du|\bsd\b|balance|\bphi\b|\bfee\b|reward|\bdiem\b|point|han muc|limit|available)/.test(labelZone)) score -= 4;

      // Plain 5-9 digit numbers with no marker are a weak last resort
      if (score === 0 && !grouped && token.length >= 5) score = 0.5;

      if (score > 0 && (!best || score > best.score)) best = { value, score, line: i, sign };
    }
  }
  return best ? { value: best.value, line: best.line, sign: best.sign } : { value: 0, line: -1, sign: "" };
}

/* -------------------------------------------------------------------------- */
/* Source bank                                                                 */
/* -------------------------------------------------------------------------- */

function detectSourceBank(lines: string[], flines: string[]): string {
  const scores = new Map<string, number>();
  const add = (label: string, w: number) => scores.set(label, (scores.get(label) || 0) + w);

  for (let i = 0; i < lines.length; i++) {
    // Receiver-side mentions ("Ngân hàng TMCP Quân Đội", "(MBBANK)") must not count
    let f = flines[i];
    if (f.includes("ngan hang")) continue;
    f = f.replace(/\([^)]*\)/g, " ");
    const w = i < 4 ? 3 : 1; // the app/bank name usually sits at the top

    for (const b of BANK_DEFS) {
      if (b.label === "Apple Pay") continue; // only used when passed explicitly
      if (b.brand.test(f)) add(b.label, w);
      if (b.cues && b.cues.test(f)) add(b.label, 1);
    }
  }

  let best = "Other";
  let bestScore = 0;
  for (const [label, s] of scores) {
    if (s > bestScore) {
      best = label;
      bestScore = s;
    }
  }
  return best;
}

function resolveExplicitBank(explicit: string): string {
  const f = fold(explicit.trim());
  return bankFromText(f) ?? explicit.trim();
}

/* -------------------------------------------------------------------------- */
/* Labelled values (note / receiver)                                           */
/* -------------------------------------------------------------------------- */

const NEXT_INLINE_LABEL_RE =
  /\s+(?:sd|so du|balance|stk|tk|gd|ma gd|ref|ngay|luc|ben nhan|nguoi nhan)\s*[:：]/;

/** Cut an inline value ("ABC SD: 1,000") at the next inline label, keeping original text. */
function cutAtNextLabel(orig: string): string {
  const f = fold(orig);
  const m = f.match(NEXT_INLINE_LABEL_RE);
  return m && m.index !== undefined ? orig.slice(0, m.index) : orig;
}

interface LabelHit {
  line: number;
  inline: string;
}

/**
 * Find the first line that starts with one of `labels` (folded text).
 * `strict` labels only count when followed by a colon (too generic otherwise).
 */
function findLabel(
  lines: string[],
  flines: string[],
  labels: string[],
  strict: string[] = []
): LabelHit | null {
  const normal = labels.length
    ? new RegExp("^(?:" + labels.join("|") + ")(?:\\s*[:：]\\s*|\\s+|$)")
    : null;
  const strictRe = strict.length
    ? new RegExp("^(?:" + strict.join("|") + ")\\s*[:：]\\s*")
    : null;

  for (let i = 0; i < lines.length; i++) {
    const f = flines[i];
    const m = (strictRe && f.match(strictRe)) || (normal && f.match(normal));
    if (m) return { line: i, inline: lines[i].slice(m[0].length).trim() };
  }
  return null;
}

/** Same, but anywhere in a (long, single-line) notification text; colon required. */
function findInlineAnywhere(lines: string[], flines: string[], labels: string[]): string | null {
  const re = new RegExp("(?:^|[\\s.,;(])(?:" + labels.join("|") + ")\\s*[:：]\\s*");
  for (let i = 0; i < lines.length; i++) {
    const m = flines[i].match(re);
    if (m && m.index !== undefined) {
      const value = cutAtNextLabel(lines[i].slice(m.index + m[0].length));
      if (clean(value)) return clean(value);
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Note                                                                        */
/* -------------------------------------------------------------------------- */

const NOTE_LABELS = [
  "message", "noi dung chuyen khoan", "noi dung giao dich", "noi dung", "loi nhan",
  "tin nhan", "content", "description", "remarks?", "memo",
];

/**
 * Card payments (including automatic ones such as Grab, Shopee, XanhSM) are described as
 * "Retail-<card>-<ref>-<yyyy-mm-dd hh:mm:ss>-<MERCHANT>".
 */
const RETAIL_RE = /^retail\s*-.*?\d{2}:\d{2}:\d{2}\s*-\s*(.+)$/i;

/** Removes bank routing codes from a transfer message, leaving what the sender typed. */
function tidyNote(note: string): string {
  let n = clean(note);
  // "TKThe :****0001, tai OCB. <message>"
  n = n.replace(/^tk\s*(?:the|thẻ)?\s*:\s*[\d*]{4,}\s*,\s*tai\s+[\w ]{2,20}?\.\s*/i, "");
  // trailing reference code: "-CTLNHIDI****5035-1/1-CRE-002"
  n = n.replace(/\s*-\s*[A-Z]*\*{4}\d{4}.*$/i, "").replace(/\s*-\s*[A-Z]{0,12}\d{6,}.*$/i, "");
  return clean(n);
}

function simplifyNote(note: string): string {
  if (RETAIL_RE.test(note.replace(/\s+/g, " "))) return note; // handled by the caller
  // Techcombank template: "<acct>, <PAYEE>,<SENDER> transfers <content>"
  const m = note.match(/(?:^|,)[^,]*\btransfers?\s+(.+)$/i);
  if (m) return clean(m[1]);
  return tidyNote(note);
}

function detectDirection(sign: "-" | "+" | "", flines: string[]): "out" | "in" | "unknown" {
  if (sign === "-") return "out";
  if (sign === "+") return "in";
  const text = flines.join(" ");
  const incoming = /\b(?:nhan tien|tien vao|ghi co|da nhan|nhan duoc|so tien nhan|received|credited)\b/.test(text);
  const outgoing =
    /\b(?:ghi no|debit|chuyen tien|chuyen khoan|thanh toan|payment|paid|rut tien|da chi|purchase|retail|transfers?)\b/.test(text);
  if (incoming && !outgoing) return "in";
  if (outgoing && !incoming) return "out";
  return "unknown";
}

function detectNote(
  lines: string[],
  flines: string[],
  amountLine: number,
  receiverName: string,
  source: string
): string {
  // 1) Label at the start of a line: "Message", "Nội dung", "Tin nhắn", "ND: ..."
  const hit = findLabel(lines, flines, NOTE_LABELS, ["nd", "n\\.d"]);
  if (hit) {
    let fromLabel = "";
    if (hit.inline) {
      // the message may wrap onto the lines below it
      const parts = [clean(cutAtNextLabel(hit.inline))];
      for (let k = hit.line + 1; k < lines.length && parts.length < 3; k++) {
        const f = flines[k];
        if (isStopLine(f) || isBankLine(lines[k], f) || /^\d{1,2}[:h]\d{2}/.test(lines[k])) break;
        parts.push(lines[k]);
      }
      fromLabel = clean(parts.join(" "));
    } else {
      const parts: string[] = [];
      for (let k = hit.line + 1; k < lines.length && parts.length < 2; k++) {
        const f = flines[k];
        if (isStopLine(f) || isBankLine(lines[k], f) || /^\d{1,2}[:h]\d{2}/.test(lines[k])) break;
        parts.push(lines[k]);
      }
      fromLabel = clean(parts.join(" "));
    }
    if (fromLabel) return simplifyNote(fromLabel);
  }

  // 2) Label inside a long notification line: "... ND: Tra tien com SD: ..."
  const inline = findInlineAnywhere(lines, flines, ["nd", "noi dung", "message", "content", "msg"]);
  if (inline) return simplifyNote(inline);

  // 3) MoMo shows its own category instead of free text
  if (source === "MoMo") {
    const cat = findLabel(lines, flines, ["danh muc", "category"]);
    if (cat) {
      const v = cat.inline || lines[cat.line + 1] || "";
      if (v && !isStopLine(fold(v))) return clean(v);
    }
  }

  // 4) No labels at all (e.g. OCR dropped them): first plain text line after the amount
  if (!hit && amountLine >= 0) {
    for (let k = amountLine + 1; k < Math.min(lines.length, amountLine + 4); k++) {
      const t = lines[k];
      const f = flines[k];
      if (
        t.length >= 3 &&
        !isStopLine(f) &&
        !isBankLine(t, f) &&
        !isIdLike(t) &&
        !MONEY_TOKEN_RE.test(f) &&
        !DATE_ANY_RE.test(t) &&
        upperRatio(t) < 0.7 &&
        clean(t) !== receiverName
      ) {
        return clean(t);
      }
    }
  }
  return "";
}

/* -------------------------------------------------------------------------- */
/* Receiver                                                                    */
/* -------------------------------------------------------------------------- */

const RECEIVER_LABELS = [
  "to account", "nguoi thu huong", "ten nguoi nhan", "ten nguoi thu huong",
  "ten tai khoan nhan", "nguoi nhan", "ben nhan", "beneficiary(?: name)?",
  "receiver(?: name)?", "recipient(?: name)?", "payee",
];
const RECEIVER_STRICT = ["to", "den", "toi", "chuyen den", "chuyen toi", "merchant", "cua hang"];

function collectNameLines(lines: string[], flines: string[], from: number, max = 3): string {
  const parts: string[] = [];
  for (let k = from; k < lines.length && parts.length < max; k++) {
    if (!isNameLine(lines[k], flines[k])) break;
    parts.push(lines[k]);
  }
  return clean(parts.join(" "));
}

function detectReceiverName(lines: string[], flines: string[]): string {
  // 1) Labelled: "Người nhận", "To account", "Beneficiary: ..."
  for (let from = 0; from < lines.length; from++) {
    const sub = lines.slice(from);
    const fsub = flines.slice(from);
    const hit = findLabel(sub, fsub, RECEIVER_LABELS, RECEIVER_STRICT);
    if (!hit) break;
    const idx = from + hit.line;
    if (hit.inline) {
      const v = clean(cutAtNextLabel(hit.inline));
      if (v && !isIdLike(v)) return v;
    }
    const v = collectNameLines(lines, flines, idx + 1);
    if (v) return v;
    from = idx; // try the next occurrence
  }

  // 2) Sentence form: "THANH TOÁN CHO <merchant>", "Chuyển tiền đến <name>"
  for (let i = 0; i < lines.length; i++) {
    const m = flines[i].match(
      /(?:thanh toan cho|chuyen (?:tien|khoan) (?:den|cho|toi)|payment to|paid to|transfer to)\s+/
    );
    if (m && m.index !== undefined) {
      const v = clean(lines[i].slice(m.index + m[0].length).replace(/\([^)]*\)/g, " "));
      if (v) return v;
    }
  }

  // 3) Unlabelled receipt (OCB OMNI): name sits just above the "Ngân hàng ..." line
  const bankIdx = flines.findIndex((f) => f.includes("ngan hang") && bankFromText(f) !== null);
  if (bankIdx > 0) {
    const parts: string[] = [];
    let skippedId = false;
    for (let k = bankIdx - 1; k >= 0; k--) {
      const t = lines[k];
      if (isIdLike(t) && !skippedId && parts.length === 0) {
        skippedId = true;
        continue;
      }
      if (isNameLine(t, flines[k]) && upperRatio(t) >= 0.7) parts.unshift(t);
      else break;
      if (parts.length >= 3) break;
    }
    if (parts.length) return clean(parts.join(" "));
  }
  return "";
}

/* -------------------------------------------------------------------------- */
/* Receiver bank                                                               */
/* -------------------------------------------------------------------------- */

function simplifyBankName(orig: string): string {
  return clean(
    orig
      .replace(/ngân hàng|ngan hang/gi, " ")
      .replace(/thương mại cổ phần|thuong mai co phan|tmcp/gi, " ")
  );
}

function detectReceiverBank(lines: string[], flines: string[], sourceBank: string): string {
  const candidates: string[] = [];
  const unmapped: string[] = [];

  // 1) Block after "To account": [name] [bank] [account]
  const to = findLabel(lines, flines, ["to account", "nguoi nhan", "nguoi thu huong"]);
  if (to) {
    for (let k = to.line + 1; k < Math.min(lines.length, to.line + 5); k++) {
      if (/^(?:copy|message|tin nhan)\b/.test(flines[k])) break;
      if (isBankLine(lines[k], flines[k])) {
        const b = bankFromText(flines[k]);
        if (b) candidates.push(b);
        break;
      }
    }
  }

  // 2) Any "Ngân hàng ..." line (the label line alone maps to nothing and is skipped)
  for (let i = 0; i < lines.length; i++) {
    if (!flines[i].includes("ngan hang")) continue;
    const b = bankFromText(flines[i]);
    if (b) candidates.push(b);
    else {
      const raw = simplifyBankName(lines[i]);
      if (raw.length >= 3) unmapped.push(raw);
    }
  }

  // 3) Parenthesis after a merchant: "... COMPANY (MBBANK)"
  for (let i = 0; i < lines.length; i++) {
    const m = flines[i].match(/\(([a-z0-9 ]{2,15})\)/);
    if (m) {
      const b = bankFromText(m[1]);
      if (b) candidates.push(b);
    }
  }

  // 4) Notification wording: "den Vietcombank", "to VCB"
  if (!candidates.length) {
    for (let i = 0; i < flines.length; i++) {
      const m = flines[i].match(/\b(?:den|toi|to|tai)\s+(?:ngan hang\s+)?([a-z0-9 ]{2,20})/);
      if (m) {
        const b = bankFromText(m[1]);
        if (b) {
          candidates.push(b);
          break;
        }
      }
    }
  }

  const other = candidates.find((c) => c !== sourceBank);
  if (other) return other;
  if (candidates.length) return candidates[0];
  return unmapped[0] || "";
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                  */
/* -------------------------------------------------------------------------- */

type Core = Omit<ParsedTransaction, "receipts">;

function parseLines(lines: string[], explicitBank?: string, fallbackBank?: string): Core {
  const flines = lines.map(fold);

  const { value: amount, line: amountLine, sign } = detectAmount(lines, flines);
  const { date, time } = detectDateTime(lines);

  let bank: string;
  if (explicitBank?.trim()) bank = resolveExplicitBank(explicitBank);
  else {
    bank = detectSourceBank(lines, flines);
    if (bank === "Other" && fallbackBank) bank = fallbackBank;
  }

  let receiverName = detectReceiverName(lines, flines);
  const receiverBank = detectReceiverBank(lines, flines, bank);

  // Apple Pay: `text` is just the merchant name
  if (!receiverName && explicitBank?.trim() && lines.length === 1 && !hasLongDigits(lines[0])) {
    receiverName = clean(lines[0]);
  }

  let note = detectNote(lines, flines, amountLine, receiverName, bank);

  // Card payment line: the merchant is the receiver
  const retail = note.replace(/\s+/g, " ").match(RETAIL_RE);
  if (retail) {
    receiverName = clean(retail[1]);
    note = "Card payment";
  }
  if (note.length > 160) note = note.slice(0, 160).trim();

  return {
    amount,
    bank,
    note,
    receiverName: receiverName.slice(0, 120),
    receiverBank: receiverBank.slice(0, 60),
    date,
    time,
    direction: detectDirection(sign, flines),
  };
}

interface ParsedBlock {
  p: Core;
  partial: boolean;
  index: number;
}

/** Redact, split a stacked screenshot into receipts, and parse each one. */
function readReceipts(rawText: string, explicitBank?: string): { blocks: ParsedBlock[]; stacked: boolean } {
  // Account numbers and balances are dropped before anything is read
  const text = redactSensitive(String(rawText || "").normalize("NFC").replace(/\r/g, "\n"));
  const lines = text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const split = splitReceipts(lines);
  if (split.length < 2) {
    // A transaction history list: one row per signed amount
    const rows = splitListRows(lines);
    if (rows) {
      const bank = explicitBank?.trim() ? resolveExplicitBank(explicitBank) : detectSourceBank(lines, lines.map(fold));
      return {
        blocks: rows.map((row, index) => {
          const money = parseLines([row.amount]); // amount and direction only
          const sub = row.subtitle ? simplifyNote(clean(row.subtitle)) : "";
          const isRef = !sub || hasLongDigits(sub) || isIdLike(sub) || /^[A-Z]{0,4}\d{5,}\b/i.test(sub);
          return {
            p: {
              ...money,
              bank,
              receiverName: clean(row.title).slice(0, 120),
              receiverBank: "",
              note: isRef ? "" : sub.slice(0, 160),
              date: row.date,
              time: null,
            },
            partial: false,
            index,
          };
        }),
        stacked: true,
      };
    }
    return { blocks: [{ p: parseLines(lines, explicitBank), partial: false, index: 0 }], stacked: false };
  }

  const fallbackBank = explicitBank?.trim() ? undefined : detectSourceBank(lines, lines.map(fold));
  return {
    blocks: split.map((b, index) => ({ p: parseLines(b.lines, explicitBank, fallbackBank), partial: b.partial, index })),
    stacked: true,
  };
}

/** Expenses on screen: has an amount, is not money received, and is not cut off beyond use. */
function expensesOf(blocks: ParsedBlock[]): ParsedBlock[] {
  return blocks.filter((x) => x.p.amount > 0 && x.p.direction !== "in" && (!x.partial || x.p.date !== null));
}

export function parseNotificationText(rawText: string, explicitBank?: string): ParsedTransaction {
  const { blocks, stacked } = readReceipts(rawText, explicitBank);
  if (!stacked) return { ...blocks[0].p, receipts: 1 };

  const withAmount = blocks.filter((x) => x.p.amount > 0);
  // This app logs expenses: prefer money that left the account, then a receipt that is fully
  // on screen, then the top one (lists are usually newest first).
  const rank = (x: ParsedBlock) => [x.p.direction === "in" ? 1 : 0, x.partial ? 1 : 0, x.index];
  const best = withAmount.slice().sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2];
  })[0];
  const chosen = best ?? blocks[0];
  return { ...chosen.p, receipts: Math.max(1, expensesOf(blocks).length) };
}

export const MAX_BATCH = 3;

/**
 * Every expense on the screenshot, top to bottom (at most MAX_BATCH), for the app's
 * step-by-step popup. `total` is how many were found before the cap.
 * A single receipt gives one item; a screenshot with no expense gives none.
 */
export function parseAllExpenses(
  rawText: string,
  explicitBank?: string
): { expenses: ParsedTransaction[]; total: number } {
  const { blocks, stacked } = readReceipts(rawText, explicitBank);
  if (!stacked) {
    const only = blocks[0].p;
    return only.amount > 0 && only.direction !== "in"
      ? { expenses: [{ ...only, receipts: 1 }], total: 1 }
      : { expenses: [], total: 0 };
  }
  const found = expensesOf(blocks);
  return {
    expenses: found.slice(0, MAX_BATCH).map((x) => ({ ...x.p, receipts: found.length })),
    total: found.length,
  };
}
