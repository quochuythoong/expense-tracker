/**
 * Run with:  npm run test:parser
 *
 * The first three cases are real OCR output captured from the iPhone shortcut
 * (OCB OMNI receipt, MoMo receipt, Techcombank receipt). When a screenshot is
 * read badly, paste its OCR text here as a new case, then adjust lib/parser.ts
 * until the whole table passes.
 */
import { parseNotificationText, parseAmountString, ParsedTransaction } from "../lib/parser";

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
    name: "Empty text",
    text: "",
    expect: { amount: 0, bank: "Other", note: "", receiverName: "", receiverBank: "", date: null, time: null },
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
