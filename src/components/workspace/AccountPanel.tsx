"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Save, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function AccountPanel({ email }: { email: string }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void createClient().auth.getUser().then(({ data }) => {
      if (active) setDisplayName(String(data.user?.user_metadata?.full_name ?? data.user?.user_metadata?.name ?? ""));
    });
    return () => { active = false; };
  }, []);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingProfile(true); setMessage(""); setError("");
    const { error: updateError } = await createClient().auth.updateUser({ data: { full_name: displayName.trim() } });
    if (updateError) setError(updateError.message); else setMessage("Your account profile was updated.");
    setSavingProfile(false);
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingPassword(true); setMessage(""); setError("");
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) setError(updateError.message); else { setPassword(""); setMessage("Your password was changed."); }
    setSavingPassword(false);
  }

  return <section className="account-page">
    <header className="account-heading"><div><span className="detail-kicker">ACCOUNT / PROFILE</span><h2>Account settings</h2><p>Manage your sign-in details and personal profile.</p></div><button type="button" className="secondary-btn" onClick={() => router.push("/sign-out")}><LogOut size={14}/> Sign out</button></header>
    {message ? <p className="account-feedback success" role="status">{message}</p> : null}
    {error ? <p className="account-feedback error" role="alert">{error}</p> : null}
    <div className="account-grid">
      <form className="account-card" onSubmit={saveProfile}>
        <span className="detail-kicker">01 / PERSONAL DETAILS</span><h3>Profile</h3><p>This information is stored with your authenticated account.</p>
        <label>Email address<input value={email} readOnly disabled /></label>
        <label>Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Your name" maxLength={80}/></label>
        <button className="primary-btn" type="submit" disabled={savingProfile || !displayName.trim()}><Save size={13}/>{savingProfile ? "Saving…" : "Save profile"}</button>
      </form>
      <form className="account-card" onSubmit={changePassword}>
        <span className="detail-kicker">02 / SECURITY</span><h3>Change password</h3><p>Use a unique password that you do not reuse on other services.</p>
        <label>New password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete="new-password" required placeholder="At least 8 characters" /></label>
        <button className="secondary-btn" type="submit" disabled={savingPassword || password.length < 8}>{savingPassword ? "Updating…" : "Update password"}</button>
        <div className="account-security-note"><ShieldCheck size={15}/> Your projects and source files remain private to your account.</div>
      </form>
    </div>
  </section>;
}
