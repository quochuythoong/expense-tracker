"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Lock, LogOut, Plus, RefreshCw } from "lucide-react";
import TransactionSheet, { Draft, SheetMode } from "@/components/TransactionSheet";
import {
  CATEGORIES,
  Category,
  Transaction,
  formatVND,
  monthBounds,
  parseAmountInput,
  toLocalDay,
  toLocalInput,
} from "@/lib/types";

const PIN_KEY = "expense_app_pin";

interface SheetState {
  mode: SheetMode;
  draft: Draft;
  editingId?: string;
}

const p2 = (n: number) => String(n).padStart(2, "0");

function blankDraft(): Draft {
  return {
    amount: "",
    bank: "Techcombank",
    category: "Daily",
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
    category: "Daily",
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
  const [pin, setPin] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [authError, setAuthError] = useState("");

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
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isClearOpen, setIsClearOpen] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const lock = useCallback(() => {
    try {
      localStorage.removeItem(PIN_KEY);
    } catch {
      /* private mode */
    }
    setIsUnlocked(false);
    setPin("");
    setTransactions([]);
  }, []);

  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await fetch(path, {
        ...init,
        headers: { "Content-Type": "application/json", "x-app-pin": pin, ...(init.headers || {}) },
      });
      if (res.status === 401) lock();
      return res;
    },
    [pin, lock]
  );

  // iOS Shortcut link -> open the "choose a category" popup
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("quick") === "1") {
      setSheet({ mode: "quick", draft: draftFromQuery(params) });
      window.history.replaceState({}, "", "/");
    }
  }, []);

  const verifyPin = useCallback(async (candidate: string, silent = false) => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: candidate }),
      });
      if (res.ok) {
        try {
          localStorage.setItem(PIN_KEY, candidate);
        } catch {
          /* private mode */
        }
        setPin(candidate);
        setIsUnlocked(true);
        setAuthError("");
      } else if (!silent) {
        setAuthError(res.status === 429 ? "Too many attempts, try later" : "Incorrect PIN");
      }
    } catch {
      if (!silent) setAuthError("Connection error");
    }
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PIN_KEY);
      if (saved) verifyPin(saved, true);
    } catch {
      /* private mode */
    }
  }, [verifyPin]);

  const fetchTransactions = useCallback(async () => {
    if (!pin) return;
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
  }, [api, pin, fromDate, toDate]);

  useEffect(() => {
    if (isUnlocked) fetchTransactions();
  }, [isUnlocked, fetchTransactions]);

  /* ----------------------------- derived data ----------------------------- */

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, { sum: number; count: number }>();
    for (const c of CATEGORIES) totals.set(c.name, { sum: 0, count: 0 });
    for (const t of transactions) {
      const e = totals.get(t.category);
      if (e) {
        e.sum += Number(t.amount);
        e.count += 1;
      }
    }
    return totals;
  }, [transactions]);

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

  /* -------------------------------- actions ------------------------------- */

  const openNew = () => setSheet({ mode: "new", draft: blankDraft() });
  const openEdit = (tx: Transaction) =>
    setSheet({ mode: "edit", draft: draftFromTransaction(tx), editingId: tx.id });

  const patchDraft = (patch: Partial<Draft>) =>
    setSheet((s) => (s ? { ...s, draft: { ...s.draft, ...patch } } : s));

  const save = async (category: Category) => {
    if (!sheet) return;
    const d = sheet.draft;
    const amount = parseAmountInput(d.amount);
    if (!amount) return;

    const when = new Date(d.date);
    const payload = {
      amount,
      bank: d.bank || "Other",
      category,
      note: d.note,
      receiver_name: d.receiverName,
      receiver_bank: d.receiverBank,
      transaction_date: (Number.isNaN(when.getTime()) ? new Date() : when).toISOString(),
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
        showToast(editing ? "Changes saved" : `Saved to ${category}`);
        fetchTransactions();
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

  if (!isUnlocked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-cream p-6">
        <div className="w-full max-w-xs rounded-3xl border border-line bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-pastelSage">
            <Lock className="h-5 w-5 text-ink" />
          </div>
          <h1 className="mb-1 text-lg font-semibold">Expense Tracker</h1>
          <p className="mb-6 text-xs text-muted">
            {sheet ? "Enter PIN to save this transaction" : "Enter PIN to continue"}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              verifyPin(pinInput);
            }}
            className="space-y-4"
          >
            <input
              type="password"
              inputMode="numeric"
              placeholder="••••••"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              className="w-full rounded-2xl border border-[#E2E0D8] bg-cream py-3 text-center text-xl tracking-[0.5em] focus:border-ink focus:outline-none"
              autoFocus
            />
            {authError && <p className="text-xs font-medium text-red-500">{authError}</p>}
            <button
              type="submit"
              className="w-full rounded-2xl bg-ink py-3 text-sm font-medium text-white transition active:scale-[0.99]"
            >
              Unlock
            </button>
          </form>
        </div>
      </div>
    );
  }

  const label = monthLabel(fromDate, toDate);

  return (
    <div className="mx-auto min-h-screen max-w-md px-4 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))]">
      {/* HEADER */}
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Expenses</h1>
          <p className="text-xs text-muted">Monthly review</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchTransactions}
            aria-label="Refresh"
            className="rounded-full border border-line bg-white p-2.5 text-ink transition hover:bg-pastelSage/40"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={lock}
            aria-label="Lock"
            className="rounded-full border border-line bg-white p-2.5 text-muted"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* MONTH NAVIGATOR */}
      <div className="mb-4 rounded-2xl border border-line bg-white p-3">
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
                className="mt-1 w-full min-w-0 appearance-none rounded-xl border border-[#E6E4DD] bg-cream px-2.5 py-2 text-center text-ink"
              />
            </label>
            <label className="min-w-0 text-[10px] text-muted">
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) => e.target.value && setToDate(e.target.value)}
                className="mt-1 w-full min-w-0 appearance-none rounded-xl border border-[#E6E4DD] bg-cream px-2.5 py-2 text-center text-ink"
              />
            </label>
          </div>
        )}
      </div>

      {/* TOTAL + PER-CATEGORY BREAKDOWN */}
      <div className="mb-4 rounded-3xl border border-line bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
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
          {CATEGORIES.map((cat) => {
            const t = categoryTotals.get(cat.name) ?? { sum: 0, count: 0 };
            const pct = grandTotal > 0 ? Math.round((t.sum / grandTotal) * 100) : 0;
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => setSelectedCategory(active ? "All" : cat.name)}
                className={`block w-full rounded-xl px-2 py-1.5 text-left transition ${
                  active ? `${cat.bg} ring-1 ring-ink/10` : ""
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {cat.name} <span className="font-normal text-muted">· {t.count}</span>
                  </span>
                  <span className="font-semibold">{formatVND(t.sum)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-cream">
                  <div className={`h-full rounded-full ${cat.bar}`} style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* CATEGORY FILTER */}
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
        {["All", ...CATEGORIES.map((c) => c.name)].map((name) => {
          const cat = CATEGORIES.find((c) => c.name === name);
          const active = selectedCategory === name;
          return (
            <button
              key={name}
              onClick={() => setSelectedCategory(name)}
              className={`whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                active
                  ? cat
                    ? `${cat.bg} ${cat.border} text-ink ring-1 ring-ink/20`
                    : "border-ink bg-ink text-white"
                  : "border-line bg-white text-muted"
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      {/* LIST */}
      {loadError && (
        <p className="mb-3 rounded-xl bg-pastelRose px-3 py-2 text-xs text-ink">{loadError}</p>
      )}

      {loading && transactions.length === 0 ? (
        <p className="py-10 text-center text-xs text-muted">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-line bg-white py-12 text-center">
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
                  const cat = CATEGORIES.find((c) => c.name === tx.category);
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
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-white p-3.5 text-left transition active:scale-[0.99]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{title}</p>
                        <p className="mb-1.5 truncate text-xs text-muted">
                          {time}
                          {sub ? ` · ${sub}` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cat?.bg ?? "bg-gray-100"}`}>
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
        className="fixed right-5 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-white shadow-lg transition active:scale-95"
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
          busy={busy}
          onChange={patchDraft}
          onClose={() => setSheet(null)}
          onPickCategory={pickCategory}
          onSaveEdit={() => save(sheet.draft.category)}
          onDelete={deleteEditing}
        />
      )}

      {/* CLEAR DATABASE */}
      {isClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-3xl border border-line bg-white p-6 text-center">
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
                className="rounded-xl border border-[#E5C1C1] bg-pastelRose py-2.5 text-xs font-semibold"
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
          <div className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-white shadow-lg">{toast}</div>
        </div>
      )}
    </div>
  );
}
