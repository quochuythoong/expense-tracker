export type Category =
  | "Daily"
  | "Company Claim"
  | "Shared - Spouse"
  | "Shared - Friends";

export interface Transaction {
  id: string;
  transaction_date: string; // ISO timestamp
  amount: number;
  bank: string;
  category: Category;
  note: string;
  receiver_name: string;
  receiver_bank: string;
}

// Tailwind classes must appear as full strings so the compiler keeps them.
export const CATEGORIES: {
  name: Category;
  short: string;
  bg: string;
  border: string;
  bar: string;
}[] = [
  { name: "Daily", short: "Daily", bg: "bg-pastelSage", border: "border-[#B8CEB8]", bar: "bg-[#B8CEB8]" },
  { name: "Company Claim", short: "Claim", bg: "bg-pastelBlue", border: "border-[#B5D0E4]", bar: "bg-[#B5D0E4]" },
  { name: "Shared - Spouse", short: "Spouse", bg: "bg-pastelPeach", border: "border-[#E6C88A]", bar: "bg-[#E6C88A]" },
  { name: "Shared - Friends", short: "Friends", bg: "bg-pastelLavender", border: "border-[#CEB5DA]", bar: "bg-[#CEB5DA]" },
];

export const CATEGORY_NAMES = CATEGORIES.map((c) => c.name) as Category[];

// Your own accounts (the "from" bank)
export const BANKS = ["BIDV", "Techcombank", "OCB", "MoMo", "MB", "Apple Pay", "Other"];

// Suggestions for the receiver's bank (free text is also allowed)
export const RECEIVER_BANK_SUGGESTIONS = [
  "BIDV", "Techcombank", "OCB", "MoMo", "MB", "Vietcombank", "VietinBank", "Agribank",
  "ACB", "VPBank", "TPBank", "Sacombank", "HDBank", "SHB", "MSB", "VIB", "SeABank",
  "Eximbank", "LPBank", "ZaloPay", "VNPay", "Viettel Money",
];

export function formatVND(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(amount) + " ₫";
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Date -> value for <input type="datetime-local"> in the device's local time. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Date -> YYYY-MM-DD in local time. */
export function toLocalDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthBounds(year: number, month0: number): { from: string; to: string } {
  const first = new Date(year, month0, 1);
  const last = new Date(year, month0 + 1, 0);
  return { from: toLocalDay(first), to: toLocalDay(last) };
}

export function parseAmountInput(value: string): number {
  const digits = String(value).replace(/\D/g, "");
  return digits ? parseInt(digits, 10) : 0;
}
