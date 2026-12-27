"use client";

import { useCallback, useEffect, useState } from "react";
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

export function ConsultationPanel({ project, onNotify, onWorkspaceChanged, onNavigate }: {
  project: Project | null; onNotify: (message: string) => void; onWorkspaceChanged?: () => void; onNavigate: (section: string) => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState(false);
  const [buildingPackage, setBuildingPackage] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [freshStart, setFreshStart] = useState(false);
  const [archived, setArchived] = useState(false);
  const [hasImplementation, setHasImplementation] = useState(false);
  const [showProposal, setShowProposal] = useState(true);
  const [changeRequest, setChangeRequest] = useState("");
  const [changeProposal, setChangeProposal] = useState<ChangeProposal | null>(null);
  const [assessingChange, setAssessingChange] = useState(false);
  const [approvingChange, setApprovingChange] = useState(false);
  const latestTurn = turns[turns.length - 1];
  const proposal = latestTurn?.proposal;
  const approvedBlueprintForLatestTurn = latestTurn
    ? blueprints.find((blueprint) => blueprint.consultation_turn_id === latestTurn.id)
    : undefined;
  const latestTurnApproved = Boolean(approvedBlueprintForLatestTurn);

  const load = useCallback(async () => {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/consultation`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Consultation could not be loaded.");
    setTurns(payload.turns ?? []);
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
        setTurns(payload.turns ?? []);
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

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = message.trim();
    if (!project || value.length < 2 || sending || archived || (stale && !freshStart)) return;
    setSending(true);
    setMessage("");
    try {
      const response = await fetch(`/api/projects/${project.id}/consultation`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: value }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "The consultation could not continue.");
      setTurns((current) => stale && freshStart ? [payload.turn] : [...current, payload.turn]);
      setStale(false);
      setFreshStart(false);
      if (payload.sourceWarnings?.length) onNotify(`Some source material could not be read: ${payload.sourceWarnings.join("; ")}`);
      setShowProposal(true);
      onWorkspaceChanged?.();
    } catch (error) {
      setMessage(value);
      onNotify(error instanceof Error ? error.message : "The consultation could not continue.");
    } finally {
      setSending(false);
    }
  }

  async function assessChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = changeRequest.trim();
    if (!project || request.length < 2 || assessingChange || archived) return;
    setAssessingChange(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/change-impact`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Change-impact assessment failed.");
      setChangeProposal(payload.proposal);
      setChangeRequest("");
      onNotify("Change-impact plan created. No approved blueprint or implementation task was changed.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Change-impact assessment failed.");
    } finally { setAssessingChange(false); }
  }

  async function approveChangeProposal() {
    if (!project || !changeProposal || changeProposal.status !== "proposed" || approvingChange || archived) return;
    setApprovingChange(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/change-impact/${changeProposal.id}/approve`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Change approval failed.");
      onNotify(`Blueprint v${payload.commit.blueprint_version} approved. ${payload.commit.task_changes} task change(s) and ${payload.commit.requirement_changes} requirement change(s) committed.${payload.qualityReport?.issueCount ? ` Review ${payload.qualityReport.issueCount} roadmap quality warning(s).` : ""}`);
      await refresh();
      onWorkspaceChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Change approval failed.");
    } finally { setApprovingChange(false); }
  }

  async function generateBuildPackage(blueprint: Blueprint) {
    if (!project || buildingPackage || blueprint.package_generated) return;
    setBuildingPackage(blueprint.id);
    try {
      const response = await fetch(`/api/projects/${project.id}/blueprints/${blueprint.id}/build-package`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Build package generation failed.");
      onNotify(`Implementation plan generated from blueprint v${blueprint.version}: ${payload.package.task_count} actionable tasks.`);
      await refresh();
      onWorkspaceChanged?.();
      onNavigate("Planning");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Build package generation failed.");
    } finally {
      setBuildingPackage(null);
    }
  }

  function continueToNextStep() {
    if (!approvedBlueprintForLatestTurn || stale || archived || buildingPackage) return;
    if (approvedBlueprintForLatestTurn.package_generated || hasImplementation) {
      onNavigate("Planning");
      return;
    }
    void generateBuildPackage(approvedBlueprintForLatestTurn);
  }

  async function approveProposal() {
    if (!project || !latestTurn || latestTurn.status !== "ready_for_review" || approving || stale) return;
    setApproving(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/blueprints/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turnId: latestTurn.id }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Blueprint approval failed.");
      onNotify(`Blueprint v${payload.blueprint.version} approved and saved to project history.`);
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
          <h2>Bring the idea. We’ll work out the build.</h2>
          <p>Describe what you want, ask questions, or challenge a recommendation. You don’t need to choose the technology or design the architecture.</p>
          <div className="consultation-boundary"><ShieldCheck size={14} /> Nothing becomes an approved blueprint until you explicitly approve it.</div>
        </div>

        {hasImplementation && blueprints.length ? <section className="consultation-change-impact">
          <div className="consultation-proposal-head"><div><span className="consultation-kicker">AFTER APPROVAL</span><h3>Assess a project change</h3></div></div>
          <p>Describe what you want to change. PromptForge will trace the impact across the approved direction and existing tasks. Completed work is protected; nothing is changed by this assessment.</p>
          <form className="consultation-composer" onSubmit={assessChange}>
            <label htmlFor="change-impact-request">What do you want to change?</label>
            <textarea id="change-impact-request" value={changeRequest} onChange={(event) => setChangeRequest(event.target.value)} maxLength={6000} rows={3} placeholder="For example: Add team invitations and role-based access, but keep the existing onboarding flow…" disabled={assessingChange || archived} />
            <div className="consultation-composer-footer"><small>{changeRequest.length.toLocaleString()} / 6,000</small><button type="submit" disabled={changeRequest.trim().length < 2 || assessingChange || archived}>{assessingChange ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} <span>{assessingChange ? "Assessing…" : "Assess impact"}</span></button></div>
          </form>
          {changeProposal ? <div className="consultation-impact-plan">
            <div className="consultation-message-meta"><strong>Latest impact plan · Blueprint v{changeProposal.source_blueprint_version}</strong><small>{changeProposal.status}</small></div>
            <p>{changeProposal.impact_plan.summary}</p><p><strong>Recommendation:</strong> {changeProposal.impact_plan.recommendation}</p>
            {changeProposal.impact_plan.items.map((item, index) => <div className="proposal-list-item" key={`${item.area}-${index}`}><div className="proposal-item-title"><strong>{item.area}: {item.change}</strong><small>{item.action}</small></div><p>{item.impact}</p>{item.affectedTaskKeys.length ? <small>Related tasks: {item.affectedTaskKeys.join(", ")}</small> : null}</div>)}
            {changeProposal.impact_plan.preservedTaskKeys.length ? <p><strong>Preserved work:</strong> {changeProposal.impact_plan.preservedTaskKeys.join(", ")}</p> : null}
            {changeProposal.impact_plan.risks.length ? <><strong>Risks to review</strong><ul>{changeProposal.impact_plan.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></> : null}
            {changeProposal.status === "approved" ? <p className="consultation-approve-note">Approved as a new blueprint version. Previous task and requirement values are retained in revision history; completed and in-progress tasks were protected.</p> : <div className="consultation-change-approval"><p className="consultation-approve-note">Approval creates a new blueprint version, updates only assessed requirements and safe-to-change tasks, and preserves their previous values in history. Completed and in-progress work is never rewritten.</p><button type="button" onClick={approveChangeProposal} disabled={approvingChange || archived || changeProposal.source_blueprint_version !== blueprints[0]?.version}>{approvingChange ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}<span>{approvingChange ? "Applying approved change…" : "Approve & apply change"}</span></button></div>}
          </div> : null}
        </section> : null}

        <div className="consultation-thread" aria-live="polite">
          {loading ? <div className="consultation-loading"><LoaderCircle size={16} className="spin" /> Loading your consultation…</div> : null}
          {!loading && turns.length === 0 ? (
            <div className="consultation-first-message">
              <span className="consultation-avatar"><Sparkles size={16} /></span>
              <div><strong>PromptForge</strong><p>I’ve got your project brief. Tell me what matters most, add details you left out, or ask me to assess the idea. I’ll recommend a practical product and technical direction, and I’ll ask only when an answer changes the plan.</p></div>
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
        </div>

        {stale && !freshStart ? <div className="consultation-warning"><strong>Project context changed.</strong><span>The brief or source material changed. Start a fresh consultation; the previous approved blueprint will remain in version history.</span><button type="button" onClick={() => { setFreshStart(true); setMessage("I’ve updated the project context. Reassess the existing approved direction against the current brief and recommend any changes."); }}>Start fresh consultation</button></div> : null}
        {archived ? <div className="consultation-warning"><strong>Project archived.</strong><span>Restore this project before continuing the consultation.</span></div> : null}
        <form className="consultation-composer" onSubmit={sendMessage}>
          <label htmlFor="consultation-message">Continue the conversation</label>
          <textarea id="consultation-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={6000} rows={3} placeholder="Add context, ask why, disagree with a recommendation, or describe a change…" disabled={sending || archived || (stale && !freshStart)} />
          <div className="consultation-composer-footer"><small>{message.length.toLocaleString()} / 6,000</small><button type="submit" disabled={message.trim().length < 2 || sending || archived || (stale && !freshStart)}>{sending ? <LoaderCircle size={15} className="spin" /> : <ArrowUp size={16} />} <span>{sending ? "Working…" : "Send"}</span></button></div>
        </form>
      </section>

      <aside className="consultation-proposal">
        <div className="consultation-proposal-head">
          <div><span className="consultation-kicker">THE WORKING PROPOSAL</span><h3>Engineering direction</h3></div>
          <button type="button" onClick={() => setShowProposal((value) => !value)}>{showProposal ? "Collapse" : "Expand"}</button>
        </div>
        {!proposal ? <div className="consultation-proposal-empty"><FileCheck2 size={22} /><strong>Your proposal will appear here.</strong><p>Start the conversation and PromptForge will assemble the product scope, architecture, risks and delivery approach.</p></div> : (
          <>
            <div className="consultation-proposal-status"><span className={latestTurn.status === "ready_for_review" ? "proposal-status-ready" : "proposal-status-input"}>{latestTurn.status === "ready_for_review" ? "Ready for your review" : "Clarification needed"}</span><small>Based on turn {latestTurn.turn_number}</small></div>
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
                {proposal.openQuestions.map((item, index) => <div className="consultation-decision-item" key={index}><div><strong>{item.question}</strong><span className={item.blocking ? "decision-blocking" : "decision-later"}>{item.blocking ? "Blocks approval" : "Can decide later"}</span></div><p>{item.whyItMatters}</p></div>)}
              </section> : null}
            </div> : null}
            <button type="button" className="consultation-approve" onClick={approveProposal} disabled={latestTurn.status !== "ready_for_review" || latestTurnApproved || approving || stale || archived || loading}>
              {approving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} {approving ? "Approving…" : latestTurnApproved ? "Direction approved" : "Approve this direction"}
            </button>
            <p className="consultation-approve-note">{latestTurnApproved ? "This proposal is already saved in your approved blueprint history." : "Approval saves an immutable, versioned blueprint. You can continue refining the project later and approve a new version."}</p>
            {latestTurnApproved && approvedBlueprintForLatestTurn ? (
              <div className="consultation-next-step">
                <div>
                  <strong>Your direction is approved.</strong>
                  <span>{approvedBlueprintForLatestTurn.package_generated || hasImplementation
                    ? "Your implementation plan is ready for the next stage."
                    : "Next, create the implementation plan with ordered tasks and atomic coding prompts."}</span>
                </div>
                <button type="button" onClick={continueToNextStep} disabled={Boolean(buildingPackage) || stale || archived}>
                  {buildingPackage === approvedBlueprintForLatestTurn.id ? <LoaderCircle size={15} className="spin" /> : <ArrowUp size={15} />}
                  <span>{buildingPackage === approvedBlueprintForLatestTurn.id
                    ? "Creating implementation plan…"
                    : approvedBlueprintForLatestTurn.package_generated || hasImplementation
                      ? "Next: Open implementation plan"
                      : "Next: Create implementation plan"}</span>
                </button>
              </div>
            ) : null}
          </>
        )}
        {blueprints.length ? <div className="consultation-history"><h4><Clock3 size={13} /> Approved blueprint history</h4>{blueprints.map((item) => <div key={item.id} className="consultation-blueprint-entry"><strong>Blueprint v{item.version}</strong><small>{new Date(item.approved_at).toLocaleDateString()}</small>{item.package_generated ? <span className="consultation-package-status">Implementation plan ready</span> : hasImplementation ? <span className="consultation-package-status">Change-impact review required</span> : <button type="button" onClick={() => generateBuildPackage(item)} disabled={Boolean(buildingPackage) || stale || archived || item.id !== blueprints[0]?.id}>{buildingPackage === item.id ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />} Generate implementation plan</button>}</div>)}</div> : null}
      </aside>
    </div>
  );
}
