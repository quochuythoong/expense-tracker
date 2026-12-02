"use client";

import React, { useState } from "react";
import { ChevronRight, Plus, Trash2, X } from "lucide-react";
import { BankItem } from "@/lib/types";

interface Props {
  banks: BankItem[];
  api: (path: string, init?: RequestInit) => Promise<Response>;
  /** called after any change so the app reloads banks and transactions */
  onChanged: () => void;
  onClose: () => void;
}

interface Editing {
  id?: string; // undefined = new bank
  name: string;
}

type DeleteStage = "idle" | "confirm" | "move";

const fieldClass =
  "w-full rounded-xl border border-[#E6E4DD] bg-cream px-3 py-2.5 text-ink focus:border-ink focus:outline-none";

export default function BankManager({ banks, api, onChanged, onClose }: Props) {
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
        ? await api(`/api/banks?id=${editing.id}`, {
            method: "PATCH",
            body: JSON.stringify({ name: editing.name }),
          })
        : await api("/api/banks", {
            method: "POST",
            body: JSON.stringify({ name: editing.name }),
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
      const res = await api(`/api/banks?${qs}`, { method: "DELETE" });
      if (res.ok) {
        setEditing(null);
        onChanged();
        return;
      }
      const { message, data } = await readError(res);
      if (res.status === 409 && data.needsMove) {
        setMoveCount(Number(data.count) || 0);
        const firstOther = banks.find((b) => b.id !== editing.id);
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

  const others = editing?.id ? banks.filter((b) => b.id !== editing.id) : [];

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
        aria-label="Banks"
        className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{editing ? (editing.id ? "Edit bank" : "New bank") : "Banks"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-cream p-2 text-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!editing ? (
          <>
            <p className="mb-3 text-xs text-muted">
              The accounts you pay from. Tap one to rename or delete it.
            </p>
            <div className="space-y-2">
              {banks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => open({ id: b.id, name: b.name })}
                  className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 text-left active:scale-[0.99]"
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{b.name}</span>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => open({ name: "" })}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-2xl bg-ink py-3 text-sm font-medium text-white active:scale-[0.99]"
            >
              <Plus className="h-4 w-4" /> Add bank
            </button>
          </>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs text-muted">Name</label>
              <input
                type="text"
                value={editing.name}
                maxLength={40}
                placeholder="e.g. Vietcombank, Cash, Visa"
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className={fieldClass}
                autoFocus={!editing.id}
              />
            </div>

            {stage === "move" && (
              <div className="rounded-2xl border border-[#E5C1C1] bg-pastelRose/60 p-3">
                <p className="mb-2 text-xs">
                  This bank has {moveCount} transaction{moveCount === 1 ? "" : "s"}. Move them to:
                </p>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className={fieldClass}>
                  {others.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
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
                  disabled={busy || banks.length <= 1}
                  onClick={remove}
                  className="flex items-center gap-1.5 rounded-2xl border border-[#E5C1C1] bg-pastelRose px-4 py-3 text-sm font-medium disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {stage === "idle" ? "Delete" : stage === "confirm" ? "Confirm" : "Move & delete"}
                </button>
              )}
            </div>
            {editing.id && banks.length <= 1 && (
              <p className="text-xs text-muted">Keep at least one bank.</p>
            )}
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="block w-full text-center text-xs text-muted underline underline-offset-2"
            >
              Back to list
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
