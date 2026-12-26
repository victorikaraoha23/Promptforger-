"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CreditCard, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const DAILY_LIMIT = 20;

export function BillingPanel() {
  const [usage, setUsage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = createClient();
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count, error: queryError } = await supabase.from("generation_usage_reservations")
        .select("id", { count: "exact", head: true }).gte("created_at", since);
      if (!active) return;
      if (queryError) setError("Usage information could not be loaded."); else setUsage(count ?? 0);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, []);

  const percent = usage === null ? 0 : Math.min(100, Math.round(usage / DAILY_LIMIT * 100));
  return <section className="account-page">
    <header className="account-heading"><div><span className="detail-kicker">WORKSPACE / BILLING</span><h2>Plan & usage</h2><p>See your current access and recent AI planning usage.</p></div><CreditCard size={21}/></header>
    <div className="billing-plan-card"><div><span className="detail-kicker">CURRENT PLAN</span><h3>Free</h3><p>Core project planning and consultation.</p></div><span className="billing-status">Active</span></div>
    <article className="account-card billing-usage"><div className="billing-usage-head"><div><span className="detail-kicker">AI PLANNING</span><h3>Requests in the last 24 hours</h3></div><Sparkles size={18}/></div>
      {loading ? <p>Loading usage…</p> : error ? <p role="alert">{error}</p> : <><div className="billing-usage-count"><strong>{usage}</strong><span>of {DAILY_LIMIT} requests</span></div><div className="billing-meter"><span style={{ width: `${percent}%` }}/></div><p>Your usage allowance resets continuously as each generation becomes older than 24 hours.</p></>}
    </article>
    <article className="account-card billing-next"><span className="detail-kicker">UPGRADE</span><h3>Paid plans are not enabled yet</h3><p>Your current workspace remains free. Subscription checkout will be enabled after the merchant account and recurring plan are configured; this page will then show invoices, renewal dates and cancellation controls.</p><Link className="secondary-btn" href="/pricing">View planned plans</Link></article>
  </section>;
}
