"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock, LogIn, ShieldCheck, User } from "lucide-react";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Please enter your username and password.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Sign in failed. Please check your credentials.");
        setSubmitting(false);
        return;
      }

      const safeTarget =
        nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
      router.replace(safeTarget);
      router.refresh();
    } catch {
      setError("Failed to connect to server.");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-[396px] bg-[#111114] border border-zinc-800 rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden">
        <div className="p-7 flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-zinc-400 text-[11px] font-broadcast font-bold uppercase tracking-[0.2em]">
              <ShieldCheck className="w-4 h-4 shrink-0 text-zinc-300" />
              <span>Private Broadcast Access</span>
            </div>
            <h1 className="font-broadcast font-bold text-2xl uppercase tracking-[0.06em] text-white leading-tight">
              VALORANT <span className="text-zinc-400">OBS SUITE</span>
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Sign in as tournament operator to control Map Veto, Agent Pick, In-Game HUD, and After Match overlays.
            </p>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-username"
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400"
              >
                Username
              </label>
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0c0c0f] border border-zinc-800 focus-within:border-zinc-400 transition-colors">
                <User className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="w-full bg-transparent text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-password"
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400"
              >
                Password
              </label>
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0c0c0f] border border-zinc-800 focus-within:border-zinc-400 transition-colors">
                <Lock className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full bg-transparent text-sm text-white placeholder:text-zinc-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="p-0.5 text-zinc-500 hover:text-white transition-colors"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-60 text-zinc-950 font-broadcast font-bold uppercase tracking-[0.14em] text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              {submitting ? "Verifying..." : "Sign In to Control Panel"}
            </button>
          </form>

          <div className="pt-3 border-t border-zinc-800 text-[11px] text-zinc-500 flex items-center justify-between">
            <span>Restricted Access — Private VPS</span>
            <span className="font-mono text-zinc-600">HTTP-ONLY AUTH</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-zinc-400 text-sm">
          Loading sign-in page...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
