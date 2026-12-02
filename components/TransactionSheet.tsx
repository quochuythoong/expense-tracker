"use client";

import React, { useState } from "react";
import { Check, ChevronDown, Trash2, X } from "lucide-react";
import {
  BankItem,
  Category,
  CategoryItem,
  RECEIVER_BANK_SUGGESTIONS,
  formatVND,
  parseAmountInput,
  styleFor,
} from "@/lib/types";

export interface Draft {
  amount: string; // digits only
  bank: string;
  category: Category;
  note: string;
  receiverName: string;
  receiverBank: string;
  date: string; // value for <input type="datetime-local">, device local time
}

export type SheetMode = "quick" | "new" | "edit";

interface Props {
  mode: SheetMode;
  draft: Draft;
  categories: CategoryItem[];
  banks: BankItem[];
  busy: boolean;
  onChange: (patch: Partial<Draft>) => void;
  onClose: () => void;
  /** quick/new: tapping a category saves immediately. edit: it only selects. */
  onPickCategory: (category: Category) => void;
  /** edit mode: "Save changes" */
  onSaveEdit: () => void;
  onDelete: () => void;
}

const fieldClass =
  "w-full rounded-xl border border-[#E6E4DD] bg-cream px-3 py-2.5 text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none";

function summary(d: Draft): string {
  const when = d.date
    ? new Date(d.date).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const to = d.receiverName
    ? `To ${d.receiverName}${d.receiverBank ? ` (${d.receiverBank})` : ""}`
    : d.receiverBank
    ? `To ${d.receiverBank}`
    : "No receiver";
  return [when, to, d.note].filter(Boolean).join(" · ");
}

export default function TransactionSheet({
  mode,
  draft,
  categories,
  banks: bankItems,
  busy,
  onChange,
  onClose,
  onPickCategory,
  onSaveEdit,
  onDelete,
}: Props) {
  const [detailsOpen, setDetailsOpen] = useState(mode === "new");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const amount = parseAmountInput(draft.amount);
  const canSave = amount > 0 && !busy;
  // The user's own banks; a bank detected by the shortcut that is not in the list yet is shown too
  const names = bankItems.map((b) => b.name);
  const banks = draft.bank && !names.includes(draft.bank) ? [...names, draft.bank] : names;
  const title = mode === "edit" ? "Edit transaction" : mode === "quick" ? "New transaction" : "Add expense";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[2px] sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full bg-cream p-2 text-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {/* AMOUNT */}
          <div>
            <label className="mb-1 block text-xs text-muted">Amount (VND)</label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="150000"
              value={draft.amount}
              onChange={(e) => onChange({ amount: e.target.value.replace(/\D/g, "") })}
              className="w-full rounded-2xl border border-[#E6E4DD] bg-cream px-4 py-3 text-2xl font-bold focus:border-ink focus:outline-none"
              style={{ fontSize: 24 }}
              autoFocus={mode === "new" || (mode === "quick" && amount === 0)}
            />
            <p className="mt-1 h-4 text-xs text-muted">{amount > 0 ? formatVND(amount) : ""}</p>
          </div>

          {/* BANK (money left from) */}
          <div>
            <label className="mb-1.5 block text-xs text-muted">Paid from</label>
            <div className="flex flex-wrap gap-1.5">
              {banks.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onChange({ bank: b })}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    draft.bank === b
                      ? "border-ink bg-ink text-white"
                      : "border-[#E6E4DD] bg-cream text-ink"
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          {/* DETAILS: receiver, note, date */}
          <div className="rounded-2xl border border-line">
            <button
              type="button"
              onClick={() => setDetailsOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left"
              aria-expanded={detailsOpen}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted">Details</span>
                {!detailsOpen && (
                  <span className="mt-0.5 block truncate text-xs text-ink">{summary(draft)}</span>
                )}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted transition ${detailsOpen ? "rotate-180" : ""}`}
              />
            </button>

            {detailsOpen && (
              <div className="space-y-3 border-t border-line px-3.5 pb-3.5 pt-3">
                <div>
                  <label className="mb-1 block text-xs text-muted">Receiver</label>
                  <input
                    type="text"
                    placeholder="Who received the money"
                    value={draft.receiverName}
                    onChange={(e) => onChange({ receiverName: e.target.value })}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Receiver&apos;s bank</label>
                  <input
                    type="text"
                    list="receiver-banks"
                    placeholder="e.g. Techcombank"
                    value={draft.receiverBank}
                    onChange={(e) => onChange({ receiverBank: e.target.value })}
                    className={fieldClass}
                  />
                  <datalist id="receiver-banks">
                    {RECEIVER_BANK_SUGGESTIONS.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Note</label>
                  <input
                    type="text"
                    placeholder="Lunch, Grab, groceries..."
                    value={draft.note}
                    onChange={(e) => onChange({ note: e.target.value })}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Date &amp; time</label>
                  <input
                    type="datetime-local"
                    value={draft.date}
                    onChange={(e) => onChange({ date: e.target.value })}
                    className={`${fieldClass} min-w-0 appearance-none`}
                  />
                </div>
              </div>
            )}
          </div>

          {/* CATEGORY */}
          <div>
            <label className="mb-2 block text-xs text-muted">
              {mode === "edit" ? "Category" : "Tap a category to save:"}
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {categories.map((cat) => {
                const selected = mode === "edit" && draft.category === cat.name;
                const st = styleFor(cat.color);
                return (
                  <button
                    key={cat.name}
                    type="button"
                    disabled={!canSave}
                    onClick={() => onPickCategory(cat.name)}
                    className={`${st.bg} ${st.border} flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-3.5 text-xs font-semibold text-ink transition active:scale-[0.98] disabled:opacity-50 ${
                      selected ? "ring-2 ring-ink" : ""
                    }`}
                  >
                    <Check className={`h-3.5 w-3.5 shrink-0 ${selected || mode !== "edit" ? "" : "opacity-0"}`} />
                    <span className="truncate">{cat.name}</span>
                  </button>
                );
              })}
            </div>
            {amount === 0 && (
              <p className="mt-2 text-xs text-muted">Enter the amount to enable saving.</p>
            )}
            {categories.length === 0 && (
              <p className="mt-2 text-xs text-muted">Loading categories...</p>
            )}
          </div>

          {mode === "edit" && (
            <div className="grid grid-cols-[1fr_auto] gap-2.5 pt-1">
              <button
                type="button"
                disabled={!canSave}
                onClick={onSaveEdit}
                className="rounded-2xl bg-ink py-3 text-sm font-medium text-white active:scale-[0.99] disabled:opacity-50"
              >
                Save changes
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
                className="flex items-center gap-1.5 rounded-2xl border border-[#E5C1C1] bg-pastelRose px-4 py-3 text-sm font-medium"
              >
                <Trash2 className="h-4 w-4" />
                {confirmDelete ? "Confirm" : "Delete"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
