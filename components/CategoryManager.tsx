"use client";

import React, { useState } from "react";
import { Check, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { CategoryItem, PALETTE, styleFor } from "@/lib/types";

interface Props {
  categories: CategoryItem[];
  api: (path: string, init?: RequestInit) => Promise<Response>;
  /** called after any change so the app reloads categories and transactions */
  onChanged: () => void;
  onClose: () => void;
}

interface Editing {
  id?: string; // undefined = new category
  name: string;
  color: string;
}

type DeleteStage = "idle" | "confirm" | "move";

const fieldClass =
  "w-full rounded-xl border border-[#E6E4DD] bg-cream px-3 py-2.5 text-ink focus:border-ink focus:outline-none";

export default function CategoryManager({ categories, api, onChanged, onClose }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<DeleteStage>("idle");
  const [moveCount, setMoveCount] = useState(0);
  const [moveTo, setMoveTo] = useState("");

  const open = (e: Editing) => {
    setEditing(e);
    setError("");
    setStage("idle");
    setMoveTo("");
  };

  const readError = async (res: Response) => {
    const data = await res.json().catch(() => ({}));
    return { message: (data.error as string) || "Something went wrong", data };
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      const res = editing.id
        ? await api(`/api/categories?id=${editing.id}`, {
            method: "PATCH",
            body: JSON.stringify({ name: editing.name, color: editing.color }),
          })
        : await api("/api/categories", {
            method: "POST",
            body: JSON.stringify({ name: editing.name, color: editing.color }),
          });
      if (res.ok) {
        setEditing(null);
        onChanged();
      } else setError((await readError(res)).message);
    } catch {
      setError("Connection error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing?.id) return;
    if (stage === "idle") {
      setStage("confirm");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const qs = `id=${editing.id}${stage === "move" && moveTo ? `&moveTo=${encodeURIComponent(moveTo)}` : ""}`;
      const res = await api(`/api/categories?${qs}`, { method: "DELETE" });
      if (res.ok) {
        setEditing(null);
        onChanged();
        return;
      }
      const { message, data } = await readError(res);
      if (res.status === 409 && data.needsMove) {
        setMoveCount(Number(data.count) || 0);
        const firstOther = categories.find((c) => c.id !== editing.id);
        setMoveTo(firstOther ? firstOther.name : "");
        setStage("move");
      } else {
        setError(message);
        setStage("idle");
      }
    } catch {
      setError("Connection error");
    } finally {
      setBusy(false);
    }
  };

  const others = editing?.id ? categories.filter((c) => c.id !== editing.id) : [];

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
        aria-label="Categories"
        className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{editing ? (editing.id ? "Edit category" : "New category") : "Categories"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-cream p-2 text-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!editing ? (
          <>
            <p className="mb-3 text-xs text-muted">These are only yours. Tap one to rename, recolour or delete it.</p>
            <div className="space-y-2">
              {categories.map((c) => {
                const st = styleFor(c.color);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => open({ id: c.id, name: c.name, color: c.color })}
                    className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 text-left active:scale-[0.99]"
                  >
                    <span className={`h-4 w-4 shrink-0 rounded-full border ${st.bg} ${st.border}`} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                    <ChevronRight className="h-4 w-4 text-muted" />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => open({ name: "", color: PALETTE[categories.length % PALETTE.length].key })}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-2xl bg-ink py-3 text-sm font-medium text-white active:scale-[0.99]"
            >
              <Plus className="h-4 w-4" /> Add category
            </button>
          </>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs text-muted">Name</label>
              <input
                type="text"
                value={editing.name}
                maxLength={30}
                placeholder="e.g. Kids, Travel, Groceries"
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className={fieldClass}
                autoFocus={!editing.id}
              />
            </div>

            <div>
              <label className="mb-2 block text-xs text-muted">Colour</label>
              <div className="flex flex-wrap gap-2.5">
                {PALETTE.map((p) => {
                  const selected = editing.color === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      aria-label={p.key}
                      onClick={() => setEditing({ ...editing, color: p.key })}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border ${p.bg} ${p.border} ${
                        selected ? "ring-2 ring-ink ring-offset-2" : ""
                      }`}
                    >
                      {selected && <Check className="h-4 w-4 text-ink" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {stage === "move" && (
              <div className="rounded-2xl border border-[#E5C1C1] bg-pastelRose/60 p-3">
                <p className="mb-2 text-xs">
                  This category has {moveCount} transaction{moveCount === 1 ? "" : "s"}. Move them to:
                </p>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className={fieldClass}>
                  {others.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-500">{error}</p>}

            <div className="grid grid-cols-[1fr_auto] gap-2.5">
              <button
                type="button"
                disabled={busy || !editing.name.trim()}
                onClick={save}
                className="rounded-2xl bg-ink py-3 text-sm font-medium text-white active:scale-[0.99] disabled:opacity-50"
              >
                {editing.id ? "Save" : "Add"}
              </button>
              {editing.id && (
                <button
                  type="button"
                  disabled={busy || categories.length <= 1}
                  onClick={remove}
                  className="flex items-center gap-1.5 rounded-2xl border border-[#E5C1C1] bg-pastelRose px-4 py-3 text-sm font-medium disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {stage === "idle" ? "Delete" : stage === "confirm" ? "Confirm" : "Move & delete"}
                </button>
              )}
            </div>
            {editing.id && categories.length <= 1 && (
              <p className="text-xs text-muted">Keep at least one category.</p>
            )}
            <button type="button" onClick={() => setEditing(null)} className="block w-full text-center text-xs text-muted underline underline-offset-2">
              Back to list
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
