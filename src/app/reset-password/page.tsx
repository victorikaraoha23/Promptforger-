"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (password !== confirm) { setError("The passwords do not match."); return; }
    setBusy(true);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) { setError("This reset link may have expired. Request a new one and use the latest email."); setBusy(false); return; }
    setDone(true); setBusy(false);
    window.setTimeout(() => { router.replace("/app"); router.refresh(); }, 900);
  }
  return <main className="auth-page"><Link href="/" className="auth-brand"><span className="pf-mark"><span/><span/><span/><span/></span> promptforge</Link><section className="auth-panel"><div className="auth-kicker">ACCOUNT / SECURITY</div><h1>{done ? "Password updated." : "Choose a new password."}</h1><p>{done ? "Your password has been changed. Taking you back to your workspace." : "Set a new password for your PromptForge account."}</p>{!done ? <form onSubmit={submit}><label htmlFor="new-password">New password</label><input id="new-password" type="password" minLength={8} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters"/><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" type="password" minLength={8} autoComplete="new-password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Enter it again"/>{error ? <p className="auth-error" role="alert">{error}</p> : null}<button className="auth-submit" type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"} <ArrowUpRight size={16}/></button></form> : null}</section></main>;
}
