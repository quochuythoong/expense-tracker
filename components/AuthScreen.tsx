"use client";

import React, { useState } from "react";
import { Lock } from "lucide-react";

interface Props {
  /** true when a shortcut link is waiting to be saved after login */
  hasPending: boolean;
  onAuthed: (username: string) => void;
}

const field =
  "w-full rounded-2xl border border-[#E2E0D8] bg-cream px-4 py-3 text-ink focus:border-ink focus:outline-none";

export default function AuthScreen({ hasPending, onAuthed }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [familyCode, setFamilyCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, username, password, familyCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.user) onAuthed(data.user.username);
      else setError(data.error || "Something went wrong");
    } catch {
      setError("Connection error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-cream p-6">
      <div className="w-full max-w-xs rounded-3xl border border-line bg-surface p-8 shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-pastelSage">
          <Lock className="h-5 w-5 text-ink" />
        </div>
        <h1 className="mb-1 text-center text-lg font-semibold">Expense Tracker</h1>
        <p className="mb-5 text-center text-xs text-muted">
          {hasPending
            ? "Log in to save this transaction"
            : mode === "login"
            ? "Log in to your account"
            : "Create your account"}
        </p>

        <form onSubmit={submit} className="space-y-3">
          <input
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="username"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={field}
            autoFocus
          />
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
          {mode === "register" && (
            <input
              type="password"
              placeholder="Family code"
              value={familyCode}
              onChange={(e) => setFamilyCode(e.target.value)}
              className={field}
            />
          )}
          {error && <p className="text-center text-xs font-medium text-red-500">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-2xl bg-ink py-3 text-sm font-medium text-onInk transition active:scale-[0.99] disabled:opacity-60"
          >
            {mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
          }}
          className="mt-4 block w-full text-center text-xs text-muted underline underline-offset-2"
        >
          {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
        </button>
      </div>
    </div>
  );
}
