"use client";

import { useState, type FormEvent } from "react";

import type { ApiErrorBody } from "@/lib/types";

// Mirrors the Flutter LoginView: username/password, trimmed username,
// the same validation text, server message shown on failure.
export function LoginForm({ next }: { next: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim()) return setError("Please enter your username");
    if (!password) return setError("Please enter your password");
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (res.ok) {
        window.location.assign(next);
        return;
      }
      let body: ApiErrorBody | null = null;
      try {
        body = (await res.json()) as ApiErrorBody;
      } catch {
        // fall through
      }
      setError(body?.error?.message ?? `Login failed (HTTP ${res.status})`);
    } catch {
      setError("Login failed: the app server could not be reached");
    }
    setSubmitting(false);
  }

  return (
    <div className="sw-login">
      <form className="sw-login-card" onSubmit={onSubmit} noValidate>
        {/* Plain img: a static brand asset, no optimization needed. */}
        <img src="/tmz_red.png" alt="TMZ" width={96} height={42} className="sw-login-logo" />
        <h1 className="sw-login-title">StreamWatch</h1>
        <p className="sw-login-sub">Video Intelligence Newsroom</p>
        <div className="form-group">
          <label className="form-label" htmlFor="username">
            Username
          </label>
          <input id="username" className="form-input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} disabled={submitting} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="password">
            Password
          </label>
          <div className="sw-password">
            <input
              id="password"
              className="form-input"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
            <button type="button" className="sw-linkbtn" onClick={() => setShowPassword((v) => !v)} aria-pressed={showPassword}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        {error && (
          <p className="sw-login-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn--primary sw-login-submit" disabled={submitting}>
          {submitting ? "Signing in..." : "SIGN IN"}
        </button>
      </form>
    </div>
  );
}
