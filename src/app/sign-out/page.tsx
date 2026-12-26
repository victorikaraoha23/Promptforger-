"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function SignOutPage() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signOut = useCallback(async () => {
    if (busy) return;
    setBusy(true); setError("");
    const { error: signOutError } = await createClient().auth.signOut();
    if (signOutError) { setError("We couldn't end your session. Please try again."); setBusy(false); return; }
    router.replace("/login?notice=signed_out"); router.refresh();
  }, [busy, router]);
  useEffect(() => { if (!started.current) { started.current = true; void signOut(); } }, [signOut]);
  return <main className="auth-page"><section className="auth-panel signout-panel"><div className="auth-kicker">PROMPTFORGE / ACCOUNT</div><LogOut size={24}/><h1>{busy ? "Signing you out…" : error ? "Sign out paused." : "You’re signed out."}</h1><p>{error || "Your session is being securely closed."}</p>{error ? <button className="auth-submit" onClick={() => void signOut()}>Try again</button> : null}</section></main>;
}
