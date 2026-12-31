"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowRight, Check, Clipboard, Download, FileText, GitBranch, Layers3, LoaderCircle, LockKeyhole, Plus, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { buildProjectPlanMarkdown } from "@/lib/exports/markdown";
import { buildProjectResumeMarkdown } from "@/lib/exports/resume";
import { hasMatchingAnalysisSource } from "@/lib/project-journey";

type Project = { id: string; name: string; description: string; source?: string; phase?: string; progress?: number; context_version?: number };
type Blueprint = { id: string; version: number; context_version: number; content: Record<string, unknown>; approved_at: string | null };
type Analysis = {
  id: string; kind: "discovery" | "architecture" | "roadmap"; version: number; source_version: number | null; source_blueprint_id?: string | null; context_version: number;
  content: Record<string, unknown>; answers: Record<string, string>; approved_at: string | null;
  created_at: string;
};
type Task = {
  id: string; task_key: string; phase: string; title: string; description: string; status: string;
  priority: string; acceptance_criteria: string[]; verification: string; prompt: string;
  blocker: string; notes: string; evidence: string; position: number; context_version?: number;
};
type ActivityItem = { id: string; event_type: string; summary: string; created_at: string };
type RoadmapArchive = {
  id: string; roadmap_version: number; context_version: number; reason: string;
  task_count: number; completed_task_count: number; created_at: string;
  snapshot?: { tasks?: Task[]; dependencies?: Array<{ task_id: string; depends_on_task_id: string }>; roadmap?: { content?: Roadmap } };
};
type RequirementSuggestion = {
  title: string; description: string; category: string; priority: string; acceptanceCriteria: string[];
};
type Discovery = {
  projectSummary: string;
  targetUsers: Array<{ role: string; needs: string[] }>;
  coreWorkflows: Array<{ name: string; description: string }>;
  requirements: RequirementSuggestion[];
  clarificationQuestions: Array<{ question: string; reason: string; priority: string }>;
  assumptions: string[];
  constraints: string[];
  risks: Array<{ risk: string; mitigation: string }>;
};
type Architecture = {
  overview: string; architectureStyle: string;
  components: Array<{ name: string; responsibility: string; boundaries: string[] }>;
  recommendedStack: Array<{ layer: string; choice: string; rationale: string }>;
  dataModel: Array<{ entity: string; purpose: string; keyFields: string[] }>;
  integrations: Array<{ name: string; purpose: string; failureMode: string }>;
  security: string[]; deployment: string;
  tradeoffs: Array<{ decision: string; rationale: string; alternative: string }>;
  openDecisions: string[];
};
type Roadmap = { phases: Array<{ key: string; title: string; objective: string }>; tasks: Array<{ key: string; phaseKey: string; title: string }>; qualityReport?: { issueCount: number; issues: Array<{ code: string; taskKey: string; message: string }> } };
type TaskDraft = { blocker: string; notes: string; evidence: string };

const statusOptions = [
  { value: "todo", label: "Not started" },
  { value: "ready", label: "Ready" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked", label: "Blocked" },
  { value: "completed", label: "Completed" },
  { value: "superseded", label: "Superseded" },
];

export function WorkflowPanel({
  project, section, onNotify, onNavigate, onWorkspaceChanged,
}: {
  project: Project | null;
  section: string;
  onNotify: (message: string) => void;
  onNavigate: (section: string) => void;
  onWorkspaceChanged?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [analyses, setAnalyses] = useState<Record<string, Analysis>>({});
  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [dependencies, setDependencies] = useState<Array<{ task_id: string; depends_on_task_id: string }>>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [roadmapArchives, setRoadmapArchives] = useState<RoadmapArchive[]>([]);
  const [archiveSnapshots, setArchiveSnapshots] = useState<Record<string, NonNullable<RoadmapArchive["snapshot"]>>>({});
  const [archiveLoadingIds, setArchiveLoadingIds] = useState<Record<string, boolean>>({});
  const archiveLoadingIdsRef = useRef(new Set<string>());
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [requirements, setRequirements] = useState<Array<{ title: string }>>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [taskDrafts, setTaskDrafts] = useState<Record<string, TaskDraft>>({});
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);

  const fetchProjectData = useCallback(async (projectId: string) => {
    const [analysisResult, blueprintResult, taskResult, activityResult, requirementResult, archiveResult] = await Promise.all([
      supabase.from("project_analyses").select("id, kind, version, source_version, source_blueprint_id, context_version, content, answers, approved_at, created_at")
        .eq("project_id", projectId).order("version", { ascending: false }),
      supabase.from("project_blueprints").select("id, version, context_version, content, approved_at")
        .eq("project_id", projectId).order("version", { ascending: false }),
      supabase.from("project_tasks").select("*").eq("project_id", projectId).order("position"),
      supabase.from("project_activity").select("id, event_type, summary, created_at")
        .eq("project_id", projectId).order("created_at", { ascending: false }).limit(30),
      supabase.from("requirements").select("title").eq("project_id", projectId).neq("status", "Superseded"),
      supabase.from("project_roadmap_archives").select("id, roadmap_version, context_version, reason, task_count, completed_task_count, created_at")
        .eq("project_id", projectId).order("created_at", { ascending: false }),
    ]);
    let dependencyRows: Array<{ task_id: string; depends_on_task_id: string }> = [];
    if (taskResult.data?.length) {
      const { data } = await supabase.from("project_task_dependencies").select("task_id, depends_on_task_id")
        .in("task_id", taskResult.data.map((task) => task.id));
      dependencyRows = data ?? [];
    }
    return { analysisResult, blueprintResult, taskResult, activityResult, requirementResult, archiveResult, dependencyRows };
  }, [supabase]);

  const applyProjectData = useCallback((data: Awaited<ReturnType<typeof fetchProjectData>>, projectId: string) => {
    if (data.analysisResult.error) onNotify("Planning records could not be loaded. Apply the latest database migration.");
    if (data.blueprintResult.error) onNotify("Approved engineering direction could not be loaded.");
    if (data.taskResult.error) onNotify("Project tasks could not be loaded. Apply the latest database migration.");
    if (data.activityResult.error) onNotify("Project activity could not be loaded. Apply the latest database migration.");
    if (data.archiveResult.error) onNotify("Roadmap history could not be loaded. Apply the latest database migration.");
    const latest: Record<string, Analysis> = {};
    for (const row of (data.analysisResult.data ?? []) as Analysis[]) if (!latest[row.kind]) latest[row.kind] = row;
    const loadedTasks = (data.taskResult.data ?? []) as Task[];
    setAnalyses(latest);
    setBlueprints((data.blueprintResult.data ?? []) as Blueprint[]);
    setTasks(loadedTasks);
    setActivity((data.activityResult.data ?? []) as ActivityItem[]);
    setRoadmapArchives((data.archiveResult.data ?? []) as RoadmapArchive[]);
    setResetConfirmOpen(false);
    setRequirements((data.requirementResult.data ?? []) as Array<{ title: string }>);
    setDependencies(data.dependencyRows);
    setTaskDrafts((current) => Object.fromEntries(loadedTasks.map((task) => [task.id, current[task.id] ?? {
      blocker: task.blocker ?? "", notes: task.notes ?? "", evidence: task.evidence ?? "",
    }])));
    setAnswers(latest.discovery?.answers ?? {});
    setLoadedProjectId(projectId);
  }, [onNotify, setTaskDrafts]);

  const refresh = useCallback(async () => {
    if (!project) return;
    const data = await fetchProjectData(project.id);
    applyProjectData(data, project.id);
    onWorkspaceChanged?.();
  }, [applyProjectData, fetchProjectData, onWorkspaceChanged, project]);

  const projectId = project?.id;
  useEffect(() => {
    if (!projectId) return;
    const id: string = projectId;
    let cancelled = false;
    async function load() {
      const data = await fetchProjectData(id);
      if (!cancelled) applyProjectData(data, id);
    }
    void load();
    return () => { cancelled = true; };
  }, [applyProjectData, fetchProjectData, projectId]);

  const discovery = analyses.discovery?.content as unknown as Discovery | undefined;
  const architecture = analyses.architecture?.content as unknown as Architecture | undefined;
  const roadmap = analyses.roadmap?.content as unknown as Roadmap | undefined;
  const currentContextVersion = project?.context_version ?? 1;
  const discoveryStale = Boolean(analyses.discovery && analyses.discovery.context_version !== currentContextVersion);
  const architectureStale = Boolean(analyses.architecture && analyses.architecture.context_version !== currentContextVersion);
  const roadmapStale = Boolean(analyses.roadmap && analyses.roadmap.context_version !== currentContextVersion);
  const tasksStale = tasks.some((task) => task.context_version !== currentContextVersion);
  const discoveryApproved = Boolean(analyses.discovery?.approved_at) && !discoveryStale;
  const architectureApproved = Boolean(analyses.architecture?.approved_at) && !architectureStale && hasMatchingAnalysisSource(analyses.architecture, analyses.discovery);
  const activeTasks = tasks.filter((task) => task.status !== "superseded");
  const completedCount = activeTasks.filter((task) => task.status === "completed").length;
  const progress = activeTasks.length ? Math.round(completedCount / activeTasks.length * 100) : 0;
  const dependenciesByTask = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const dependency of dependencies) map.set(dependency.task_id, [...(map.get(dependency.task_id) ?? []), dependency.depends_on_task_id]);
    return map;
  }, [dependencies]);
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  async function generateBuildPackage() {
    if (!project || busy || !blueprints[0] || blueprints[0].context_version !== currentContextVersion || !blueprints[0].approved_at) return;
    setBusy("build-package");
    try {
      const response = await fetch(`/api/projects/${project.id}/blueprints/${blueprints[0].id}/build-package`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "The implementation plan could not be generated.");
      onNotify(`Implementation plan generated: ${payload.package.task_count} ordered tasks with atomic coding prompts.`);
      await refresh();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "The implementation plan could not be generated.");
    } finally {
      setBusy("");
    }
  }

  async function generate(stage: "discovery" | "architecture" | "roadmap") {
    if (!project || busy) return;
    setBusy(stage);
    try {
      const response = await fetch(`/api/projects/${project.id}/generate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage, answers }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Planning could not be generated.");
      const notices: string[] = [];
      if (payload.qualityReport?.issueCount) notices.push(`Roadmap generated with ${payload.qualityReport.issueCount} quality warning(s). Review the notes before using the prompts.`);
      if (payload.sourceWarnings?.length) notices.push(`Generated with ${payload.sourceWarnings.length} source warning(s). Review the source list.`);
      if (project.source === "github" && !payload.publicRepositoryReadmeLoaded) notices.push("The public GitHub README could not be loaded. The project brief and uploaded files were still analyzed.");
      if (notices.length) onNotify(notices.join(" "));
      else onNotify(stage === "discovery" ? "Discovery brief generated." : stage === "architecture" ? "Architecture proposal generated." : "Roadmap and task prompts generated.");
      await refresh();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Planning could not be generated.");
    } finally {
      setBusy("");
    }
  }

  async function loadArchiveSnapshot(archiveId: string) {
    if (!project || archiveSnapshots[archiveId] || archiveLoadingIdsRef.current.has(archiveId)) return;
    archiveLoadingIdsRef.current.add(archiveId);
    setArchiveLoadingIds((current) => ({ ...current, [archiveId]: true }));
    try {
      const { data, error } = await supabase.from("project_roadmap_archives").select("snapshot")
        .eq("project_id", project.id).eq("id", archiveId).maybeSingle();
      if (error || !data?.snapshot) throw new Error("Archived roadmap details could not be loaded.");
      setArchiveSnapshots((current) => ({ ...current, [archiveId]: data.snapshot as NonNullable<RoadmapArchive["snapshot"]> }));
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Archived roadmap details could not be loaded.");
    } finally {
      archiveLoadingIdsRef.current.delete(archiveId);
      setArchiveLoadingIds((current) => {
        const next = { ...current };
        delete next[archiveId];
        return next;
      });
    }
  }

  async function resetRoadmap() {
    if (!project || busy) return;
    setBusy("reset-roadmap");
    try {
      const response = await fetch(`/api/projects/${project.id}/roadmap/reset`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Project scope revised by the user" }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error ?? "The roadmap could not be reset.");
      const archive = payload.archive as { roadmap_version: number; task_count: number; completed_task_count: number };
      onNotify(`Roadmap v${archive.roadmap_version} archived. ${archive.completed_task_count} completed tasks and all work notes were preserved.`);
      setResetConfirmOpen(false);
      await refresh();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "The roadmap could not be reset.");
    } finally {
      setBusy("");
    }
  }

  async function approveAnalysis(kind: "discovery" | "architecture") {
    const analysis = analyses[kind];
    if (!project || !analysis || busy) return;
    setBusy(`approve-${kind}`);
    try {
      const response = await fetch(`/api/projects/${project.id}/analyses/${analysis.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "discovery" ? { answers, approved: true } : { approved: true }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not save approval.");
      onNotify(kind === "discovery" ? "Discovery approved. Architecture is now ready to generate." : "Architecture approved. You can now generate the roadmap.");
      await refresh();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Could not save approval.");
    } finally {
      setBusy("");
    }
  }

  async function importSuggestedRequirements() {
    if (!project || !discovery?.requirements?.length || busy) return;
    const existing = new Set(requirements.map((item) => item.title.trim().toLowerCase()));
    const additions = discovery.requirements.filter((item) => !existing.has(item.title.trim().toLowerCase()));
    if (!additions.length) { onNotify("All suggested requirements are already in the register."); return; }
    setBusy("import");
    try {
      for (const item of additions) {
        const response = await fetch(`/api/projects/${project.id}/requirements`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: item.title, description: item.description, category: item.category, priority: item.priority, status: "Draft", acceptance_criteria: item.acceptanceCriteria.join("\n") }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error ?? "Suggested requirements could not be added.");
      }
      onNotify(`${additions.length} requirements added as drafts.`);
      await refresh();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Suggested requirements could not be added.");
      await refresh();
    } finally {
      setBusy("");
    }
  }

  async function updateTask(task: Task, update: Partial<TaskDraft> & { status?: string }) {
    if (!project || busy) return;
    setBusy(task.id);
    try {
      const response = await fetch(`/api/projects/${project.id}/tasks/${task.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Task could not be updated.");
      const savedTask = payload.task as Task | undefined;
      onNotify(update.status === "completed" ? "Completion recorded as user-reported." : "Task updated.");
      await refresh();
      if (savedTask) setTaskDrafts((current) => ({ ...current, [task.id]: {
        blocker: savedTask.blocker ?? "", notes: savedTask.notes ?? "", evidence: savedTask.evidence ?? "",
      }}));
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Task could not be updated.");
    } finally {
      setBusy("");
    }
  }

  async function copyPrompt(prompt: string) {
    try { await navigator.clipboard.writeText(prompt); onNotify("Prompt copied."); }
    catch { onNotify("Clipboard access is unavailable in this browser."); }
  }

  function downloadImplementationPlan() {
    if (!project || !tasks.length) return;
    const markdown = buildProjectPlanMarkdown({
      project: { name: project.name, description: project.description },
      discovery,
      discoveryAnswers: analyses.discovery?.answers,
      architecture,
      roadmap,
      tasks: activeTasks,
      dependencies,
    });
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const filename = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "promptforge-project";
    link.href = url;
    link.download = `${filename}-implementation-plan.md`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify("Implementation plan exported as Markdown.");
  }

  async function downloadAgentHandoff() {
    if (!project || busy) return;
    setBusy("agent-handoff");
    try {
      const response = await fetch(`/api/projects/${project.id}/handoff`);
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? "The agent handoff could not be downloaded.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const filename = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "promptforge-project";
      link.href = url;
      link.download = `${filename}-agent-handoff.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify("Agent handoff ZIP downloaded. Give it to your coding agent before implementation.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "The agent handoff could not be downloaded.");
    } finally {
      setBusy("");
    }
  }

  async function copyProjectHandoff() {
    if (!project) return;
    const markdown = buildProjectResumeMarkdown({
      project: { name: project.name, phase: project.phase, progress: project.progress },
      discovery: discovery ? { projectSummary: discovery.projectSummary } : undefined,
      architecture: architecture ? {
        architectureStyle: architecture.architectureStyle,
        overview: architecture.overview,
        recommendedStack: architecture.recommendedStack,
      } : undefined,
      tasks: activeTasks,
      dependencies,
      activity,
    });
    try {
      await navigator.clipboard.writeText(markdown);
      onNotify("Project handoff copied. Paste it into your coding assistant to resume work.");
    } catch {
      onNotify("Clipboard access is unavailable in this browser.");
    }
  }

  const loading = !project || loadedProjectId !== project.id;
  if (!project) return <div className="workflow-empty"><FolderMessage section={section} onNavigate={onNavigate} /></div>;
  if (loading) return <div className="workflow-loading"><LoaderCircle size={18} /> Loading project workspace…</div>;

  if (section === "Requirements") {
    return (
      <section className="workflow-section">
        {(discoveryStale || architectureStale || roadmapStale || tasksStale) ? <div className="workflow-gate"><LockKeyhole size={14} /><span>Project sources or requirements changed after this plan was generated. The affected planning artifacts are stale and must be regenerated before they can be approved or used.</span></div> : null}
        <div className="workflow-heading">
          <div><span className="detail-kicker">DISCOVERY / AI-ASSISTED</span><h2>Understand the product before designing it.</h2><p>Generate a structured discovery brief from your project description, uploaded documents and public repository README.</p></div>
          <button className="primary-btn" disabled={Boolean(busy) || tasks.length > 0} onClick={() => generate("discovery")}>{busy === "discovery" ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />} {tasks.length ? "Locked after roadmap" : discovery ? "Regenerate discovery" : "Generate discovery"}</button>
        </div>
        {tasks.length ? <div className="workflow-gate"><LockKeyhole size={14} /><span>Planning versions are locked because implementation tasks already exist. This protects task history from being invalidated.</span></div> : null}
        {discovery ? (
          <>
            <article className="workflow-paper">
              <div className="workflow-paper-top"><span>DISCOVERY BRIEF / V{analyses.discovery.version}</span><span className={discoveryApproved ? "workflow-approved" : "workflow-review"}>{discoveryApproved ? "APPROVED" : "REVIEW REQUIRED"}</span></div>
              <p className="workflow-summary">{discovery.projectSummary}</p>
              <div className="workflow-columns">
                <div><h3>Who it serves</h3>{discovery.targetUsers.map((item) => <div className="workflow-list-item" key={item.role}><strong>{item.role}</strong><p>{item.needs.join(" · ")}</p></div>)}</div>
                <div><h3>Core workflows</h3>{discovery.coreWorkflows.map((item) => <div className="workflow-list-item" key={item.name}><strong>{item.name}</strong><p>{item.description}</p></div>)}</div>
              </div>
              <div className="workflow-subheading"><h3>Clarification questions</h3><span>{discovery.clarificationQuestions.length} questions</span></div>
              {discovery.clarificationQuestions.length ? discovery.clarificationQuestions.map((item, index) => <label className="workflow-question" key={item.question}><span><b>{String(index + 1).padStart(2, "0")}</b><strong>{item.question}</strong><em>{item.priority} · {item.reason}</em></span><textarea rows={2} value={answers[String(index)] ?? ""} onChange={(event) => setAnswers((current) => ({ ...current, [String(index)]: event.target.value }))} placeholder="Your answer (optional)" /></label>) : <p className="workflow-muted">No critical clarification questions were identified.</p>}
              <div className="workflow-columns workflow-columns-three">
                <div><h3>Assumptions</h3><BulletList items={discovery.assumptions} /></div>
                <div><h3>Constraints</h3><BulletList items={discovery.constraints} /></div>
                <div><h3>Risks</h3>{discovery.risks.map((item) => <div className="workflow-list-item" key={item.risk}><strong>{item.risk}</strong><p>Mitigation: {item.mitigation}</p></div>)}</div>
              </div>
              <div className="workflow-actions">
                <button className="secondary-btn" disabled={Boolean(busy)} onClick={importSuggestedRequirements}><Plus size={13} /> Add suggested requirements ({discovery.requirements.length})</button>
                <button className="primary-btn" disabled={Boolean(busy) || discoveryApproved || discoveryStale} onClick={() => approveAnalysis("discovery")}>{busy === "approve-discovery" ? <LoaderCircle size={13} /> : <Check size={13} />} {discoveryApproved ? "Discovery approved" : discoveryStale ? "Regenerate discovery first" : "Save answers & approve"}</button>
              </div>
            </article>
            <article className="workflow-paper">
              <div className="workflow-subheading"><h3>Suggested requirements</h3><span>{discovery.requirements.length} proposed</span></div>
              <div className="workflow-suggestion-list">{discovery.requirements.map((item, index) => <div className="workflow-suggestion" key={item.title}><div><span>{item.category} · {item.priority}</span><strong>{item.title}</strong><p>{item.description}</p><small>{item.acceptanceCriteria.join(" · ")}</small></div><span>{requirements.some((record) => record.title.toLowerCase() === item.title.toLowerCase()) ? "Added" : String(index + 1).padStart(2, "0")}</span></div>)}</div>
            </article>
          </>
        ) : <EmptyStage title="No discovery brief yet" body="Generate a first-pass analysis. You can review every requirement, assumption and open question before approving it." />}
      </section>
    );
  }

  if (section === "Architecture") {
    return (
      <section className="workflow-section">
        {(discoveryStale || architectureStale) ? <div className="workflow-gate"><LockKeyhole size={14} /><span>Project inputs have changed. Regenerate discovery, approve it, then regenerate architecture.</span></div> : null}
        <div className="workflow-heading">
          <div><span className="detail-kicker">ARCHITECTURE / DESIGN REVIEW</span><h2>Choose a system shape you can maintain.</h2><p>Architecture generation is gated by an approved discovery brief.</p></div>
          <button className="primary-btn" disabled={Boolean(busy) || !discoveryApproved || tasks.length > 0} onClick={() => generate("architecture")}>{busy === "architecture" ? <LoaderCircle size={14} className="spin" /> : <Layers3 size={14} />} {tasks.length ? "Locked after roadmap" : architecture ? "Regenerate architecture" : "Generate architecture"}</button>
        </div>
        {!discoveryApproved ? <GateNotice text="Approve the discovery brief in Requirements before generating architecture." onClick={() => onNavigate("Requirements")} /> : null}
        {architecture ? (
          <article className="workflow-paper">
            <div className="workflow-paper-top"><span>ARCHITECTURE / V{analyses.architecture.version} · {architecture.architectureStyle}</span><span className={architectureApproved ? "workflow-approved" : "workflow-review"}>{architectureApproved ? "APPROVED" : "REVIEW REQUIRED"}</span></div>
            <p className="workflow-summary">{architecture.overview}</p>
            <div className="workflow-subheading"><h3>Recommended stack</h3></div>
            <div className="workflow-stack">{architecture.recommendedStack.map((item) => <div key={item.layer}><span>{item.layer}</span><strong>{item.choice}</strong><p>{item.rationale}</p></div>)}</div>
            <div className="workflow-subheading"><h3>System components</h3></div>
            <div className="workflow-columns">{architecture.components.map((item) => <div className="workflow-list-item" key={item.name}><strong>{item.name}</strong><p>{item.responsibility}</p><small>{item.boundaries.join(" · ")}</small></div>)}</div>
            <div className="workflow-columns">
              <div><h3>Data model</h3>{architecture.dataModel.map((item) => <div className="workflow-list-item" key={item.entity}><strong>{item.entity}</strong><p>{item.purpose}</p><small>{item.keyFields.join(" · ")}</small></div>)}</div>
              <div><h3>Integrations</h3>{architecture.integrations.map((item) => <div className="workflow-list-item" key={item.name}><strong>{item.name}</strong><p>{item.purpose}</p><small>Failure: {item.failureMode}</small></div>)}</div>
            </div>
            <div className="workflow-subheading"><h3>Security & deployment</h3></div>
            <BulletList items={architecture.security} /><p className="workflow-paragraph">{architecture.deployment}</p>
            <div className="workflow-subheading"><h3>Trade-offs</h3></div>
            {architecture.tradeoffs.map((item) => <div className="workflow-tradeoff" key={item.decision}><strong>{item.decision}</strong><p>{item.rationale}</p><small>Alternative: {item.alternative}</small></div>)}
            {architecture.openDecisions.length ? <div className="workflow-callout"><strong>Open decisions</strong><BulletList items={architecture.openDecisions} /></div> : null}
            <div className="workflow-actions"><span className="workflow-muted">Review this proposal before approving it.</span><button className="primary-btn" disabled={Boolean(busy) || architectureApproved || architectureStale} onClick={() => approveAnalysis("architecture")}>{busy === "approve-architecture" ? <LoaderCircle size={13} /> : <Check size={13} />} {architectureApproved ? "Architecture approved" : architectureStale ? "Regenerate architecture first" : "Approve architecture"}</button></div>
          </article>
        ) : discoveryApproved ? <EmptyStage title="Architecture has not been generated" body="Generate a proposal from your approved discovery and requirements." /> : null}
      </section>
    );
  }

  const roadmapHistory = roadmapArchives.length ? (
    <article className="workflow-paper">
          <div className="workflow-paper-top"><span>ROADMAP HISTORY</span><span>{roadmapArchives.length} ARCHIVED</span></div>
          <p className="workflow-muted">Previous plans are read-only. Their prompts, task progress and implementation evidence remain available for reference.</p>
          {roadmapArchives.map((archive) => {
            const snapshot = archiveSnapshots[archive.id];
            return <details className="workflow-archive" key={archive.id} onToggle={(event) => {
              if ((event.currentTarget as HTMLDetailsElement).open) void loadArchiveSnapshot(archive.id);
            }}>
              <summary><span>ROADMAP / V{archive.roadmap_version}</span><span>{archive.completed_task_count}/{archive.task_count} complete · {new Date(archive.created_at).toLocaleDateString()}</span></summary>
              <p className="workflow-muted">{archive.reason}</p>
              {!snapshot ? <p className="workflow-muted">{archiveLoadingIds[archive.id] ? "Loading archived work…" : "Open to load archived phases, tasks, prompts and evidence."}</p> : <>
                {snapshot.roadmap?.content?.phases?.length ? <div className="workflow-phase-list">{snapshot.roadmap.content.phases.map((phase, index) => <div className="workflow-phase" key={phase.key}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{phase.title}</strong><p>{phase.objective}</p></div></div>)}</div> : null}
                {(snapshot.tasks ?? []).map((task) => <div className="workflow-list-item" key={task.id}>
                  <strong>{task.title}</strong><small>{task.phase} · {task.status.replaceAll("_", " ")} · {task.priority}</small>
                  <small>Depends on: {(snapshot.dependencies ?? []).filter((dependency) => dependency.task_id === task.id).map((dependency) => snapshot.tasks?.find((candidate) => candidate.id === dependency.depends_on_task_id)?.title ?? "Archived task").join(", ") || "None"}</small>
                  {task.notes ? <p><b>Notes:</b> {task.notes}</p> : null}
                  {task.blocker ? <p><b>Blocker:</b> {task.blocker}</p> : null}
                  {task.evidence ? <p><b>Evidence:</b> {task.evidence}</p> : null}
                  <details><summary>View archived coding prompt</summary><pre>{task.prompt}</pre></details>
                </div>)}
              </>}
            </details>;
          })}
    </article>
  ) : null;

  if (section === "Planning") {
    const hasRoadmap = Boolean(analyses.roadmap && !roadmapStale);
    const currentBlueprint = blueprints.find((item) => item.context_version === currentContextVersion && Boolean(item.approved_at));
    const planBlueprintMismatch = Boolean(currentBlueprint && activeTasks.length > 0 && analyses.roadmap?.source_blueprint_id !== currentBlueprint.id);
    const hasLegacyPlanning = Boolean(analyses.discovery || analyses.architecture || analyses.roadmap);
    if (!currentBlueprint && (blueprints.length > 0 || !hasLegacyPlanning)) {
      return (
        <section className="workflow-section">
          <div className="workflow-heading"><div><span className="detail-kicker">IMPLEMENTATION PLAN / NEXT STAGE</span><h2>Approve the engineering direction first.</h2><p>The implementation plan must be generated from the approved consultation for this project, so its tasks and coding prompts stay consistent with the agreed product and architecture.</p></div></div>
          <GateNotice text={blueprints.length ? "The saved direction is out of date with the current project brief. Revisit Consultation and approve the updated direction before planning." : "Complete the engineering consultation and approve the proposal to unlock the implementation plan for this project."} onClick={() => onNavigate("Consultation")} />
          {roadmapHistory}
        </section>
      );
    }
    if (planBlueprintMismatch) {
      return (
        <section className="workflow-section">
          <div className="workflow-heading"><div><span className="detail-kicker">IMPLEMENTATION PLAN / CHANGE REVIEW</span><h2>The approved direction has changed.</h2><p>The saved implementation tasks were generated from a different blueprint. PromptForge will not present those prompts as current or silently reuse them.</p></div></div>
          <GateNotice text="Open Consultation and assess the approved change. Existing tasks and completed work remain preserved until the change-impact workflow updates the implementation package." onClick={() => onNavigate("Consultation")} />
          {roadmapHistory}
        </section>
      );
    }
    if (currentBlueprint && activeTasks.length === 0) {
      const proposal = currentBlueprint.content as { productSummary?: string; architecture?: { style?: string; stack?: Array<{ layer: string; choice: string; reason: string }> }; coreCapabilities?: Array<{ name: string; outcome: string }> };
      return (
        <section className="workflow-section">
          <div className="workflow-heading">
            <div><span className="detail-kicker">IMPLEMENTATION PLAN / PROJECT BUILD</span><h2>Turn the approved direction into buildable work.</h2><p>PromptForge will create ordered phases, dependency-aware tasks, acceptance criteria, verification steps and atomic coding prompts from the approved engineering direction for this project.</p></div>
            <button className="primary-btn" disabled={Boolean(busy)} onClick={() => void generateBuildPackage()}>{busy === "build-package" ? <LoaderCircle size={14} className="spin" /> : <GitBranch size={14} />} {busy === "build-package" ? "Building the plan…" : "Generate implementation plan"}</button>
          </div>
          <article className="workflow-paper">
            <div className="workflow-paper-top"><span>APPROVED DIRECTION / BLUEPRINT V{currentBlueprint.version}</span><span className="workflow-approved">APPROVED</span></div>
            <p className="workflow-summary">{proposal.productSummary || "Approved project direction."}</p>
            {proposal.architecture?.style ? <div className="workflow-subheading"><h3>Architecture baseline</h3><span>{proposal.architecture.style}</span></div> : null}
            {proposal.architecture?.stack?.length ? <div className="workflow-stack">{proposal.architecture.stack.map((item) => <div key={item.layer}><span>{item.layer}</span><strong>{item.choice}</strong><p>{item.reason}</p></div>)}</div> : null}
            {proposal.coreCapabilities?.length ? <div className="workflow-subheading"><h3>Included capabilities</h3><span>{proposal.coreCapabilities.length} requirements</span></div> : null}
            {proposal.coreCapabilities?.map((item) => <div className="workflow-list-item" key={item.name}><strong>{item.name}</strong><p>{item.outcome}</p></div>)}
          </article>
          <div className="workflow-footnote"><ShieldCheck size={14} /><span>The approved direction remains unchanged. Generating the plan creates a new implementation package for this project.</span></div>
        </section>
      );
    }
    return (
      <section className="workflow-section">
        {(discoveryStale || architectureStale || roadmapStale) ? <div className="workflow-gate"><LockKeyhole size={14} /><span>Project inputs have changed. This roadmap cannot be treated as current until its upstream planning is regenerated.</span></div> : null}
        <div className="workflow-heading">
          <div><span className="detail-kicker">IMPLEMENTATION PLAN / SEQUENCING</span><h2>Turn the approved design into buildable work.</h2><p>Each task includes acceptance criteria, verification instructions, dependencies and a self-contained coding prompt.</p></div>
          <div className="project-detail-actions">
            {currentBlueprint && activeTasks.length > 0 ? <button className="secondary-btn" disabled={Boolean(busy)} onClick={downloadImplementationPlan}><Download size={13} /> Download build documents</button> : null}
            {!currentBlueprint ? <>
              {tasks.length > 0 ? <button className="secondary-btn" disabled={Boolean(busy)} onClick={() => setResetConfirmOpen((open) => !open)}><RefreshCw size={13} /> Reset roadmap</button> : null}
              <button className="primary-btn" disabled={Boolean(busy) || !discoveryApproved || !architectureApproved || hasRoadmap} onClick={() => generate("roadmap")}>{busy === "roadmap" ? <LoaderCircle size={14} className="spin" /> : <GitBranch size={14} />} {hasRoadmap ? "Roadmap generated" : "Generate roadmap"}</button>
            </> : null}
          </div>
        </div>
        {currentBlueprint && activeTasks.length > 0 && !planBlueprintMismatch ? <div className="workflow-next-stage"><div><strong>Implementation plan ready.</strong><span>{activeTasks.length} ordered tasks and their atomic prompts are saved to this project.</span></div><div className="project-detail-actions"><button type="button" className="secondary-btn" disabled={Boolean(busy)} onClick={() => void downloadAgentHandoff()}>{busy === "agent-handoff" ? <LoaderCircle size={13} className="spin" /> : <Download size={13} />} {busy === "agent-handoff" ? "Preparing ZIP…" : "Download agent ZIP"}</button><button type="button" onClick={() => onNavigate("Prompt Studio")}>Next: Review atomic prompts <ArrowRight size={13} /></button></div></div> : null}
        {!currentBlueprint && !discoveryApproved ? <GateNotice text="Approve the latest discovery before generating the roadmap." onClick={() => onNavigate("Requirements")} /> : !currentBlueprint && !architectureApproved ? <GateNotice text="Approve an architecture proposal generated from the latest discovery." onClick={() => onNavigate("Architecture")} /> : null}
        {resetConfirmOpen ? <div className="workflow-gate workflow-reset-confirm"><div><strong>Archive this roadmap and start again?</strong><p>This preserves every task, dependency, coding prompt, completion status, note and evidence record. Active tasks are cleared so you can revise requirements and regenerate the plan. The previous plan will remain available below.</p></div><div className="workflow-actions"><button className="secondary-btn" disabled={Boolean(busy)} onClick={() => setResetConfirmOpen(false)}>Keep current roadmap</button><button className="primary-btn" disabled={Boolean(busy)} onClick={() => void resetRoadmap()}>{busy === "reset-roadmap" ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />} Archive & reset</button></div></div> : null}
        {roadmap && !roadmapStale ? <article className="workflow-paper">
          <div className="workflow-paper-top"><span>ROADMAP / V{analyses.roadmap.version}</span><span>{tasks.length} TASKS SAVED</span></div>
          <div className="workflow-phase-list">{roadmap.phases.map((phase, index) => <div className="workflow-phase" key={phase.key}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{phase.title}</strong><p>{phase.objective}</p><small>{tasks.filter((task) => task.phase === phase.title).length} tasks</small></div></div>)}</div>
          {roadmap.qualityReport?.issueCount ? <div className="workflow-gate"><div><strong>{roadmap.qualityReport.issueCount} roadmap quality warning(s)</strong><ul>{roadmap.qualityReport.issues.map((issue, index) => <li key={`${issue.taskKey}-${issue.code}-${index}`}><b>{issue.taskKey}:</b> {issue.message}</li>)}</ul><small>These checks are deterministic heuristics, not proof that the plan is correct. Review the flagged tasks before copying their prompts.</small></div></div> : null}
          <div className="workflow-actions"><span className="workflow-muted">Your roadmap and coding prompts are saved as project documents.</span><button className="secondary-btn" onClick={downloadImplementationPlan}><Download size={13} /> Download build documents</button><button className="primary-btn" onClick={() => onNavigate("Tasks & Progress")}>Open task board <ArrowRight size={13} /></button></div>
        </article> : architectureApproved && !roadmapStale ? <EmptyStage title="No implementation roadmap yet" body="Generate the first ordered set of phases and coding tasks from your approved architecture." /> : null}
        {roadmapHistory}
      </section>
    );
  }

  if (section === "Tasks & Progress") {
    return (
      <section className="workflow-section">
        {tasksStale ? <div className="workflow-gate"><LockKeyhole size={14} /><span>These tasks were generated from older project inputs. Task updates are blocked until a current roadmap is generated.</span></div> : null}
        <div className="workflow-heading"><div><span className="detail-kicker">IMPLEMENTATION / PROGRESS LOG</span><h2>Make progress visible, not assumed.</h2><p>Task completion is recorded from your report. PromptForge does not execute code or independently verify test results.</p></div><div className="workflow-progress"><strong>{progress}%</strong><span>{completedCount} / {activeTasks.length} active tasks complete</span><div><i style={{ width: `${progress}%` }} /></div></div></div>
        {activeTasks.length ? <div className="workflow-task-list">{activeTasks.map((task, index) => {
          const prereqs = dependenciesByTask.get(task.id) ?? [];
          const blockedBy = prereqs.map((id) => taskById.get(id)).filter((item): item is Task => Boolean(item && item.status !== "completed"));
          const draft = taskDrafts[task.id] ?? { blocker: task.blocker ?? "", notes: task.notes ?? "", evidence: task.evidence ?? "" };
          return <article className="workflow-task" key={task.id}>
            <div className="workflow-task-number">{String(index + 1).padStart(2, "0")}</div>
            <div className="workflow-task-main">
              <div className="workflow-task-meta"><span>{task.phase}</span><span>{task.priority} priority</span><span>{prereqs.length ? `Depends on ${prereqs.length}` : "No prerequisites"}</span></div>
              <h3>{task.title}</h3><p>{task.description}</p>
              {blockedBy.length ? <div className="workflow-dependency-warning"><LockKeyhole size={13} /> Waiting for: {blockedBy.map((item) => item.title).join(", ")}</div> : null}
              <details open={expandedTask === task.id} onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open) setExpandedTask(task.id); else if (expandedTask === task.id) setExpandedTask(null); }}>
                <summary>Acceptance criteria & work notes</summary>
                <ul>{task.acceptance_criteria.map((criterion) => <li key={criterion}>{criterion}</li>)}</ul>
                <p className="workflow-verification"><strong>Verification:</strong> {task.verification}</p>
                <label>Blocker<textarea rows={2} value={draft.blocker} onChange={(event) => setTaskDrafts((current) => ({ ...current, [task.id]: { ...draft, blocker: event.target.value } }))} placeholder="What is preventing progress?" /></label>
                <label>Implementation notes<textarea rows={2} value={draft.notes} onChange={(event) => setTaskDrafts((current) => ({ ...current, [task.id]: { ...draft, notes: event.target.value } }))} placeholder="Record decisions or implementation notes." /></label>
                <label>Verification evidence<textarea rows={2} value={draft.evidence} onChange={(event) => setTaskDrafts((current) => ({ ...current, [task.id]: { ...draft, evidence: event.target.value } }))} placeholder="Paste the commands you ran and their results. This is user-reported evidence." /></label>
                <button className="secondary-btn" disabled={Boolean(busy)} onClick={() => updateTask(task, { blocker: draft.blocker, notes: draft.notes, evidence: draft.evidence })}>Save work notes</button>
              </details>
            </div>
            <div className="workflow-task-controls"><select aria-label={`Status for ${task.title}`} value={task.status} disabled={Boolean(busy) || task.status === "superseded"} onChange={(event) => updateTask(task, { status: event.target.value, blocker: draft.blocker, notes: draft.notes, evidence: draft.evidence })}>{statusOptions.map((option) => <option value={option.value} key={option.value} disabled={option.value === "superseded"}>{option.label}</option>)}</select><small>{task.status === "completed" ? "User-reported complete" : task.status.replaceAll("_", " ")}</small></div>
          </article>;
        })}</div> : tasks.length ? <div className="workflow-gate"><LockKeyhole size={14} /><span>All roadmap tasks have been superseded. Their prior versions remain in project history; approve a new change or restore the intended scope.</span></div> : <EmptyStage title="No tasks yet" body="Generate and approve an architecture, then create the implementation roadmap." actionLabel="Open planning" onAction={() => onNavigate("Planning")} />}
      </section>
    );
  }

  if (section === "Prompt Studio") {
    const currentBlueprint = blueprints.find((item) => item.context_version === currentContextVersion && Boolean(item.approved_at));
    const promptsOutOfDate = Boolean(currentBlueprint && activeTasks.length > 0 && analyses.roadmap?.source_blueprint_id !== currentBlueprint.id);
    if (promptsOutOfDate) return <section className="workflow-section"><div className="workflow-heading"><div><span className="detail-kicker">PROMPT STUDIO / CHANGE REVIEW</span><h2>These prompts need a change review.</h2><p>The latest approved engineering direction does not match the blueprint used to generate these prompts.</p></div></div><GateNotice text="Review the change in Consultation before using the saved prompts. Previous work remains preserved." onClick={() => onNavigate("Consultation")} /></section>;
    return (
      <section className="workflow-section">
        <div className="workflow-heading"><div><span className="detail-kicker">PROMPT STUDIO / CODING HANDOFF</span><h2>One focused instruction at a time.</h2><p>Copy a task prompt into Cursor, Claude Code, Copilot or another coding assistant. Every prompt is generated from your approved plan.</p></div><div className="project-detail-actions"><span className="workflow-count">{activeTasks.filter((task) => task.prompt).length} prompts</span><button className="secondary-btn" onClick={() => void copyProjectHandoff()}><Clipboard size={13} /> Copy handoff</button><button className="secondary-btn" disabled={!activeTasks.length} onClick={downloadImplementationPlan}><Download size={13} /> Download build documents</button></div></div>
        <section className="workflow-docs-guide" aria-label="About your build documents">
          <div><span className="detail-kicker">YOUR BUILD DOCUMENTS</span><h3>What these documents are for</h3><p>PromptForge turns the approved blueprint into a practical handoff. These documents explain what to build, how the parts fit together, and how to verify the work.</p></div>
          <div className="workflow-docs-grid">
            <article><strong>Requirements</strong><p>The user-visible outcomes and constraints the product must satisfy. Use these to decide what belongs in scope.</p></article>
            <article><strong>Architecture</strong><p>The recommended system structure, technology choices, data ownership and security boundaries. Use it to keep implementation consistent.</p></article>
            <article><strong>Roadmap</strong><p>The ordered tasks and dependencies. Start with tasks whose prerequisites are complete; do not skip dependency gates.</p></article>
            <article><strong>Coding prompts</strong><p>Self-contained instructions for one reviewable task at a time. Implement one prompt, then verify its acceptance criteria.</p></article>
            <article><strong>Verification</strong><p>Checks and observable results that establish whether a task is complete. Record evidence in Tasks &amp; Progress.</p></article>
            <article><strong>Version history</strong><p>Every package is tied to an approved blueprint version. Review a new version before using prompts from an older direction.</p></article>
          </div>
        </section>
        {activeTasks.filter((task) => task.prompt).length ? <>
          <div className="workflow-prompt-list">{activeTasks.filter((task) => task.prompt).map((task, index) => <article className="workflow-prompt" key={task.id}><div className="workflow-paper-top"><span>PROMPT / {String(index + 1).padStart(2, "0")}</span><span>{task.phase}</span></div><h3>{task.title}</h3><p>{task.description}</p><pre>{task.prompt}</pre><div className="workflow-actions"><span className="workflow-muted">{task.status.replaceAll("_", " ")}</span><button className="primary-btn" onClick={() => copyPrompt(task.prompt)}><Clipboard size={13} /> Copy prompt</button></div></article>)}</div>
          <div className="workflow-next-stage"><div><strong>All atomic prompts are ready.</strong><span>Work through each prompt in your coding assistant, then record implementation status and verification evidence.</span></div><button type="button" onClick={() => onNavigate("Tasks & Progress")}>Next: Build & verify <ArrowRight size={13} /></button></div>
        </> : <EmptyStage title="No coding prompts yet" body="Generate the implementation plan to create prompts with context, constraints and verification criteria." actionLabel="Open implementation plan" onAction={() => onNavigate("Planning")} />}
      </section>
    );
  }

  if (section === "Activity") {
    return (
      <section className="workflow-section">
        <div className="workflow-heading"><div><span className="detail-kicker">PROJECT HISTORY / AUDIT TRAIL</span><h2>Decisions and progress, in order.</h2><p>Activity is recorded when planning artifacts are generated or approved and when task status changes.</p></div><button className="secondary-btn" onClick={() => void refresh()}><RefreshCw size={13} /> Refresh</button></div>
        {activity.length ? <div className="workflow-activity-list">{activity.map((item) => <article key={item.id}><span><Activity size={14} /></span><div><strong>{item.summary}</strong><small>{item.event_type.replaceAll("_", " ")} · {new Date(item.created_at).toLocaleString()}</small></div></article>)}</div> : <EmptyStage title="No project activity yet" body="Your project history will appear here as you create and approve planning artifacts and update task progress." />}
      </section>
    );
  }

  return <EmptyStage title="Workspace settings" body="Account and project preferences are intentionally kept out of the planning workflow for this MVP." />;
}

function BulletList({ items }: { items: string[] }) {
  return items.length ? <ul className="workflow-bullets">{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="workflow-muted">None identified.</p>;
}
function EmptyStage({ title, body, actionLabel, onAction }: { title: string; body: string; actionLabel?: string; onAction?: () => void }) {
  return <div className="workflow-empty-stage"><FileText size={21} /><h3>{title}</h3><p>{body}</p>{actionLabel && onAction ? <button className="secondary-btn" onClick={onAction}>{actionLabel} <ArrowRight size={13} /></button> : null}</div>;
}
function GateNotice({ text, onClick }: { text: string; onClick: () => void }) {
  return <div className="workflow-gate"><ShieldCheck size={16} /><span>{text}</span><button onClick={onClick}>Open previous step <ArrowRight size={12} /></button></div>;
}
function FolderMessage({ section, onNavigate }: { section: string; onNavigate: (section: string) => void }) {
  return <><h2>No project selected</h2><p>Create a project first, then use the {section.toLowerCase()} workspace.</p><button className="primary-btn" onClick={() => onNavigate("Projects")}>Open projects</button></>;
}
