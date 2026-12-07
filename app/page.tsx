"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Landmark, LogOut, Moon, Plus, RefreshCw, Tags } from "lucide-react";
import AuthScreen from "@/components/AuthScreen";
import { applyTheme } from "@/lib/theme";
import BankManager from "@/components/BankManager";
import CategoryManager from "@/components/CategoryManager";
import MultiExpenseSheet, { BatchItem, Pick } from "@/components/MultiExpenseSheet";
import TransactionSheet, { Draft, SheetMode } from "@/components/TransactionSheet";
import {
  BankItem,
  Category,
  CategoryItem,
  DEFAULT_BANK,
  Transaction,
  formatVND,
  monthBounds,
  parseAmountInput,
  styleFor,
  toLocalDay,
  toLocalInput,
} from "@/lib/types";

interface SheetState {
  mode: SheetMode;
  draft: Draft;
  editingId?: string;
}

const p2 = (n: number) => String(n).padStart(2, "0");

function blankDraft(): Draft {
  return {
    amount: "",
    bank: "",
    category: "",
    note: "",
    receiverName: "",
    receiverBank: "",
    date: toLocalInput(new Date()),
  };
}

/** Build the popup from the link the iOS Shortcut opens (/?quick=1&amount=...). */
function draftFromQuery(params: URLSearchParams): Draft {
  const now = new Date();
  const d = params.get("d");
  const t = params.get("t");
  const validDay = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  const validTime = t && /^\d{2}:\d{2}$/.test(t) ? t : null;
  const nowTime = `${p2(now.getHours())}:${p2(now.getMinutes())}`;

  let date = toLocalInput(now);
  if (validDay) date = `${validDay}T${validTime ?? nowTime}`;
  else if (validTime) date = `${toLocalDay(now)}T${validTime}`;

  return {
    amount: String(parseAmountInput(params.get("amount") || "") || ""),
    bank: params.get("bank") || "Other",
    category: "",
    note: params.get("note") || "",
    receiverName: params.get("to") || "",
    receiverBank: params.get("tobank") || "",
    date,
  };
}

function draftFromTransaction(tx: Transaction): Draft {
  return {
    amount: String(tx.amount),
    bank: tx.bank,
    category: tx.category,
    note: tx.note || "",
    receiverName: tx.receiver_name || "",
    receiverBank: tx.receiver_bank || "",
    date: toLocalInput(new Date(tx.transaction_date)),
  };
}

/** The shortcut sends up to 3 expenses in one link (?quick=multi&batch=<base64url JSON>). */
function batchFromQuery(params: URLSearchParams): { items: BatchItem[]; more: number } | null {
  try {
    const raw = params.get("batch");
    if (!raw) return null;
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const list = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(list)) return null;

    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const items: BatchItem[] = [];
    for (const e of list.slice(0, 3)) {
      const amount = Number(e?.a);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 99_999_999_999) continue;
      const d = str(e?.d, 10);
      const t = str(e?.t, 5);
      items.push({
        amount: Math.round(amount),
        bank: str(e?.b, 40) || "Other",
        note: str(e?.n, 160),
        receiverName: str(e?.to, 120),
        receiverBank: str(e?.tb, 60),
        date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null,
        time: /^\d{2}:\d{2}$/.test(t) ? t : null,
      });
    }
    const more = Math.max(0, Math.min(99, Number(params.get("more")) || 0));
    return items.length ? { items, more } : null;
  } catch {
    return null;
  }
}

/** Date + time of a batch item in the phone's own time zone (missing parts fall back to now). */
function whenOfItem(item: BatchItem): Date {
  const now = new Date();
  const nowTime = `${p2(now.getHours())}:${p2(now.getMinutes())}`;
  // A history list gives the day but no time: keep today's real time, use midday for earlier days
  if (item.date) return new Date(`${item.date}T${item.time ?? (item.date === toLocalDay(now) ? nowTime : "12:00")}:00`);
  if (item.time) return new Date(`${toLocalDay(now)}T${item.time}:00`);
  return now;
}

function shiftMonth(fromDate: string, delta: number) {
  const [y, m] = fromDate.split("-").map(Number);
  const target = new Date(y, m - 1 + delta, 1);
  return monthBounds(target.getFullYear(), target.getMonth());
}

function monthLabel(fromDate: string, toDate: string): string | null {
  const [y, m] = fromDate.split("-").map(Number);
  const b = monthBounds(y, m - 1);
  if (b.from !== fromDate || b.to !== toDate) return null;
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

export default function ExpenseApp() {
  const [user, setUser] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [checking, setChecking] = useState(true);
  const isUnlocked = user !== null;

  const initial = useMemo(() => {
    const now = new Date();
    return monthBounds(now.getFullYear(), now.getMonth());
  }, []);
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [customRange, setCustomRange] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [multi, setMulti] = useState<{ items: BatchItem[]; more: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isClearOpen, setIsClearOpen] = useState(false);

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);

  const [banks, setBanks] = useState<BankItem[]>([]);
  const [isBanksOpen, setIsBanksOpen] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    }).catch(() => {});
    setUser(null);
    setTransactions([]);
    setCategories([]);
    setBanks([]);
  }, []);

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers || {}) },
    });
    if (res.status === 401) setUser(null); // session expired
    return res;
  }, []);

  // iOS Shortcut link -> open the "choose a category" popup
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const quick = params.get("quick");
    if (quick === "multi") {
      const batch = batchFromQuery(params);
      if (batch) setMulti(batch);
      window.history.replaceState({}, "", "/");
    } else if (quick === "1") {
      setSheet({ mode: "quick", draft: draftFromQuery(params) });
      window.history.replaceState({}, "", "/");
    }
  }, []);

  // Restore the login session on start
  useEffect(() => {
    fetch("/api/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.user && setUser(d.user.username))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  // Theme: the device copy (applied before paint) is shown first; the account's saved choice replaces it after login
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || typeof d?.darkMode !== "boolean") return;
        setDark(d.darkMode);
        applyTheme(d.darkMode);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  const toggleDark = async () => {
    const next = !dark;
    setDark(next);
    applyTheme(next);
    try {
      const res = await api("/api/settings", { method: "PATCH", body: JSON.stringify({ darkMode: next }) });
      if (!res.ok) throw new Error("save failed");
    } catch {
      showToast("Theme changed on this phone but could not be saved to your account");
    }
  };

  const fetchTransactions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError("");
    try {
      // Day boundaries in the phone's own time zone
      const from = new Date(`${fromDate}T00:00:00`).toISOString();
      const to = new Date(`${toDate}T23:59:59.999`).toISOString();
      const res = await api(`/api/transactions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
      if (res.ok) {
        const data = await res.json();
        setTransactions(data.transactions || []);
      } else if (res.status !== 401) {
        const data = await res.json().catch(() => ({}));
        setLoadError(data.error || "Could not load transactions");
      }
    } catch {
      setLoadError("Connection error");
    } finally {
      setLoading(false);
    }
  }, [api, user, fromDate, toDate]);

  const loadCategories = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api("/api/categories");
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
      }
    } catch {
      /* the list keeps its previous value */
    }
  }, [api, user]);

  useEffect(() => {
    if (isUnlocked) loadCategories();
  }, [isUnlocked, loadCategories]);

  const loadBanks = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api("/api/banks");
      if (res.ok) {
        const data = await res.json();
        setBanks(data.banks || []);
      }
    } catch {
      /* the list keeps its previous value */
    }
  }, [api, user]);

  useEffect(() => {
    if (isUnlocked) loadBanks();
  }, [isUnlocked, loadBanks]);

  // A filter on a category that was renamed or deleted falls back to "All"
  useEffect(() => {
    if (selectedCategory !== "All" && categories.length > 0 && !categories.some((c) => c.name === selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categories, selectedCategory]);

  useEffect(() => {
    if (isUnlocked) fetchTransactions();
  }, [isUnlocked, fetchTransactions]);

  /* ----------------------------- derived data ----------------------------- */

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, { sum: number; count: number }>();
    for (const c of categories) totals.set(c.name, { sum: 0, count: 0 });
    for (const t of transactions) {
      const e = totals.get(t.category);
      if (e) {
        e.sum += Number(t.amount);
        e.count += 1;
      }
    }
    return totals;
  }, [transactions, categories]);

  const grandTotal = useMemo(
    () => transactions.reduce((s, t) => s + Number(t.amount), 0),
    [transactions]
  );

  const filtered = useMemo(
    () => (selectedCategory === "All" ? transactions : transactions.filter((t) => t.category === selectedCategory)),
    [transactions, selectedCategory]
  );

  const filteredTotal = useMemo(() => filtered.reduce((s, t) => s + Number(t.amount), 0), [filtered]);

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; sum: number; items: Transaction[] }>();
    for (const tx of filtered) {
      const dt = new Date(tx.transaction_date);
      const key = toLocalDay(dt);
      let g = map.get(key);
      if (!g) {
        g = {
          label: dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }),
          sum: 0,
          items: [],
        };
        map.set(key, g);
      }
      g.sum += Number(tx.amount);
      g.items.push(tx);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const styleOf = (name: string) => styleFor(categories.find((c) => c.name === name)?.color);

  /* -------------------------------- actions ------------------------------- */

  const openNew = () => {
    const bank = banks.find((b) => b.name === DEFAULT_BANK)?.name ?? banks[0]?.name ?? "";
    setSheet({ mode: "new", draft: { ...blankDraft(), bank } });
  };
  const openEdit = (tx: Transaction) =>
    setSheet({ mode: "edit", draft: draftFromTransaction(tx), editingId: tx.id });

  const patchDraft = (patch: Partial<Draft>) =>
    setSheet((s) => (s ? { ...s, draft: { ...s.draft, ...patch } } : s));

  const save = async (category: Category) => {
    if (!sheet) return;
    const d = sheet.draft;
    const amount = parseAmountInput(d.amount);
    if (!amount) return;

    const parsedWhen = new Date(d.date);
    const when = Number.isNaN(parsedWhen.getTime()) ? new Date() : parsedWhen;
    const payload = {
      amount,
      bank: d.bank || "Other",
      category,
      note: d.note,
      receiver_name: d.receiverName,
      receiver_bank: d.receiverBank,
      transaction_date: when.toISOString(),
    };

    setBusy(true);
    try {
      const editing = sheet.mode === "edit" && sheet.editingId;
      const res = await api(editing ? `/api/transactions?id=${sheet.editingId}` : "/api/transactions", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setSheet(null);
        // If the receipt's date is outside the month on screen, jump to that month
        const savedDay = toLocalDay(when);
        if (savedDay < fromDate || savedDay > toDate) {
          const [sy, sm] = savedDay.split("-").map(Number);
          const b = monthBounds(sy, sm - 1);
          setFromDate(b.from);
          setToDate(b.to);
          showToast(`Saved to ${category} (${b.from.slice(0, 7)})`);
        } else {
          showToast(editing ? "Changes saved" : `Saved to ${category}`);
          fetchTransactions();
        }
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Could not save");
      }
    } catch {
      showToast("Connection error, not saved");
    } finally {
      setBusy(false);
    }
  };

  const pickCategory = (category: Category) => {
    if (!sheet) return;
    if (sheet.mode === "edit") patchDraft({ category });
    else save(category);
  };

  /** Save the receipts chosen in the step-by-step popup, one request each. */
  const saveMulti = async (picks: Pick[]) => {
    if (!multi) return;
    setBusy(true);
    let saved = 0;
    let duplicates = 0;
    let failed = 0;
    let firstSaved: Date | null = null;

    try {
      for (let i = 0; i < multi.items.length; i++) {
        const category = picks[i];
        if (!category) continue; // skipped
        const item = multi.items[i];
        const when = whenOfItem(item);
        try {
          const res = await api("/api/transactions", {
            method: "POST",
            body: JSON.stringify({
              amount: item.amount,
              bank: item.bank,
              category,
              note: item.note,
              receiver_name: item.receiverName,
              receiver_bank: item.receiverBank,
              transaction_date: when.toISOString(),
              // a receipt with its own date and time can be matched against what is already saved
              checkDuplicate: !!(item.date && item.time),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) failed++;
          else if (data.duplicate) duplicates++;
          else {
            saved++;
            if (!firstSaved) firstSaved = when;
          }
        } catch {
          failed++;
        }
      }
    } finally {
      setBusy(false);
    }

    // Keep the popup open if nothing went through, so the choices are not lost
    if (saved === 0 && duplicates === 0 && failed > 0) {
      showToast("Could not save, check your connection");
      return;
    }
    setMulti(null);
    showToast(
      [
        saved ? `Saved ${saved} expense${saved === 1 ? "" : "s"}` : "Nothing new saved",
        duplicates ? `${duplicates} already saved` : "",
        failed ? `${failed} failed` : "",
      ]
        .filter(Boolean)
        .join(", ")
    );

    const first = firstSaved as Date | null;
    const day = first ? toLocalDay(first) : null;
    if (day && (day < fromDate || day > toDate)) {
      const [sy, sm] = day.split("-").map(Number);
      const b = monthBounds(sy, sm - 1);
      setFromDate(b.from);
      setToDate(b.to);
    } else {
      fetchTransactions();
    }
  };

  const deleteEditing = async () => {
    if (!sheet?.editingId) return;
    setBusy(true);
    try {
      const res = await api(`/api/transactions?id=${sheet.editingId}`, { method: "DELETE" });
      if (res.ok) {
        setTransactions((prev) => prev.filter((t) => t.id !== sheet.editingId));
        setSheet(null);
        showToast("Deleted");
      } else showToast("Could not delete");
    } finally {
      setBusy(false);
    }
  };

  const clearDatabase = async () => {
    const res = await api(`/api/transactions?clearAll=true`, { method: "DELETE" });
    if (res.ok) {
      setTransactions([]);
      setIsClearOpen(false);
      showToast("All transactions deleted");
    }
  };

  /* --------------------------------- screens ------------------------------- */

  if (checking) return <div className="min-h-screen bg-cream" />;
  if (!user) return <AuthScreen hasPending={sheet !== null || multi !== null} onAuthed={setUser} />;

  const label = monthLabel(fromDate, toDate);

  return (
    <div className="mx-auto min-h-screen max-w-md px-4 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))]">
      {/* HEADER */}
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Expenses</h1>
          <p className="text-xs text-muted">{user} · monthly review</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={toggleDark}
            aria-label="Dark mode"
            aria-pressed={dark}
            className={`rounded-full border border-line p-2.5 transition ${
              dark ? "bg-ink text-onInk" : "bg-surface text-ink hover:bg-pastelLavender/60"
            }`}
          >
            <Moon className={`h-4 w-4 ${dark ? "fill-current" : ""}`} />
          </button>
          <button
            onClick={() => setIsCategoriesOpen(true)}
            aria-label="Manage categories"
            className="rounded-full border border-line bg-surface p-2.5 text-ink transition hover:bg-pastelSage/40"
          >
            <Tags className="h-4 w-4" />
          </button>
          <button
            onClick={() => setIsBanksOpen(true)}
            aria-label="Manage banks"
            className="rounded-full border border-line bg-surface p-2.5 text-ink transition hover:bg-pastelBlue/40"
          >
            <Landmark className="h-4 w-4" />
          </button>
          <button
            onClick={fetchTransactions}
            aria-label="Refresh"
            className="rounded-full border border-line bg-surface p-2.5 text-ink transition hover:bg-pastelSage/40"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={logout}
            aria-label="Log out"
            className="rounded-full border border-line bg-surface p-2.5 text-muted"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* MONTH NAVIGATOR */}
      <div className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex items-center justify-between">
          <button
            aria-label="Previous month"
            onClick={() => {
              const b = shiftMonth(fromDate, -1);
              setFromDate(b.from);
              setToDate(b.to);
            }}
            className="rounded-full bg-cream p-2 text-ink"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => setCustomRange((v) => !v)}
            className="text-sm font-semibold"
            aria-label="Toggle custom date range"
          >
            {label ?? `${fromDate} → ${toDate}`}
          </button>
          <button
            aria-label="Next month"
            onClick={() => {
              const b = shiftMonth(fromDate, 1);
              setFromDate(b.from);
              setToDate(b.to);
            }}
            className="rounded-full bg-cream p-2 text-ink"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {customRange && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="min-w-0 text-[10px] text-muted">
              From
              <input
                type="date"
                value={fromDate}
                onChange={(e) => e.target.value && setFromDate(e.target.value)}
                className="mt-1 w-full min-w-0 appearance-none rounded-xl border border-edge bg-cream px-2.5 py-2 text-center text-ink"
              />
            </label>
            <label className="min-w-0 text-[10px] text-muted">
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) => e.target.value && setToDate(e.target.value)}
                className="mt-1 w-full min-w-0 appearance-none rounded-xl border border-edge bg-cream px-2.5 py-2 text-center text-ink"
              />
            </label>
          </div>
        )}
      </div>

      {/* TOTAL + PER-CATEGORY BREAKDOWN */}
      <div className="mb-4 rounded-3xl border border-line bg-surface p-5 shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
        <div className="flex items-end justify-between">
          <div>
            <p className="mb-1 text-xs text-muted">
              Total{selectedCategory === "All" ? "" : ` · ${selectedCategory}`}
            </p>
            <p className="text-2xl font-bold tracking-tight">{formatVND(filteredTotal)}</p>
          </div>
          <span className="rounded-full border border-line bg-cream px-3 py-1 text-xs text-muted">
            {filtered.length} items
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={() => setSelectedCategory("All")}
            aria-pressed={selectedCategory === "All"}
            className={`block w-full rounded-xl px-2 py-1.5 text-left transition ${
              selectedCategory === "All" ? "bg-cream ring-1 ring-ink/10" : ""
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">
                All <span className="font-normal text-muted">· {transactions.length}</span>
              </span>
              <span className="font-semibold">{formatVND(grandTotal)}</span>
            </div>
          </button>
          {categories.map((cat) => {
            const st = styleFor(cat.color);
            const t = categoryTotals.get(cat.name) ?? { sum: 0, count: 0 };
            const pct = grandTotal > 0 ? Math.round((t.sum / grandTotal) * 100) : 0;
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => setSelectedCategory(active ? "All" : cat.name)}
                className={`block w-full rounded-xl px-2 py-1.5 text-left transition ${
                  active ? `${st.bg} ring-1 ring-ink/10` : ""
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {cat.name} <span className="font-normal text-muted">· {t.count}</span>
                  </span>
                  <span className="font-semibold">{formatVND(t.sum)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-cream">
                  <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* LIST */}
      {loadError && (
        <p className="mb-3 rounded-xl bg-pastelRose px-3 py-2 text-xs text-ink">{loadError}</p>
      )}

      {loading && transactions.length === 0 ? (
        <p className="py-10 text-center text-xs text-muted">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-line bg-surface py-12 text-center">
          <p className="text-sm text-muted">No transactions in this range</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(([day, g]) => (
            <section key={day}>
              <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-muted">
                <span className="font-medium uppercase tracking-wide">{g.label}</span>
                <span>{formatVND(g.sum)}</span>
              </div>
              <div className="space-y-2">
                {g.items.map((tx) => {
                  const st = styleOf(tx.category);
                  const time = new Date(tx.transaction_date).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const title = tx.receiver_name || tx.note || "Transaction";
                  const sub = tx.receiver_name ? tx.note : "";
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => openEdit(tx)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left transition active:scale-[0.99]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{title}</p>
                        <p className="mb-1.5 truncate text-xs text-muted">
                          {time}
                          {sub ? ` · ${sub}` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${st.bg}`}>
                            {tx.category}
                          </span>
                          <span className="rounded-md border border-line bg-cream px-2 py-0.5 text-[11px] font-medium text-muted">
                            {tx.bank}
                            {tx.receiver_bank ? ` → ${tx.receiver_bank}` : ""}
                          </span>
                        </div>
                      </div>
                      <span className="whitespace-nowrap text-sm font-semibold">{formatVND(tx.amount)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className="mt-10 text-center">
        <button onClick={() => setIsClearOpen(true)} className="text-[11px] text-muted underline underline-offset-2">
          Delete all data…
        </button>
      </div>

      {/* FLOATING ADD BUTTON */}
      <button
        onClick={openNew}
        aria-label="Add expense"
        className="fixed right-5 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-onInk shadow-lg transition active:scale-95"
        style={{ bottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
      >
        <Plus className="h-6 w-6" />
      </button>

      {/* ADD / QUICK / EDIT SHEET */}
      {sheet && (
        <TransactionSheet
          key={`${sheet.mode}-${sheet.editingId ?? "new"}`}
          mode={sheet.mode}
          draft={sheet.draft}
          categories={categories}
          banks={banks}
          busy={busy}
          onChange={patchDraft}
          onClose={() => setSheet(null)}
          onPickCategory={pickCategory}
          onSaveEdit={() => save(sheet.draft.category)}
          onDelete={deleteEditing}
        />
      )}

      {/* SEVERAL RECEIPTS ON ONE SCREENSHOT */}
      {multi && (
        <MultiExpenseSheet
          items={multi.items}
          more={multi.more}
          categories={categories}
          busy={busy}
          onSave={saveMulti}
          onClose={() => setMulti(null)}
        />
      )}

      {/* MANAGE CATEGORIES */}
      {isCategoriesOpen && (
        <CategoryManager
          categories={categories}
          api={api}
          onChanged={() => {
            loadCategories();
            fetchTransactions();
          }}
          onClose={() => setIsCategoriesOpen(false)}
        />
      )}

      {/* MANAGE BANKS */}
      {isBanksOpen && (
        <BankManager
          banks={banks}
          api={api}
          onChanged={() => {
            loadBanks();
            fetchTransactions();
          }}
          onClose={() => setIsBanksOpen(false)}
        />
      )}

      {/* CLEAR DATABASE */}
      {isClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-3xl border border-line bg-surface p-6 text-center">
            <h3 className="mb-2 text-base font-semibold">Delete all data?</h3>
            <p className="mb-5 text-xs text-muted">
              This permanently deletes every recorded transaction, in every month.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setIsClearOpen(false)} className="rounded-xl bg-cream py-2.5 text-xs font-medium">
                Cancel
              </button>
              <button
                onClick={clearDatabase}
                className="rounded-xl border border-roseEdge bg-pastelRose py-2.5 text-xs font-semibold"
              >
                Delete all
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div
          className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4"
          style={{ bottom: "max(6rem, env(safe-area-inset-bottom))" }}
        >
          <div className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-onInk shadow-lg">{toast}</div>
        </div>
      )}
    </div>
  );
}
