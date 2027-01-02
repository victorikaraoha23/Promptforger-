"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Clock3, FileCheck2, LoaderCircle, MessageSquareText, ShieldCheck, Sparkles } from "lucide-react";

type Project = { id: string; name: string; description: string; context_version?: number };
type Proposal = {
  productSummary: string;
  targetUsers: Array<{ role: string; need: string }>;
  coreCapabilities: Array<{ name: string; outcome: string; priority: string }>;
  architecture: {
    style: string;
    components: Array<{ name: string; responsibility: string }>;
    stack: Array<{ layer: string; choice: string; reason: string }>;
    dataModel: Array<{ entity: string; purpose: string }>;
    integrations: Array<{ name: string; purpose: string }>;
  };
  securityAndPrivacy: string[];
  risks: Array<{ risk: string; response: string }>;
  assumptions: string[];
  openQuestions: Array<{ question: string; whyItMatters: string; blocking: boolean }>;
  deliveryApproach: Array<{ phase: string; outcome: string }>;
  costAndComplexity: string;
};
type Turn = {
  id: string; turn_number: number; context_version: number; user_message: string;
  assistant_message: string; proposal: Proposal; status: "needs_input" | "ready_for_review"; created_at: string;
};
type Blueprint = { id: string; version: number; context_version: number; consultation_turn_id: string; approved_at: string; created_at: string; package_generated?: boolean };
type ChangeProposal = { id: string; source_blueprint_version: number; request: string; status: string; created_at: string; commit?: { approved_blueprint_id: string; created_at: string } | null; impact_plan: { summary: string; recommendation: string; items: Array<{ area: string; change: string; impact: string; action: string; affectedTaskKeys: string[] }>; preservedTaskKeys: string[]; risks: string[]; assumptions: string[]; approvalNotes: string[] } };

function questionAnswerKey(question: { question: string; whyItMatters: string; blocking: boolean }) {
  return JSON.stringify([question.question.trim(), question.whyItMatters.trim(), question.blocking]);
}

export function ConsultationPanel({ project, onNotify, onWorkspaceChanged, onNavigate }: {
  project: Project | null; onNotify: (message: string) => void; onWorkspaceChanged?: () => void; onNavigate: (section: string) => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [message, setMessage] = useState("");
  const [requestMode, setRequestMode] = useState<"discuss" | "change">("discuss");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [retryKind, setRetryKind] = useState<"message" | "answers" | null>(null);
  const [questionAnswers, setQuestionAnswers] = useState<Record<string, string>>({});
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState(false);
  const [stale, setStale] = useState(false);
  const [freshStart, setFreshStart] = useState(false);
  const [archived, setArchived] = useState(false);
  const [hasImplementation, setHasImplementation] = useState(false);
  const [showProposal, setShowProposal] = useState(true);
  const [changeProposal, setChangeProposal] = useState<ChangeProposal | null>(null);
  const [approvingChange, setApprovingChange] = useState(false);
  const latestTurn = turns[turns.length - 1];
  const proposal = latestTurn?.proposal;
  const approvedBlueprintForLatestTurn = latestTurn
    ? blueprints.find((blueprint) => blueprint.consultation_turn_id === latestTurn.id)
    : undefined;
  const latestTurnApproved = Boolean(approvedBlueprintForLatestTurn);
  const hasApprovedImplementation = hasImplementation && blueprints.length > 0;

  const load = useCallback(async () => {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/consultation`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Consultation could not be loaded.");
    const nextTurns: Turn[] = payload.turns ?? [];
    setTurns(nextTurns);
    const currentQuestionKeys = new Set((nextTurns.at(-1)?.proposal.openQuestions ?? []).map(questionAnswerKey));
    setQuestionAnswers((current) => Object.fromEntries(Object.entries(current).filter(([key]) => currentQuestionKeys.has(key))));
    setBlueprints(payload.blueprints ?? []);
    setStale(Boolean(payload.stale));
    setFreshStart(false);
    setArchived(Boolean(payload.archived));
    setHasImplementation(Boolean(payload.hasImplementation));
    if (payload.hasImplementation && payload.blueprints?.length) {
      const impactResponse = await fetch(`/api/projects/${project.id}/change-impact`, { cache: "no-store" });
      const impactPayload = await impactResponse.json();
      if (impactResponse.ok) setChangeProposal(impactPayload.proposals?.[0] ?? null);
    } else setChangeProposal(null);
  }, [project]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { await load(); }
    catch (error) { onNotify(error instanceof Error ? error.message : "Consultation could not be loaded."); }
    finally { setLoading(false); }
  }, [load, onNotify]);

  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    fetch(`/api/projects/${project.id}/consultation`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Consultation could not be loaded.");
        return payload;
      })
      .then((payload) => {
        if (cancelled) return;
        const nextTurns: Turn[] = payload.turns ?? [];
        setTurns(nextTurns);
        const currentQuestionKeys = new Set((nextTurns.at(-1)?.proposal.openQuestions ?? []).map(questionAnswerKey));
        setQuestionAnswers((current) => Object.fromEntries(Object.entries(current).filter(([key]) => currentQuestionKeys.has(key))));
        setBlueprints(payload.blueprints ?? []);
        setStale(Boolean(payload.stale));
        setFreshStart(false);
        setArchived(Boolean(payload.archived));
        setHasImplementation(Boolean(payload.hasImplementation));
        if (payload.hasImplementation && payload.blueprints?.length) {
          fetch(`/api/projects/${project.id}/change-impact`, { cache: "no-store" })
            .then(async (response) => response.ok ? response.json() : null)
            .then((impactPayload) => { if (!cancelled && impactPayload) setChangeProposal(impactPayload.proposals?.[0] ?? null); });
        } else setChangeProposal(null);
      })
      .catch((error) => { if (!cancelled) onNotify(error instanceof Error ? error.message : "Consultation could not be loaded."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [project, onNotify]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: sending ? "smooth" : "auto", block: "end" });
  }, [turns, sending]);
  async function submitQuestionAnswers() {
    if (!project || !proposal || sending || archived || stale) return;
    const answers = proposal.openQuestions.map((item) => ({ question: item.question, answer: (questionAnswers[questionAnswerKey(item)] ?? "").trim(), blocking: item.blocking })).filter((item) => item.answer.length > 0);
    if (!answers.length) return;
    setRequestError(null);
    setRetryKind(null);
    setSending(true);
    try {
      const response = await fetch("/api/projects/" + project.id + "/consultation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Please incorporate these explicit answers into the working proposal and reassess which decisions remain open.", questionAnswers: answers }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "The consultation service returned an unreadable response. Your answers are still here; retry shortly.");
      if (!payload?.turn || typeof payload.turn.id !== "string") {
        await load().catch(() => undefined);
        throw new Error("The response could not be read. I refreshed the conversation in case your answers were saved; check the latest turn before trying again.");
      }
      setTurns((current) => [...current, payload.turn]); setQuestionAnswers({}); setShowProposal(true); setApprovalNotice(null); setRequestError(null); setRetryKind(null);
      onNotify("Your answers were applied to the consultation. Review the updated proposal and remaining questions."); onWorkspaceChanged?.();
    } catch (error) {
      const message = error instanceof TypeError ? "Connection interrupted. I refreshed the conversation in case your answers were saved. Check the latest turn before retrying." : error instanceof Error ? error.message : "The answers could not be applied.";
      if (error instanceof TypeError) await load().catch(() => undefined);
      setRequestError(message); setRetryKind("answers"); onNotify(message);
    }
    finally { setSending(false); }
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = message.trim();
    if (!project || value.length < 2 || sending || archived || (stale && !freshStart)) return;
    const isChangeRequest = hasApprovedImplementation && requestMode === "change";
    setRequestError(null); setRetryKind(null);
    setSending(true);
    setMessage("");
    try {
      const response = await fetch(
        isChangeRequest ? `/api/projects/${project.id}/change-impact` : `/api/projects/${project.id}/consultation`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(isChangeRequest ? { request: value } : { message: value }),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "The service returned an unreadable response. Your message is still here; retry shortly.");
      if (isChangeRequest ? !payload?.proposal || typeof payload.proposal.id !== "string" : !payload?.turn || typeof payload.turn.id !== "string") {
        await load().catch(() => undefined);
        throw new Error("The response could not be read. I refreshed the project in case your request was saved; check the latest activity before trying again.");
      }
      setRequestError(null); setRetryKind(null);
      if (isChangeRequest) {
        setChangeProposal(payload.proposal);
        onNotify("Impact assessment ready. Review the proposed changes before applying anything.");
      } else {
        setTurns((current) => stale && freshStart ? [payload.turn] : [...current, payload.turn]);
        setStale(false);
        setFreshStart(false);
        if (payload.sourceWarnings?.length) onNotify(`Some source material could not be read: ${payload.sourceWarnings.join("; ")}`);
        setShowProposal(true);
        onWorkspaceChanged?.();
      }
    } catch (error) {
      setMessage(value);
      if (error instanceof TypeError) await load().catch(() => undefined);
      const message = error instanceof TypeError ? "Connection interrupted. I refreshed the project in case your request was saved. Check the latest activity before retrying." : error instanceof Error ? error.message : "Your request could not be processed.";
      setRequestError(message); setRetryKind("message");
      onNotify(message);
    } finally {
      setSending(false);
    }
  }

  async function approveChangeProposal() {
    if (!project || !changeProposal || changeProposal.status !== "proposed" || approvingChange || archived) return;
    setApprovingChange(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/change-impact/${changeProposal.id}/approve`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Change approval failed.");
      const confirmation = "Blueprint v" + payload.commit.blueprint_version + " approved and applied. " + payload.commit.task_changes + " task change(s) and " + payload.commit.requirement_changes + " requirement change(s) committed." + (payload.qualityReport?.issueCount ? " Review " + payload.qualityReport.issueCount + " roadmap quality warning(s)." : "");
      setApprovalNotice(confirmation);
      onNotify(confirmation);
      await refresh();
      onWorkspaceChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Change approval failed.");
    } finally { setApprovingChange(false); }
  }

  async function approveProposal() {
    if (!project || !latestTurn || latestTurn.status !== "ready_for_review" || approving || stale) return;
    setApproving(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/blueprints/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turnId: latestTurn.id }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Blueprint approval failed.");
      const confirmation = "Blueprint v" + payload.blueprint.version + " approved and saved. Your previous version remains in history.";
      setApprovalNotice(confirmation);
      onNotify(confirmation);
      await refresh();
      onWorkspaceChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Blueprint approval failed.");
    } finally {
      setApproving(false);
    }
  }

  if (!project) return <section className="consultation-empty"><MessageSquareText size={26} /><h2>Choose a project to begin.</h2><p>The consultation is attached to a project so the brief, decisions and approved blueprint stay together.</p></section>;

  return (
    <div className="consultation-layout">
      <section className="consultation-main">
        <div className="consultation-intro">
          <div className="consultation-kicker"><Sparkles size={13} /> ENGINEERING CONSULTATION</div>
          <h2>{hasApprovedImplementation ? "Keep the direction clear as the product evolves." : "Bring the idea. We’ll work out the build."}</h2>
          <p>{hasApprovedImplementation ? "Ask questions about the approved plan, or switch to a formal change request when you want to alter scope. Your existing implementation stays untouched until you approve an assessed change." : "Describe the outcome you want, add context, or challenge a recommendation. You do not need to choose the technology or design the architecture."}</p>
          <div className="consultation-boundary"><ShieldCheck size={14} /> Nothing changes your approved blueprint or implementation until you explicitly approve it.</div>
          <div className="consultation-project-brief"><span>PROJECT BRIEF</span><p>{project.description || "No project brief was added. Describe the product outcome to begin."}</p></div>
        </div>

        {hasApprovedImplementation && changeProposal ? (
          <section className="consultation-change-impact">
            <div className="consultation-proposal-head">
              <div><span className="consultation-kicker">CHANGE REVIEW</span><h3>Impact assessment</h3></div>
              <span className="status">{changeProposal.status === "approved" ? "Applied" : "Awaiting approval"}</span>
            </div>
            <div className="consultation-impact-plan">
              <div className="consultation-message-meta"><strong>{changeProposal.request}</strong><small>Blueprint v{changeProposal.source_blueprint_version}</small></div>
              <p>{changeProposal.impact_plan.summary}</p>
              <p><strong>Recommendation:</strong> {changeProposal.impact_plan.recommendation}</p>
              {changeProposal.impact_plan.items.map((item, index) => (
                <div className="proposal-list-item" key={`${item.area}-${index}`}>
                  <div className="proposal-item-title"><strong>{item.area}: {item.change}</strong><small>{item.action}</small></div>
                  <p>{item.impact}</p>
                  {item.affectedTaskKeys.length ? <small>Related tasks: {item.affectedTaskKeys.join(", ")}</small> : null}
                </div>
              ))}
              {changeProposal.impact_plan.preservedTaskKeys.length ? <p><strong>Preserved work:</strong> {changeProposal.impact_plan.preservedTaskKeys.join(", ")}</p> : null}
              {changeProposal.impact_plan.risks.length ? <><strong>Risks to review</strong><ul>{changeProposal.impact_plan.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></> : null}
              {changeProposal.status === "approved" ? (
                <p className="consultation-approve-note">Applied as a new blueprint version. Previous task and requirement values remain in revision history; completed and in-progress tasks were protected.</p>
              ) : (
                <div className="consultation-change-approval">
                  <p className="consultation-approve-note">Nothing has changed yet. Approval creates a new blueprint version and updates only the assessed requirements and safe-to-change tasks.</p>
                  <button type="button" onClick={approveChangeProposal} disabled={approvingChange || archived || changeProposal.source_blueprint_version !== blueprints[0]?.version}>
                    {approvingChange ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
                    <span>{approvingChange ? "Applying approved change…" : "Approve & apply change"}</span>
                  </button>
                </div>
              )}
            </div>
          </section>
        ) : null}

        {approvalNotice ? <div className="consultation-success" role="status"><Check size={16} /><div><strong>Approval confirmed</strong><span>{approvalNotice}</span></div></div> : null}
        <div className="consultation-thread" aria-live="polite">
          {loading ? <div className="consultation-loading"><LoaderCircle size={16} className="spin" /> Loading your consultation…</div> : null}
          {!loading && turns.length === 0 ? (
            <div className="consultation-first-message">
              <span className="consultation-avatar"><Sparkles size={16} /></span>
              <div><strong>Start with the outcome</strong><p>I’ll turn your brief into a practical product direction, identify important gaps, and make the technical decisions that do not need your input.</p>
                <div className="consultation-starters">
                  <button type="button" onClick={() => setMessage("Assess this project brief and recommend the strongest practical first version.")}>Assess my idea</button>
                  <button type="button" onClick={() => setMessage("Identify the biggest product, user and technical risks before we commit to a direction.")}>Find the risks</button>
                  <button type="button" onClick={() => setMessage("Recommend the simplest architecture and technology stack that can deliver this product.")}>Recommend an architecture</button>
                </div>
              </div>
            </div>
          ) : null}
          {turns.map((turn) => (
            <div className="consultation-turn" key={turn.id}>
              <div className="consultation-user-message"><span>You</span><p>{turn.user_message}</p></div>
              <div className="consultation-assistant-message">
                <span className="consultation-avatar"><Sparkles size={14} /></span>
                <div><div className="consultation-message-meta"><strong>PromptForge</strong><small>Turn {turn.turn_number}</small></div><p>{turn.assistant_message}</p></div>
              </div>
            </div>
          ))}
          {sending ? <div className="consultation-loading"><LoaderCircle size={15} className="spin" /> Thinking through the implications…</div> : null}
          <div ref={threadEndRef} aria-hidden="true" />
        </div>

        {stale && !freshStart ? <div className="consultation-warning"><strong>Project context changed.</strong><span>The brief or source material changed. Start a fresh consultation; the previous approved blueprint will remain in version history.</span><button type="button" onClick={() => { setFreshStart(true); setMessage("I’ve updated the project context. Reassess the existing approved direction against the current brief and recommend any changes."); }}>Start fresh consultation</button></div> : null}
        {archived ? <div className="consultation-warning"><strong>Project archived.</strong><span>Restore this project before continuing the consultation.</span></div> : null}
        {requestError ? <div className="consultation-error" role="alert"><div><strong>That did not go through.</strong><span>{requestError}</span></div>{retryKind ? <button type="button" disabled={sending} onClick={() => retryKind === "answers" ? void submitQuestionAnswers() : composerRef.current?.requestSubmit()}>Try again</button> : null}</div> : null}
        <form ref={composerRef} className="consultation-composer" onSubmit={sendMessage}>
          {hasApprovedImplementation ? <div className="consultation-mode-switch" role="group" aria-label="Choose how to continue">
            <button type="button" className={requestMode === "discuss" ? "is-active" : ""} disabled={sending} onClick={() => { setRequestMode("discuss"); setRequestError(null); setRetryKind(null); }}>Discuss</button>
            <button type="button" className={requestMode === "change" ? "is-active" : ""} disabled={sending} onClick={() => { setRequestMode("change"); setRequestError(null); setRetryKind(null); }}>Request a change</button>
          </div> : null}
          <label htmlFor="consultation-message">{hasApprovedImplementation ? requestMode === "change" ? "What should change?" : "Ask about the approved direction" : "Continue the conversation"}</label>
          <textarea id="consultation-message" value={message} onChange={(event) => { setMessage(event.target.value); setRequestError(null); }} maxLength={6000} rows={3} placeholder={hasApprovedImplementation ? requestMode === "change" ? "Describe the outcome you want changed. PromptForge will assess the effect on existing requirements and work…" : "Ask a question, explore a trade-off, or clarify how the approved system should work…" : "Describe the outcome, add context, or challenge a recommendation…"} disabled={sending || archived || (stale && !freshStart)} />
          <div className="consultation-composer-footer"><small>{message.length.toLocaleString()} / 6,000</small><button type="submit" disabled={message.trim().length < 2 || sending || archived || (stale && !freshStart)}>{sending ? <LoaderCircle size={15} className="spin" /> : <ArrowUp size={16} />} <span>{sending ? "Working…" : hasApprovedImplementation && requestMode === "change" ? "Assess change" : "Send"}</span></button></div>
        </form>
      </section>

      <aside className="consultation-proposal">
        <div className="consultation-proposal-head">
          <div><span className="consultation-kicker">{hasApprovedImplementation ? latestTurnApproved ? "APPROVED DIRECTION" : "DISCUSSION COPY" : "THE WORKING PROPOSAL"}</span><h3>Engineering direction</h3></div>
          <button type="button" onClick={() => setShowProposal((value) => !value)}>{showProposal ? "Collapse" : "Expand"}</button>
        </div>
        {!proposal ? <div className="consultation-proposal-empty"><FileCheck2 size={22} /><strong>Your proposal will appear here.</strong><p>Start the conversation and PromptForge will assemble the product scope, architecture, risks and delivery approach.</p></div> : (
          <>
            <div className="consultation-proposal-status"><span className={latestTurn.status === "ready_for_review" ? "proposal-status-ready" : "proposal-status-input"}>{hasApprovedImplementation ? latestTurnApproved ? "Approved blueprint" : "Discussion only" : latestTurn.status === "ready_for_review" ? "Ready for your review" : "Clarification needed"}</span><small>Based on turn {latestTurn.turn_number}</small></div>
            {showProposal ? <div className="consultation-proposal-content">
              <div className="proposal-report-group">
                <div className="proposal-report-label">01 / Product brief</div>
                <section><h4>Product outcome</h4><p>{proposal.productSummary}</p></section>
                <section><h4>Who it serves</h4>{proposal.targetUsers.map((item) => <div className="proposal-list-item" key={item.role}><strong>{item.role}</strong><p>{item.need}</p></div>)}</section>
              </div>
              <div className="proposal-report-group">
                <div className="proposal-report-label">02 / Product scope</div>
                <section><h4>Core capabilities</h4>{proposal.coreCapabilities.map((item) => <div className="proposal-list-item" key={item.name}><div className="proposal-item-title"><strong>{item.name}</strong><small>{item.priority}</small></div><p>{item.outcome}</p></div>)}</section>
              </div>
              <div className="proposal-report-group">
                <div className="proposal-report-label">03 / Technical design</div>
                <section><h4>Architecture</h4><p>{proposal.architecture.style}</p>{proposal.architecture.components.map((item) => <div className="proposal-list-item" key={item.name}><strong>{item.name}</strong><p>{item.responsibility}</p></div>)}</section>
                <section><h4>Recommended technology</h4>{proposal.architecture.stack.map((item) => <div className="proposal-list-item" key={item.layer}><strong>{item.layer}: {item.choice}</strong><p>{item.reason}</p></div>)}</section>
                {proposal.architecture.dataModel.length ? <section><h4>Data model</h4>{proposal.architecture.dataModel.map((item) => <div className="proposal-list-item" key={item.entity}><strong>{item.entity}</strong><p>{item.purpose}</p></div>)}</section> : null}
                {proposal.architecture.integrations.length ? <section><h4>External services</h4>{proposal.architecture.integrations.map((item) => <div className="proposal-list-item" key={item.name}><strong>{item.name}</strong><p>{item.purpose}</p></div>)}</section> : null}
              </div>
              <div className="proposal-report-group">
                <div className="proposal-report-label">04 / Delivery & operations</div>
                {proposal.securityAndPrivacy.length ? <section><h4>Security & privacy</h4><ul>{proposal.securityAndPrivacy.map((item) => <li key={item}>{item}</li>)}</ul></section> : null}
                {proposal.risks.length ? <section><h4>Risks & mitigations</h4>{proposal.risks.map((item) => <div className="proposal-list-item" key={item.risk}><strong>{item.risk}</strong><p>{item.response}</p></div>)}</section> : null}
                {proposal.assumptions.length ? <section><h4>Working assumptions</h4><ul>{proposal.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></section> : null}
                <section><h4>Delivery approach</h4>{proposal.deliveryApproach.map((item) => <div className="proposal-list-item" key={item.phase}><strong>{item.phase}</strong><p>{item.outcome}</p></div>)}</section>
                <section><h4>Cost & complexity</h4><p>{proposal.costAndComplexity}</p></section>
              </div>
              {proposal.openQuestions.length ? <section className="consultation-decisions">
                <div className="consultation-decisions-heading"><div><span>SEPARATE FROM PRODUCT SCOPE</span><h4>Decisions to confirm</h4></div><small>{proposal.openQuestions.length} open</small></div>
                <p className="consultation-decisions-description">These are unresolved choices, not product requirements. Blocking decisions must be answered before approval; the rest can be settled during implementation.</p>
                {proposal.openQuestions.map((item, index) => <div className="consultation-decision-item" key={latestTurn.id + "-" + index}><div><strong>{item.question}</strong><span className={item.blocking ? "decision-blocking" : "decision-later"}>{item.blocking ? "Blocks approval" : "Can decide later"}</span></div><p>{item.whyItMatters}</p><label className="consultation-answer-label" htmlFor={"consultation-answer-" + index}>Your answer</label><textarea id={"consultation-answer-" + index} value={questionAnswers[questionAnswerKey(item)] ?? ""} onChange={(event) => {
                  setQuestionAnswers((current) => ({ ...current, [questionAnswerKey(item)]: event.target.value }));
                  setRequestError(null);
                  setRetryKind(null);
                }} rows={2} maxLength={2000} placeholder="Answer this question directly…" disabled={sending || archived || stale} /></div>)}<button type="button" className="consultation-submit-answers" onClick={submitQuestionAnswers} disabled={sending || !Object.values(questionAnswers).some((answer) => answer.trim().length > 0) || archived || stale}>{sending ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />} Apply answers to consultation</button>
              </section> : null}
            </div> : null}
            {!hasApprovedImplementation ? <button type="button" className="consultation-approve" onClick={approveProposal} disabled={latestTurn.status !== "ready_for_review" || latestTurnApproved || approving || stale || archived || loading}>
              {approving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} {approving ? "Saving direction…" : latestTurnApproved ? "Direction approved" : "Approve & continue"}
            </button> : null}
            <p className="consultation-approve-note">{hasApprovedImplementation ? "This is a discussion copy. To change the approved direction, switch to Request a change so PromptForge can assess its effect on existing requirements and implementation tasks." : latestTurnApproved ? "This proposal is saved as an immutable blueprint version. Open Planning when you are ready to generate its implementation package." : "Approval saves an immutable, versioned blueprint. You can continue refining the project later and approve a new version."}</p>
            {latestTurnApproved ? <button type="button" className="consultation-next-step" onClick={() => onNavigate("Planning")}>Continue to implementation planning <ArrowUp size={13} /></button> : null}
          </>
        )}
        {blueprints.length ? <div className="consultation-history"><h4><Clock3 size={13} /> Approved blueprint history</h4>{blueprints.map((item) => <div key={item.id} className="consultation-blueprint-entry"><strong>Blueprint v{item.version}</strong><small>{new Date(item.approved_at).toLocaleDateString()}</small>{item.package_generated || hasImplementation ? <span className="consultation-package-status">Implementation plan available</span> : <button type="button" onClick={() => onNavigate("Planning")} disabled={stale || archived || item.id !== blueprints[0]?.id}>Open implementation plan <ArrowUp size={12} /></button>}</div>)}</div> : null}
      </aside>
    </div>
  );
}
