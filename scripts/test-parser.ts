/**
 * Run with:  npm run test:parser
 *
 * The first three cases are real OCR output captured from the iPhone shortcut
 * (OCB OMNI receipt, MoMo receipt, Techcombank receipt). When a screenshot is
 * read badly, paste its OCR text here as a new case, then adjust lib/parser.ts
 * until the whole table passes.
 */
import { parseNotificationText, parseAllExpenses, parseAmountString, ParsedTransaction } from "../lib/parser";
import { localToday } from "../lib/ocrPrep";

interface Case {
  name: string;
  text: string;
  explicitBank?: string;
  expect: Partial<ParsedTransaction>;
}

const OCB_RECEIPT = `DOCB
Chuyển tiền thành công
30/11/2026 - 14:37
1,198,000 VND
TT don hang H X6YM33F
CT TNHH TMDV
VEXERE_116656597979
Ngân hàng TMCP Công Thương
Việt Nam
111V282119418
Chuyền tiên miến phi
GIAO DỊCH NHƯ Ý
ứng đụng OCB OMNI ngày`;

const MOMO_RECEIPT = `Trạng thái
Thành công
Thời gian
17:57 - 30/11/2026
Quá trình giao dịch
Mã giao dịch
159454936608 D
Tài khoản/thẻ
Túi Thần Tài *
Tổng phí
Miễn phí
Danh mục
Chợ, siều thị ~
22:121
Chi Tiêt Giao Dịch
THANH TOÁN CHO WINCOMMERCE GENERAL COMERCIAL SERVICES JOINT
STOCK COMPANY (MBBANK)
-6.300đ
*Tiền từ Túi Thần Tài sẽ được rút về Ví và thanh toán từ Ví
Số thẻ/TK
VQRQAOALY8740
Ngân hàng
Ngân hàng TMCP Quân Đội
Người nhận
WINCOMMERCE GENERAL
COMERCIAL SERVICES JOINT
STOCK COMPANY
6.300đ
1107757261130175711
Số tiền
Tin nhắn
Lưu người nhận lần sau.
Liên hệ CSKH
v Tính năng mới!
g+ Lưu
Chuyển lại`;

const TCB_RECEIPT = `22:134
TECHCOMBANK •
-VND 119,980
Additional paid with Rewards: VND 20
Total amount: VND 120,000
13:11 23/11/2026
From account
THOONG QUOC HUY
Techcombank
19074770021019
Copy
To account
HO KINH DOANH NO NE
Techcombank
MS00P00000001205272
Copy
Message
MS00P00000001205272, HO KINH DOANH NO NE,THOONG QUOC HUY transfers BUN BO
Transaction ID: FT26327482558783 BNK
Share receipt
Repeat transaction
Having trouble? We're here to help`;

// BIDV notification list as read from a screenshot: the top receipt has lost its header, the
// bottom one is whole. Account number and balance are on screen and must never be read.
const BIDV_LIST = `Thời gian giao dịch: 14:48 28/11/2026
Tài khoản thanh toán: 6410996864
Số tiền GD: -31,000 VND
Số dư cuối: 383,773 VND
Nội dung giao dịch:
Retail-511957******7105-896231-2026-11-
26 00:00:44-Green SM
Mã giao dịch: 060mftS-8DwzOWByP
10:42:42
BIDV xin thông báo tới Quý khách
Thời gian giao dịch: 10:42 28/11/2026
Tài khoản thanh toán: 6410996864
Số tiền GD: +150,000 VND
Số dư cuối: 383,773 VND
Nội dung giao dịch: TKThe
:0004100038620001, tai OCB. QUA DI TOT
NGHIEP BAN BA BO ANH
-CTLNHIDI000017614233035-1/1-CRE-002
Mã giao dịch: 08315eB4-8DwisPBq7`;

// Two whole expenses stacked: the top one is chosen and the count tells the app to warn.
const BIDV_TWO_EXPENSES = `10:50:01
BIDV xin thông báo tới Quý khách
Thời gian giao dịch: 10:50 28/11/2026
Tài khoản thanh toán: 6410996864
Số tiền GD: -45,000 VND
Số dư cuối: 500,000 VND
Nội dung giao dịch: Retail-511957******7105-111111-2026-11-28 10:49:12-GRAB*FOOD
Mã giao dịch: AAA111
09:30:10
BIDV xin thông báo tới Quý khách
Thời gian giao dịch: 09:30 28/11/2026
Tài khoản thanh toán: 6410996864
Số tiền GD: -20,000 VND
Số dư cuối: 545,000 VND
Nội dung giao dịch: Retail-511957******7105-222222-2026-11-28 09:29:00-SHOPEE
Mã giao dịch: BBB222`;

const cases: Case[] = [
  {
    name: "REAL 1: OCB OMNI receipt",
    text: OCB_RECEIPT,
    expect: {
      amount: 1198000,
      bank: "OCB",
      date: "2026-11-30",
      time: "14:37",
      note: "TT don hang H X6YM33F",
      receiverName: "CT TNHH TMDV",
      receiverBank: "VietinBank",
    },
  },
  {
    name: "REAL 2: MoMo receipt (paid to an MB account)",
    text: MOMO_RECEIPT,
    expect: {
      amount: 6300,
      bank: "MoMo",
      date: "2026-11-30",
      time: "17:57",
      note: "Chợ, siều thị",
      receiverName: "WINCOMMERCE GENERAL COMERCIAL SERVICES JOINT STOCK COMPANY",
      receiverBank: "MB",
    },
  },
  {
    name: "REAL 3: Techcombank receipt (rewards line + total ignored)",
    text: TCB_RECEIPT,
    expect: {
      amount: 119980,
      bank: "Techcombank",
      date: "2026-11-23",
      time: "13:11",
      note: "BUN BO",
      receiverName: "HO KINH DOANH NO NE",
      receiverBank: "Techcombank",
    },
  },
  {
    name: "REAL 2 again, accents typed as combining marks (NFD)",
    text: MOMO_RECEIPT.normalize("NFD"),
    expect: { amount: 6300, bank: "MoMo", receiverBank: "MB", time: "17:57" },
  },
  {
    name: "BIDV push banner (balance must not win)",
    text: "BIDV: TK 1234567890 -50,000VND luc 30-11-2026 10:05. SD: 12,345,678VND. ND: tra tien com",
    expect: { amount: 50000, bank: "BIDV", date: "2026-11-30", time: "10:05", note: "tra tien com" },
  },
  {
    name: "Techcombank incoming banner",
    text: "Techcombank: TK 1907****1019 +1,000,000 VND luc 09:15 01/12/2026 ND: Luong thang 11",
    expect: { amount: 1000000, bank: "Techcombank", date: "2026-12-01", time: "09:15", note: "Luong thang 11" },
  },
  {
    name: "MoMo banner with space before đ",
    text: "MoMo\nBạn đã chuyển 250.000 đ đến NGUYEN VAN A",
    expect: { amount: 250000, bank: "MoMo" },
  },
  {
    name: "Apple Pay: explicit bank, text is just the merchant",
    text: "KFC Vietnam",
    explicitBank: "Apple Pay",
    expect: { amount: 0, bank: "Apple Pay", receiverName: "KFC Vietnam" },
  },
  {
    name: "Explicit bank name is normalised",
    text: "Highlands Coffee",
    explicitBank: "Techcombank Visa Debit",
    expect: { bank: "Techcombank", receiverName: "Highlands Coffee" },
  },
  {
    name: "A year alone is never an amount",
    text: "Ngày 30/11/2026 giao dịch thành công 2026",
    expect: { amount: 0, date: "2026-11-30" },
  },
  {
    name: "Account numbers / transaction ids are never amounts",
    text: "Mã giao dịch 159454936608\nSố tài khoản 19074770021019",
    expect: { amount: 0 },
  },
  {
    name: "Company name that starts with 'Thành Công' is kept as receiver",
    text: "Người nhận\nCONG TY THANH CONG\n150.000đ",
    expect: { amount: 150000, receiverName: "CONG TY THANH CONG" },
  },
  {
    name: "BIDV list: picks the expense, ignores the incoming one, card payment -> merchant",
    text: BIDV_LIST,
    expect: {
      amount: 31000,
      bank: "BIDV",
      date: "2026-11-28",
      time: "14:48",
      receiverName: "Green SM",
      note: "Card payment",
      direction: "out",
      receipts: 1,
    },
  },
  {
    name: "BIDV list: two whole expenses -> top one, receipts = 2",
    text: BIDV_TWO_EXPENSES,
    expect: { amount: 45000, bank: "BIDV", time: "10:50", receiverName: "GRAB*FOOD", direction: "out", receipts: 2 },
  },
  {
    name: "BIDV single incoming receipt: routing codes removed from the note, direction in",
    text: BIDV_LIST.split("10:42:42")[1],
    expect: { amount: 150000, bank: "BIDV", direction: "in", note: "QUA DI TOT NGHIEP BAN BA BO ANH", receipts: 1 },
  },
  {
    name: "BIDV automatic card payment banner (SMS style)",
    text: "BIDV: TK 6410996864 -31,000VND luc 14:48 28/11/2026. SD: 383,773VND. ND: Retail-511957******7105-896231-2026-11-26 00:00:44-Green SM",
    expect: { amount: 31000, bank: "BIDV", direction: "out", receiverName: "Green SM", time: "14:48" },
  },
  {
    name: "Techcombank incoming banner is marked as incoming",
    text: "Techcombank: TK 1907****1019 +1,000,000 VND luc 09:15 01/12/2026 ND: Luong thang 11",
    expect: { amount: 1000000, direction: "in" },
  },
  {
    name: "Empty text",
    text: "",
    expect: { amount: 0, bank: "Other", note: "", receiverName: "", receiverBank: "", date: null, time: null, direction: "unknown", receipts: 1 },
  },
];

let failed = 0;
for (const c of cases) {
  const got = parseNotificationText(c.text, c.explicitBank);
  const diffs: string[] = [];
  for (const [key, want] of Object.entries(c.expect)) {
    const have = (got as unknown as Record<string, unknown>)[key];
    if (have !== want) diffs.push(`    ${key}: expected ${JSON.stringify(want)}  got ${JSON.stringify(have)}`);
  }
  if (diffs.length) {
    failed++;
    console.log(`FAIL  ${c.name}\n${diffs.join("\n")}`);
  } else {
    console.log(`ok    ${c.name}`);
  }
}

// Privacy: nothing the user's own account number or balance can leak into any parsed field
{
  const got = parseNotificationText(BIDV_LIST);
  const blob = JSON.stringify(got);
  const leaks = ["6410996864", "383,773", "383773", "0004100038620001", "7105"].filter((x) => blob.includes(x));
  if (leaks.length) {
    failed++;
    console.log(`FAIL  privacy: parsed output contains ${leaks.join(", ")}`);
  } else console.log("ok    privacy: account number and balance never appear in the output");
}

// Several expenses on one screenshot -> every one, top to bottom, at most 3
{
  const block = (hh: string, amt: number, who: string, id: string) => `${hh}:00:01
BIDV xin thông báo tới Quý khách
Thời gian giao dịch: ${hh}:00 28/11/2026
Tài khoản thanh toán: 6410996864
Số tiền GD: -${amt.toLocaleString("en-US")} VND
Số dư cuối: 500,000 VND
Nội dung giao dịch: Retail-511957******7105-111111-2026-11-28 ${hh}:00:00-${who}
Mã giao dịch: ${id}`;
  const checks: [string, ReturnType<typeof parseAllExpenses>, number, number[]][] = [
    ["stacked list with one expense + one incoming", parseAllExpenses(BIDV_LIST), 1, [31000]],
    ["two whole expenses", parseAllExpenses(BIDV_TWO_EXPENSES), 2, [45000, 20000]],
    [
      "four expenses are capped at 3",
      parseAllExpenses([block("15", 10000, "AAA", "A1"), block("14", 20000, "BBB", "B2"), block("13", 30000, "CCC", "C3"), block("12", 40000, "DDD", "D4")].join("\n")),
      4,
      [10000, 20000, 30000],
    ],
    ["a single receipt", parseAllExpenses(TCB_RECEIPT), 1, [119980]],
    ["no amount at all", parseAllExpenses("hello"), 0, []],
  ];
  for (const [name, got, total, amounts] of checks) {
    const have = got.expenses.map((e) => e.amount);
    if (got.total !== total || JSON.stringify(have) !== JSON.stringify(amounts)) {
      failed++;
      console.log(`FAIL  parseAllExpenses: ${name}: expected total ${total} ${JSON.stringify(amounts)} got total ${got.total} ${JSON.stringify(have)}`);
    } else console.log(`ok    parseAllExpenses: ${name}`);
  }
}

// Transaction history list (Techcombank): merchant, signed amount, message; date headers, no per-row time.
// The OCR can read a row in different orders, so the same list is tried in each.
{
  const HIST = {
    "title, amount, message": `Today
PHO CO HAI_DANG NGOC MAI
- 50,000
THOONG QUOC HUY transfers PHO BO
CONG TY TNHH MITO SWEETS
- 173,000
133881 3MVO9
Tuesday, 1 Dec 2026
KING FOOD
- 156,000
KP069384588`,
    "title, message, amount": `Today
PHO CO HAI_DANG NGOC MAI
THOONG QUOC HUY transfers PHO BO
- 50,000
CONG TY TNHH MITO SWEETS
133881 3MVO9
- 173,000
Tuesday, 1 Dec 2026
KING FOOD
KP069384588
- 156,000`,
    "amounts in their own column": `Today
PHO CO HAI_DANG NGOC MAI
THOONG QUOC HUY transfers PHO BO
CONG TY TNHH MITO SWEETS
133881 3MVO9
Tuesday, 1 Dec 2026
KING FOOD
KP069384588
- 50,000
- 173,000
- 156,000`,
    "title and amount on one line": `Today
PHO CO HAI_DANG NGOC MAI - 50,000
THOONG QUOC HUY transfers PHO BO
CONG TY TNHH MITO SWEETS - 173,000
133881 3MVO9
Tuesday, 1 Dec 2026
KING FOOD - 156,000
KP069384588`,
  };
  const want = [
    { amount: 50000, receiverName: "PHO CO HAI_DANG NGOC MAI", note: "PHO BO", date: localToday() },
    { amount: 173000, receiverName: "CONG TY TNHH MITO SWEETS", note: "", date: localToday() },
    { amount: 156000, receiverName: "KING FOOD", note: "", date: "2026-12-01" },
  ];
  for (const [order, text] of Object.entries(HIST)) {
    const got = parseAllExpenses(text);
    const have = got.expenses.map((e) => ({ amount: e.amount, receiverName: e.receiverName, note: e.note, date: e.date }));
    if (got.total !== 3 || JSON.stringify(have) !== JSON.stringify(want)) {
      failed++;
      console.log(`FAIL  history list (${order}): got total ${got.total} ${JSON.stringify(have)}`);
    } else console.log(`ok    history list (${order})`);
  }
  // single receipts must never be mistaken for a list
  for (const [name, text] of [["Techcombank receipt", TCB_RECEIPT], ["MoMo receipt", MOMO_RECEIPT], ["OCB receipt", OCB_RECEIPT]] as const) {
    const got = parseAllExpenses(text);
    if (got.total !== 1) {
      failed++;
      console.log(`FAIL  ${name} counted as ${got.total} expenses`);
    } else console.log(`ok    ${name} is still one expense`);
  }
}

const amountCases: [string | number, number][] = [
  ["50000", 50000],
  ["50.000", 50000],
  ["50,000", 50000],
  ["50,000.00", 50000],
  ["₫1.250.000", 1250000],
  ["6.300", 6300],
  [120000, 120000],
  ["", 0],
  ["abc", 0],
];
for (const [input, want] of amountCases) {
  const have = parseAmountString(input);
  if (have !== want) {
    failed++;
    console.log(`FAIL  parseAmountString(${JSON.stringify(input)}): expected ${want} got ${have}`);
  } else {
    console.log(`ok    parseAmountString(${JSON.stringify(input)}) = ${have}`);
  }
}

console.log(failed ? `\n${failed} failing` : "\nAll parser tests passed");
process.exit(failed ? 1 : 0);
