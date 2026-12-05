"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Mode = "magic-link" | "password";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("magic-link");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/api/auth/callback`,
      },
    });
    setLoading(false);
    if (error) {
      setMessage({ type: "error", text: error.message });
    } else {
      setMessage({
        type: "success",
        text: `Check ${email} for a login link.`,
      });
    }
  }

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    const supabase = createClient();

    if (isSignUp) {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/api/auth/callback`,
        },
      });
      setLoading(false);
      if (error) {
        setMessage({ type: "error", text: error.message });
      } else {
        setMessage({
          type: "success",
          text: "Account created. Check your email to confirm, then log in.",
        });
      }
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      setMessage({ type: "error", text: error.message });
    } else {
      window.location.href = "/dashboard";
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-base relative overflow-hidden px-4">
      {/* ambient glow background */}
      <div className="absolute inset-0 bg-noise-gradient pointer-events-none" />
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[600px] rounded-full bg-accent/10 blur-[120px] pointer-events-none" />

      <div className="relative w-full max-w-sm animate-slide-up">
        <div className="text-center mb-8">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 border border-accent/20 mb-4">
            <span className="text-2xl">⚡</span>
          </div>
          <h1 className="text-xl font-semibold text-text-primary">
            Automation
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Multi-AI agent control center
          </p>
        </div>

        <div className="card p-6">
          <div className="flex gap-1 p-1 bg-bg-overlay rounded-xl mb-6">
            <button
              onClick={() => {
                setMode("magic-link");
                setMessage(null);
              }}
              className={`flex-1 text-sm py-2 rounded-lg transition-all ${
                mode === "magic-link"
                  ? "bg-bg-raised text-text-primary shadow-card"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              Magic link
            </button>
            <button
              onClick={() => {
                setMode("password");
                setMessage(null);
              }}
              className={`flex-1 text-sm py-2 rounded-lg transition-all ${
                mode === "password"
                  ? "bg-bg-raised text-text-primary shadow-card"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              Password
            </button>
          </div>

          <form
            onSubmit={mode === "magic-link" ? handleMagicLink : handlePassword}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1.5">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-base"
              />
            </div>

            {mode === "password" && (
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="input-base"
                />
              </div>
            )}

            {message && (
              <div
                className={`text-xs rounded-lg px-3 py-2 ${
                  message.type === "success"
                    ? "bg-success/10 text-success border border-success/20"
                    : "bg-danger/10 text-danger border border-danger/20"
                }`}
              >
                {message.text}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full mt-2">
              {loading
                ? "Please wait..."
                : mode === "magic-link"
                ? "Send magic link"
                : isSignUp
                ? "Create account"
                : "Log in"}
            </button>

            {mode === "password" && (
              <button
                type="button"
                onClick={() => setIsSignUp(!isSignUp)}
                className="w-full text-center text-xs text-text-muted hover:text-text-secondary transition-colors"
              >
                {isSignUp
                  ? "Already have an account? Log in"
                  : "New here? Create an account"}
              </button>
            )}
          </form>
        </div>

        <p className="text-center text-xs text-text-muted mt-6">
          Email-only login. No passwords needed with magic link.
        </p>
      </div>
    </div>
  );
}
