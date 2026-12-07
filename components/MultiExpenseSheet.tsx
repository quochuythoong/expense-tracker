"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, X } from "lucide-react";
import { CategoryItem, formatVND, styleFor } from "@/lib/types";

/** One expense read from a screenshot that showed several receipts. */
export interface BatchItem {
  amount: number;
  bank: string;
  note: string;
  receiverName: string;
  receiverBank: string;
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:mm
}

/** null = not decided yet, "" = skipped, otherwise the category name */
export type Pick = string | null;

interface Props {
  items: BatchItem[];
  /** receipts found beyond the first three */
  more: number;
  categories: CategoryItem[];
  busy: boolean;
  onSave: (picks: Pick[]) => void;
  onClose: () => void;
}

const ADVANCE_MS = 260;

function when(item: BatchItem): string {
  if (!item.date && !item.time) return "";
  const day = item.date
    ? new Date(`${item.date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
    : "";
  return [day, item.time].filter(Boolean).join(", ");
}

const who = (item: BatchItem) => item.receiverName || item.note || item.bank;

function ExpenseCard({ item }: { item: BatchItem }) {
  const route = `${item.bank}${item.receiverBank ? ` → ${item.receiverBank}` : ""}`;
  const extra = item.receiverName && item.note ? item.note : "";
  return (
    <div className="rounded-2xl border border-line bg-cream px-4 py-3">
      <p className="text-2xl font-bold tracking-tight">{formatVND(item.amount)}</p>
      <p className="mt-0.5 truncate text-sm font-medium">{who(item)}</p>
      <p className="truncate text-xs text-muted">
        {[route, extra, when(item)].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}

export default function MultiExpenseSheet({ items, more, categories, busy, onSave, onClose }: Props) {
  const n = items.length;
  const [picks, setPicks] = useState<Pick[]>(() => items.map(() => null));
  const [step, setStep] = useState(0); // 0..n-1 = a receipt, n = review
  const [fromReview, setFromReview] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const review = step === n;
  const decided = picks.filter((p) => p !== null).length;
  const saveCount = picks.filter((p) => p).length;

  const goAfterChoice = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setStep((s) => (fromReview ? n : Math.min(s + 1, n)));
      setFromReview(false);
    }, ADVANCE_MS);
  };

  const choose = (category: string) => {
    setPicks((p) => p.map((v, i) => (i === step ? category : v)));
    goAfterChoice();
  };

  const skip = () => {
    setPicks((p) => p.map((v, i) => (i === step ? "" : v)));
    goAfterChoice();
  };

  const back = () => {
    if (timer.current) clearTimeout(timer.current);
    setFromReview(false);
    setStep((s) => Math.max(0, s - 1));
  };

  const title = review ? "Review" : `Receipt ${step + 1} of ${n}`;
  const current = review ? null : items[step];
  const chosen = review ? null : picks[step];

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
        className="flex h-[88dvh] max-h-[760px] w-full max-w-md flex-col rounded-t-3xl border border-line bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl"
      >
        {/* HEADER */}
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={back}
                aria-label="Back"
                className="rounded-full bg-cream p-2 text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="text-base font-semibold">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-cream p-2 text-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* PROGRESS */}
        <div className="mb-4 flex items-center gap-1.5" aria-hidden>
          {Array.from({ length: n + 1 }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full transition ${
                i === step ? "bg-ink" : i < step || (i < n && picks[i] !== null) ? "bg-ink/35" : "bg-cream"
              }`}
            />
          ))}
        </div>

        {!review && current ? (
          <>
            <ExpenseCard item={current} />
            <p className="mb-2 mt-4 text-xs text-muted">Tap a category:</p>

            {/* Only this list scrolls, so the card and the buttons below always stay on screen */}
            <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1 pt-1">
              <div className="grid grid-cols-2 gap-2.5">
                {categories.map((cat) => {
                  const st = styleFor(cat.color);
                  const selected = chosen === cat.name;
                  const dim = chosen !== null && chosen !== "" && !selected;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => choose(cat.name)}
                      className={`${st.bg} ${st.border} flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-3.5 text-xs font-semibold text-ink transition active:scale-[0.98] ${
                        selected ? "ring-2 ring-ink" : ""
                      } ${dim ? "opacity-35 saturate-50" : ""}`}
                    >
                      <Check className={`h-3.5 w-3.5 shrink-0 ${selected ? "" : "opacity-0"}`} />
                      <span className="truncate">{cat.name}</span>
                    </button>
                  );
                })}
              </div>
              {more > 0 && (
                <p className="mt-3 text-xs text-muted">
                  {more} more receipt{more === 1 ? "" : "s"} on the screenshot {more === 1 ? "was" : "were"} not included.
                  Only the top 3 are shown.
                </p>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={skip}
                className={`rounded-2xl border py-3 text-sm font-medium ${
                  chosen === "" ? "border-ink bg-cream" : "border-line bg-surface text-muted"
                }`}
              >
                Skip this one
              </button>
              <button
                type="button"
                disabled={chosen === null}
                onClick={() => setStep((s) => Math.min(s + 1, n))}
                className="flex items-center justify-center gap-1 rounded-2xl bg-ink py-3 text-sm font-medium text-onInk disabled:opacity-40"
              >
                {step === n - 1 ? "Review" : "Next"} <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">Tap a receipt to change its category.</p>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {items.map((item, i) => {
                const p = picks[i];
                const cat = categories.find((c) => c.name === p);
                const st = styleFor(cat?.color);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setFromReview(true);
                      setStep(i);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3 text-left active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{who(item)}</p>
                      <p className="truncate text-xs text-muted">{when(item)}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-sm font-semibold">{formatVND(item.amount)}</span>
                      {p ? (
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${st.bg}`}>{p}</span>
                      ) : p === "" ? (
                        <span className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-[11px] text-muted">
                          Skipped
                        </span>
                      ) : (
                        <span className="rounded-full bg-pastelRose px-2.5 py-0.5 text-[11px] font-medium">
                          Choose a category
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 space-y-2">
              {decided < n && <p className="text-center text-xs text-muted">Choose a category or skip each receipt.</p>}
              <button
                type="button"
                disabled={busy || decided < n || saveCount === 0}
                onClick={() => onSave(picks)}
                className="w-full rounded-2xl bg-ink py-3.5 text-sm font-medium text-onInk active:scale-[0.99] disabled:opacity-40"
              >
                {busy ? "Saving..." : saveCount === 0 ? "Nothing to save" : `OK, save ${saveCount} expense${saveCount === 1 ? "" : "s"}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
