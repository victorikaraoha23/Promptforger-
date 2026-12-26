"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Eye, EyeOff, MailCheck } from "lucide-react";
import { getAuthErrorMessage } from "@/lib/auth/errors";
import { getAuthRedirectUrl } from "@/lib/auth/redirect-url";
import { createClient } from "@/lib/supabase/client";

type AuthMode = "signin" | "signup" | "forgot";

const CALLBACK_ERRORS: Record<string, string> = {
  confirmation_expired: "That confirmation link has expired or was already used. Request a new one below.",
  confirmation_failed: "We couldn't confirm this email. Request a fresh link and open the newest email.",
  missing_confirmation_token: "The confirmation link is incomplete. Request a new email to continue.",
  auth_unavailable: "Authentication is temporarily unavailable on this deployment. Please try again later.",
};

export default function LoginForm({ initialError }: { initialError: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(Boolean(initialError));
  const [message, setMessage] = useState("");
  const [error, setError] = useState(() => initialError
    ? CALLBACK_ERRORS[initialError] || "Authentication could not be completed. Please try again."
    : "");

  function clearFeedback() {
    setError("");
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    clearFeedback();
    setNeedsConfirmation(false);

    try {
      const supabase = createClient();
      const normalizedEmail = email.trim().toLowerCase();
      if (mode === "forgot") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: getAuthRedirectUrl("/auth/callback?next=/reset-password", window.location.origin),
        });
        if (resetError) { setError(getAuthErrorMessage(resetError.code, resetError.message)); return; }
        setMessage("If an account exists for this address, a password reset link is on its way.");
        return;
      }

      const result = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
        : await supabase.auth.signUp({
            email: normalizedEmail,
            password,
            options: {
              emailRedirectTo: getAuthRedirectUrl("/auth/callback?next=/app", window.location.origin),
            },
          });

      if (result.error) {
        setError(result.error.message.toLowerCase().includes("failed to fetch")
          ? getAuthErrorMessage("network_error")
          : getAuthErrorMessage(result.error.code, result.error.message));
        if (result.error.code === "email_not_confirmed") setNeedsConfirmation(true);
        return;
      }

      if (mode === "signup" && !result.data.session) {
        setNeedsConfirmation(true);
        setMessage("Your account is ready. Check your inbox for the confirmation link, then return here to sign in.");
        return;
      }

      router.replace("/app");
      router.refresh();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      setError(detail.includes("project's URL and API key are required")
        ? getAuthErrorMessage("auth_configuration_error")
        : detail.toLowerCase().includes("failed to fetch")
          ? getAuthErrorMessage("network_error")
          : detail || "We couldn't complete that request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Enter your email address first, then request a new confirmation link.");
      return;
    }

    setResending(true);
    clearFeedback();
    try {
      const supabase = createClient();
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: normalizedEmail,
        options: {
          emailRedirectTo: getAuthRedirectUrl("/auth/callback?next=/app", window.location.origin),
        },
      });
      if (resendError) {
        setError(resendError.message.toLowerCase().includes("failed to fetch")
          ? getAuthErrorMessage("network_error")
          : getAuthErrorMessage(resendError.code, resendError.message));
      } else {
        setMessage("If an unconfirmed account exists for this address, a fresh confirmation email is on its way. Use the newest link; older links may no longer work.");
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      setError(detail.includes("project's URL and API key are required")
        ? getAuthErrorMessage("auth_configuration_error")
        : detail.toLowerCase().includes("failed to fetch")
          ? getAuthErrorMessage("network_error")
          : detail || "We couldn't send the confirmation email. Please try again.");
    } finally {
      setResending(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-grain" aria-hidden="true" />
      <Link href="/" className="auth-brand"><span className="pf-mark"><span /><span /><span /><span /></span> promptforge</Link>
      <section className="auth-panel">
        <div className="auth-kicker">YOUR WORKSPACE / ACCESS</div>
        <h1>{mode === "signin" ? "Pick up where you left off." : mode === "signup" ? "Start with a clear plan." : "Reset your password."}</h1>
        <p>{mode === "signin" ? "Sign in to your PromptForge workspace." : mode === "signup" ? "Create your account and give your next build a proper starting point." : "We’ll send a secure password reset link if the account exists."}</p>
        <form onSubmit={submit}>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          {mode !== "forgot" ? <><label htmlFor="password">Password</label>
          <div className="auth-password">
            <input id="password" type={showPassword ? "text" : "password"} autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div></> : null}
          {error ? <p className="auth-error" role="alert">{error}</p> : null}
          {message ? <p className="auth-message" role="status">{message}</p> : null}
          <button className="auth-submit" disabled={busy || resending} type="submit">{busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"} <ArrowUpRight size={16} /></button>
        </form>
        {needsConfirmation ? (
          <button
            className="auth-submit"
            style={{ background: "transparent", color: "#5e4a5e", border: "1px solid #d9d0d8", marginTop: 12 }}
            type="button"
            disabled={resending || busy}
            onClick={resendConfirmation}
          >
            <MailCheck size={15} /> {resending ? "Sending confirmation…" : "Resend confirmation email"}
          </button>
        ) : null}
        {mode === "signin" ? <button type="button" className="auth-forgot" onClick={() => { setMode("forgot"); clearFeedback(); }}>Forgot password?</button> : null}
        <div className="auth-switch">{mode === "signin" ? "New to PromptForge?" : mode === "signup" ? "Already have an account?" : "Remembered your password?"} <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setNeedsConfirmation(false); clearFeedback(); }}>{mode === "signin" ? "Create an account" : "Sign in"}</button></div>
        <div className="auth-legal"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/pricing">Plans</Link></div>
      </section>
      <div className="auth-foot">PLAN WITH INTENT. BUILD WITH CLARITY.</div>
    </main>
  );
}
