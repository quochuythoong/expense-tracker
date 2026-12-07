/** A category's name. Categories are per user and fully editable. */
export type Category = string;

export interface CategoryItem {
  id: string;
  name: string;
  color: string; // key of PALETTE
}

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

// Pastel palette a category can use. Class names must appear as full strings
// so Tailwind keeps them.
export interface PaletteColor {
  key: string;
  bg: string;
  border: string;
  bar: string;
}

export const PALETTE: PaletteColor[] = [
  { key: "sage", bg: "bg-pastelSage", border: "border-[#B8CEB8] dark:border-[#4C6A55]", bar: "bg-[#B8CEB8]" },
  { key: "blue", bg: "bg-pastelBlue", border: "border-[#B5D0E4] dark:border-[#4A6A85]", bar: "bg-[#B5D0E4]" },
  { key: "peach", bg: "bg-pastelPeach", border: "border-[#E6C88A] dark:border-[#8A7440]", bar: "bg-[#E6C88A]" },
  { key: "lavender", bg: "bg-pastelLavender", border: "border-[#CEB5DA] dark:border-[#6E5A86]", bar: "bg-[#CEB5DA]" },
  { key: "rose", bg: "bg-pastelRose", border: "border-[#E5C1C1] dark:border-[#86585E]", bar: "bg-[#E5C1C1]" },
  { key: "mint", bg: "bg-[#D8EEE6] dark:bg-[#233F38]", border: "border-[#B5DCCD] dark:border-[#3F7A66]", bar: "bg-[#B5DCCD]" },
  { key: "butter", bg: "bg-[#F6EFC6] dark:bg-[#4A4526]", border: "border-[#E2D58F] dark:border-[#8A8240]", bar: "bg-[#E2D58F]" },
  { key: "stone", bg: "bg-[#E9E6DF] dark:bg-[#33353D]", border: "border-[#CFCABF] dark:border-[#5A5D68]", bar: "bg-[#CFCABF]" },
];

export const PALETTE_KEYS = PALETTE.map((p) => p.key);

/** Style for a colour key (grey when unknown, e.g. a transaction whose category was removed). */
export function styleFor(color?: string): PaletteColor {
  return PALETTE.find((p) => p.key === color) ?? PALETTE[PALETTE.length - 1];
}

/** Every new account starts with these; each user can then change them freely. */
export const DEFAULT_CATEGORIES: { name: string; color: string }[] = [
  { name: "Daily", color: "sage" },
  { name: "Company Claim", color: "blue" },
  { name: "Shared - Spouse", color: "peach" },
  { name: "Shared - Friends", color: "lavender" },
];

// Your own accounts (the "paid from" banks) are per user, see the banks API
export interface BankItem {
  id: string;
  name: string;
}

/** Every account starts with these; each user can then add, rename or delete banks. */
export const DEFAULT_BANKS = ["Techcombank", "BIDV", "OCB", "MoMo", "MB", "Apple Pay", "Other"];

/** The bank preselected when adding an expense by hand. */
export const DEFAULT_BANK = "Techcombank";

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
