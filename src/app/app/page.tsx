"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Activity, ArrowRight, Bell,
  Check, ChevronDown, ChevronRight, CircleHelp,
  Command, Compass, FileCode2, FileText, FolderKanban, GitBranch,
  Layers3, LayoutDashboard, LifeBuoy, ListChecks, LogOut, Menu, MoreHorizontal,
  Plus, Search, Settings2, ShieldCheck, Sparkles, WandSparkles, Zap
} from "lucide-react";

type RequirementCategory = "Functional" | "Non-functional" | "Constraint" | "Assumption" | "Open question";
type RequirementPriority = "Must" | "Should" | "Could";
type RequirementStatus = "Draft" | "Needs review" | "Approved";
type Requirement = {
  id: string;
  title: string;
  description: string;
  category: RequirementCategory;
  priority: RequirementPriority;
  status: RequirementStatus;
  acceptanceCriteria: string;
};

const requirementCategories: RequirementCategory[] = ["Functional", "Non-functional", "Constraint", "Assumption", "Open question"];
const requirementPriorities: RequirementPriority[] = ["Must", "Should", "Could"];
const requirementStatuses: RequirementStatus[] = ["Draft", "Needs review", "Approved"];

type ProjectFile = { id: string; storage_path: string; file_name: string; mime_type: string; size_bytes: number };

type Project = {
  id: string;
  name: string;
  description: string;
  stack: string[];
  progress: number;
  phase: string;
  updated: string;
  source?: string;
};

const navItems = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Projects", icon: FolderKanban, count: "3" },
  { label: "Requirements", icon: FileText },
  { label: "Architecture", icon: Layers3 },
  { label: "Planning", icon: Compass },
  { label: "Prompt Studio", icon: FileCode2 },
  { label: "Tasks & Progress", icon: ListChecks },
  { label: "Activity", icon: Activity }
];

const roadmap = [
  { number: "01", title: "Project foundation", detail: "App shell, tooling and environment", state: "complete", tasks: "4 / 4" },
  { number: "02", title: "Authentication & data", detail: "Accounts, schema and access rules", state: "complete", tasks: "6 / 6" },
  { number: "03", title: "Core product experience", detail: "Document workspace and interactions", state: "active", tasks: "3 / 7" },
  { number: "04", title: "AI summarization", detail: "Provider integration and structured output", state: "locked", tasks: "0 / 5" }
];

export default function WorkspacePage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeNav, setActiveNav] = useState("Overview");
  const [modalOpen, setModalOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [intakeStep, setIntakeStep] = useState(1);
  const [sourceType, setSourceType] = useState("idea");
  const [githubUrl, setGithubUrl] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [activeProject, setActiveProject] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [dataLoading, setDataLoading] = useState(true);
  const [requirementsByProject, setRequirementsByProject] = useState<Record<string, Requirement[]>>({});
  const [projectFilesByProject, setProjectFilesByProject] = useState<Record<string, ProjectFile[]>>({});
  const [requirementFilter, setRequirementFilter] = useState("All");
  const [requirementFormOpen, setRequirementFormOpen] = useState(false);
  const [editingRequirementId, setEditingRequirementId] = useState<string | null>(null);
  const [requirementDraft, setRequirementDraft] = useState<Omit<Requirement, "id">>({ title: "", description: "", category: "Functional", priority: "Must", status: "Draft", acceptanceCriteria: "" });
  const currentProject = useMemo(() => projects.find((project) => project.id === activeProject) ?? projects[0], [projects, activeProject]);

  function notify(message: string) { setToast(message); window.setTimeout(() => setToast(""), 2600); }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      const [{ data: { user } }, { data, error }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("projects").select("*").order("updated_at", { ascending: false })
      ]);
      if (cancelled) return;
      if (error) notify(error.message);
      setUserEmail(user?.email ?? "");
      const rows = (data ?? []).map((row) => ({ id: row.id, name: row.name, description: row.description ?? "", stack: row.stack ?? [], progress: row.progress ?? 0, phase: row.phase ?? "Project discovery", updated: new Date(row.updated_at).toLocaleDateString(), source: row.source })) as Project[];
      setProjects(rows); setActiveProject((current) => current || rows[0]?.id || ""); setDataLoading(false);
    }
    void load(); return () => { cancelled = true; };
  }, [supabase]);

  useEffect(() => {
    if (!activeProject) return;
    let cancelled = false;
    async function loadFiles() {
      const { data, error } = await supabase.from("project_files").select("id, storage_path, file_name, mime_type, size_bytes").eq("project_id", activeProject).order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) { notify(error.message); return; }
      setProjectFilesByProject((current) => ({ ...current, [activeProject]: (data ?? []) as ProjectFile[] }));
    }
    void loadFiles(); return () => { cancelled = true; };
  }, [activeProject, supabase]);

  useEffect(() => {
    if (!activeProject) return;
    let cancelled = false;
    async function load() {
      const { data, error } = await supabase.from("requirements").select("*").eq("project_id", activeProject).order("position").order("created_at");
      if (cancelled) return;
      if (error) { notify(error.message); return; }
      setRequirementsByProject((current) => ({ ...current, [activeProject]: (data ?? []).map((row) => ({ id: row.id, title: row.title, description: row.description, category: row.category, priority: row.priority, status: row.status, acceptanceCriteria: row.acceptance_criteria })) as Requirement[] }));
    }
    void load(); return () => { cancelled = true; };
  }, [activeProject, supabase]);

  async function createProject() {
    const name = projectName.trim(); if (!name) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { notify("Your session expired. Sign in again."); return; }
    const { data, error } = await supabase.from("projects").insert({ owner_id: user.id, name, description: projectDescription.trim() || "A new idea, ready to become a well-planned build.", source: sourceType, github_url: githubUrl.trim() || null, stack: [], progress: 0, phase: "Project discovery" }).select("*").single();
    if (error || !data) { notify(error?.message ?? "Project could not be created."); return; }
    let uploaded = 0;
    for (const file of selectedFiles) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const path = `${user.id}/${data.id}/${crypto.randomUUID()}-${safeName}`;
      const contentType = file.type || "text/plain";
      const { error: uploadError } = await supabase.storage.from("project-assets").upload(path, file, { upsert: false, contentType });
      if (uploadError) {
        notify(`${file.name} could not be uploaded: ${uploadError.message}`);
      } else {
        const { error: recordError } = await supabase.from("project_files").insert({ project_id: data.id, owner_id: user.id, storage_path: path, file_name: file.name, mime_type: contentType, size_bytes: file.size });
        if (recordError) {
          await supabase.storage.from("project-assets").remove([path]);
          notify(`${file.name} could not be attached to the project: ${recordError.message}`);
        } else uploaded++;
      }
    }
    const project: Project = { id: data.id, name: data.name, description: data.description, stack: data.stack ?? [], progress: data.progress ?? 0, phase: data.phase ?? "Project discovery", updated: "Created just now", source: data.source };
    setProjects((current) => [project, ...current]); setActiveProject(data.id); setProjectName(""); setProjectDescription(""); setGithubUrl(""); setSelectedFiles([]); setIntakeStep(1); setSourceType("idea"); setModalOpen(false); setActiveNav("Projects"); notify(uploaded ? "Project created and files uploaded." : "Project workspace created.");
  }

  const currentRequirements = requirementsByProject[currentProject?.id ?? ""] ?? [];
  const currentProjectFiles = projectFilesByProject[currentProject?.id ?? ""] ?? [];
  const visibleRequirements = requirementFilter === "All" ? currentRequirements : currentRequirements.filter((item) => item.category === requirementFilter);
  function openNewRequirement() { setEditingRequirementId(null); setRequirementDraft({ title: "", description: "", category: "Functional", priority: "Must", status: "Draft", acceptanceCriteria: "" }); setRequirementFormOpen(true); }
  function editRequirement(item: Requirement) { setEditingRequirementId(item.id); setRequirementDraft({ title: item.title, description: item.description, category: item.category, priority: item.priority, status: item.status, acceptanceCriteria: item.acceptanceCriteria }); setRequirementFormOpen(true); }

  async function saveRequirement() {
    if (!requirementDraft.title.trim() || !currentProject) return;
    const { data: { user } } = await supabase.auth.getUser(); if (!user) { notify("Your session expired. Sign in again."); return; }
    const payload = { project_id: currentProject.id, owner_id: user.id, title: requirementDraft.title.trim(), description: requirementDraft.description, category: requirementDraft.category, priority: requirementDraft.priority, status: requirementDraft.status, acceptance_criteria: requirementDraft.acceptanceCriteria };
    const result = editingRequirementId ? await supabase.from("requirements").update(payload).eq("id", editingRequirementId).eq("project_id", currentProject.id) : await supabase.from("requirements").insert(payload);
    if (result.error) { notify(result.error.message); return; }
    const { data, error } = await supabase.from("requirements").select("*").eq("project_id", currentProject.id).order("position").order("created_at");
    if (error) { notify("Saved, but the register could not refresh."); return; }
    setRequirementsByProject((current) => ({ ...current, [currentProject.id]: (data ?? []).map((row) => ({ id: row.id, title: row.title, description: row.description, category: row.category, priority: row.priority, status: row.status, acceptanceCriteria: row.acceptance_criteria })) as Requirement[] }));
    setRequirementFormOpen(false); setEditingRequirementId(null); notify(editingRequirementId ? "Requirement updated." : "Requirement added to this project.");
  }

  async function updateRequirement(id: string, update: Partial<Requirement>) {
    if (!currentProject) return;
    const db: Record<string, string> = {};
    if (update.status) db.status = update.status; if (update.priority) db.priority = update.priority; if (update.category) db.category = update.category; if (update.title) db.title = update.title; if (update.description !== undefined) db.description = update.description; if (update.acceptanceCriteria !== undefined) db.acceptance_criteria = update.acceptanceCriteria;
    const { error } = await supabase.from("requirements").update(db).eq("id", id).eq("project_id", currentProject.id);
    if (error) { notify(error.message); return; }
    setRequirementsByProject((current) => ({ ...current, [currentProject.id]: (current[currentProject.id] ?? []).map((item) => item.id === id ? { ...item, ...update } : item) }));
  }

  async function deleteRequirement(id: string) {
    if (!currentProject) return;
    const { error } = await supabase.from("requirements").delete().eq("id", id).eq("project_id", currentProject.id);
    if (error) { notify(error.message); return; }
    setRequirementsByProject((current) => ({ ...current, [currentProject.id]: (current[currentProject.id] ?? []).filter((item) => item.id !== id) })); notify("Requirement removed.");
  }

  const isOverview = activeNav === "Overview";
  const sectionContent: Record<string, { eyebrow: string; title: string; description: string; items: { title: string; detail: string; marker: string }[] }> = {
    Planning: {
      eyebrow: "02 / SHAPE THE WORK",
      title: "Turn the brief into a build sequence.",
      description: "Break the approved direction into phases, dependencies and tasks small enough to implement with confidence.",
      items: [
        { title: "Project phases", detail: "Group related work into a sequence that makes dependencies visible.", marker: "01" },
        { title: "Task breakdown", detail: "Keep each task focused, scoped and independently reviewable.", marker: "02" },
        { title: "Dependency map", detail: "Make prerequisites clear before work moves forward.", marker: "03" }
      ]
    },
    Requirements: {
      eyebrow: "01 / UNDERSTAND THE PROBLEM",
      title: "Keep the product intent explicit.",
      description: "Capture what the product must do, who it serves and which decisions still need an answer.",
      items: [
        { title: "Functional requirements", detail: "Describe user-facing capabilities as observable outcomes.", marker: "01" },
        { title: "Constraints & assumptions", detail: "Record platform, budget, security and delivery boundaries.", marker: "02" },
        { title: "Open questions", detail: "Surface uncertainty instead of silently turning guesses into requirements.", marker: "03" }
      ]
    },
    Architecture: {
      eyebrow: "03 / DESIGN THE SYSTEM",
      title: "Make the important decisions visible.",
      description: "Review the proposed system shape, data boundaries and trade-offs before implementation begins.",
      items: [
        { title: "System overview", detail: "Understand the main components and how information moves between them.", marker: "01" },
        { title: "Data & integrations", detail: "Clarify ownership, persistence and external service boundaries.", marker: "02" },
        { title: "Decision records", detail: "Keep alternatives and rationale alongside approved choices.", marker: "03" }
      ]
    },
    "Tasks & Progress": {
      eyebrow: "05 / TRACK IMPLEMENTATION",
      title: "See what is ready, blocked or verified.",
      description: "Track implementation progress without confusing a reported result with an independently verified one.",
      items: [
        { title: "Ready to implement", detail: "Tasks with clear scope, prerequisites and acceptance criteria.", marker: "01" },
        { title: "In progress & blocked", detail: "Record current work and the reason a task cannot move forward.", marker: "02" },
        { title: "Verification evidence", detail: "Attach commands, outcomes and notes reported by the developer.", marker: "03" }
      ]
    },
    Settings: {
      eyebrow: "WORKSPACE PREFERENCES",
      title: "Keep your workspace in order.",
      description: "Workspace preferences and account controls will live here as the product moves beyond its frontend preview.",
      items: [
        { title: "Workspace profile", detail: "Name, ownership and workspace details.", marker: "01" },
        { title: "Planning preferences", detail: "Default output style and project conventions.", marker: "02" },
        { title: "Usage & access", detail: "Plan limits, account access and connected services.", marker: "03" }
      ]
    },
    Activity: {
      eyebrow: "WORKSPACE LOG",
      title: "A record of decisions and progress.",
      description: "Keep a readable history of planning changes, approvals, generated prompts and implementation updates.",
      items: [
        { title: "Planning decisions", detail: "Requirements and architecture changes made during discovery.", marker: "01" },
        { title: "Prompt generation", detail: "Prompts prepared for implementation and their source tasks.", marker: "02" },
        { title: "Implementation updates", detail: "Progress notes and verification evidence reported by the developer.", marker: "03" }
      ]
    }
  };
  const activeSection = sectionContent[activeNav];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-symbol"><Command size={19} strokeWidth={2.5} /></div>
          <div className="brand-name">prompt<span>forge</span></div>
        </div>

        <button className="workspace-switch" type="button" onClick={() => notify("You are in your personal workspace.")}>
          <span className="workspace-avatar">VI</span>
          <span className="workspace-meta"><strong>Your workspace</strong><small>Personal workspace</small></span>
          <ChevronDown size={14} color="var(--subtle)" />
        </button>

        <div className="nav-label">Your work</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navItems.map(({ label, icon: Icon, count }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setMobileNavOpen(false); }}>
              <Icon size={16} strokeWidth={1.8} />
              <span>{label}</span>
              {count ? <span className="nav-count">{projects.length}</span> : null}
            </button>
          ))}
        </nav>

        <div style={{ height: 26 }} />
        <div style={{ height: 22 }} />
        <div className="nav-label">Workspace tools</div>
        <nav className="nav-list" aria-label="Workspace tools">
          <button className={`nav-item ${activeNav === "Settings" ? "active" : ""}`} onClick={() => { setActiveNav("Settings"); setMobileNavOpen(false); }}><Settings2 size={16} /><span>Settings</span></button>
          <button className="nav-item" onClick={() => notify("Help & documentation will be available here.")}><LifeBuoy size={16} /><span>Help & documentation</span></button>
        </nav>

        <div className="sidebar-spacer" />
        <div className="usage-card">
          <div className="usage-top"><span>Planning credits</span><strong>34 / 100</strong></div>
          <div className="usage-track"><div className="usage-fill" /></div>
          <div className="usage-note">Your monthly allowance</div>
        </div>
        <div className="profile-row">
          <div className="profile-avatar">VI</div>
          <div className="profile-copy"><strong>{userEmail || "Workspace owner"}</strong><small>Personal workspace</small></div>
          <button type="button" aria-label="Sign out" onClick={async () => { await supabase.auth.signOut(); router.replace("/login"); }}><LogOut size={16} color="var(--subtle)" /></button>
        </div>
      </aside>

      {mobileNavOpen ? <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} /> : null}

      <div className="main-area">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={17} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{activeNav}</strong></div>
          <div className="top-actions">
            <button className="search-trigger" onClick={() => notify("Search is coming soon.")}><Search size={14} /><span>Search anything</span><span className="keycap">⌘ K</span></button>
            <button className="icon-action" aria-label="Notifications" onClick={() => notify("You’re all caught up.")}><Bell size={15} /></button>
            <button className="icon-action" aria-label="Help" onClick={() => notify("Help center is coming soon.")}><CircleHelp size={15} /></button>
          </div>
        </header>

        <main className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DEVELOPMENT, WITH DIRECTION <span className="preview-badge">{dataLoading ? "SYNCING WORKSPACE" : "LIVE WORKSPACE DATA"}</span></div>
              <h1>{isOverview ? "Make the next step obvious." : activeNav === "Project detail" ? currentProject?.name ?? "Project workspace" : activeNav}</h1>
              <p>{isOverview ? "A working plan for turning a product idea into clear, reviewable implementation steps." : activeNav === "Project detail" ? "A single place to understand the brief, see the current state and decide what comes next." : activeNav === "Projects" ? "Every idea, organized into a path you can actually build." : activeNav === "Prompt Studio" ? "Reusable instructions for more consistent AI-assisted development." : activeNav === "Requirements" ? "Clarify the product, its users, constraints and open questions." : activeNav === "Architecture" ? "Review system boundaries and technical decisions before implementation." : activeNav === "Planning" ? "Shape the approved direction into phases, tasks and dependencies." : activeNav === "Tasks & Progress" ? "Track what is ready, underway, blocked and supported by evidence." : activeNav === "Settings" ? "Workspace preferences and account controls." : "A running history of the decisions and progress across your workspace."}</p>
            </div>
            <Button variant="primary" onClick={() => activeNav === "Requirements" && currentProject ? openNewRequirement() : setModalOpen(true)}><Plus size={15} strokeWidth={2.5} /> {activeNav === "Requirements" && currentProject ? "Add requirement" : "New project"}</Button>
          </div>

          {isOverview ? (
            <>
              <section className="stats-grid" aria-label="Workspace summary">
                <div className="stat-card"><div className="stat-label"><FolderKanban size={13} /> Active projects</div><div className="stat-value">{projects.length.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive">+1 this month</span> · across your workspace</div></div>
                <div className="stat-card"><div className="stat-label"><ListChecks size={13} /> Tasks completed</div><div className="stat-value">13<span style={{ color: "var(--subtle)", fontSize: 14 }}> / 32</span></div><div className="stat-foot">Across all development plans</div></div>
                <div className="stat-card"><div className="stat-label"><WandSparkles size={13} /> Prompts generated</div><div className="stat-value">28</div><div className="stat-foot">Ready to use in your coding agent</div></div>
                <div className="stat-card"><div className="stat-label"><Zap size={13} /> Planning credits</div><div className="stat-value">34<span style={{ color: "var(--subtle)", fontSize: 14 }}> / 100</span></div><div className="stat-foot">Resets in 12 days</div></div>
              </section>

              <section className="dashboard-grid">
                <div className="panel">
                  <div className="panel-head"><div><h2>Projects on the workbench</h2><p>Pick up a plan or start shaping a new idea.</p></div><button className="text-link" onClick={() => setActiveNav("Projects")}>All projects <ArrowRight size={13} /></button></div>
                  <div className="project-list">
                    {projects.slice(0, 4).map((project, index) => (
                      <button className="project-row" key={project.id} onClick={() => { setActiveProject(project.id); setActiveNav("Project detail"); }}>
                        <span className="project-icon">{index === 0 ? <FileText size={17} /> : index === 1 ? <Layers3 size={17} /> : <Compass size={17} />}</span>
                        <span className="project-info"><strong>{project.name}</strong><small>{project.phase} · {project.updated}</small></span>
                        <span className="project-progress"><span className="project-progress-label"><span>Progress</span><strong>{project.progress}%</strong></span><span className="progress-track"><span className="progress-value" style={{ width: `${project.progress}%` }} /></span></span>
                        <span className="status">{project.progress === 100 ? "Complete" : "In progress"}</span>
                        <ChevronRight size={15} color="var(--subtle)" />
                      </button>
                    ))}
                    {projects.length === 0 ? <div className="empty-note">Your first project starts here. Create one to get moving.</div> : null}
                  </div>
                </div>

                <div>
                  <div className="panel">
                    <div className="panel-head"><div><h2>Recent activity</h2><p>A little progress adds up.</p></div><button className="icon-action" aria-label="More activity" onClick={() => setActiveNav("Activity")}><MoreHorizontal size={15} /></button></div>
                    <div className="activity-list">
                      <div className="activity-item"><span className="activity-marker"><Check size={13} /></span><span className="activity-copy"><strong>Foundation tasks completed</strong><small>Papertrail AI · 24 minutes ago</small></span></div>
                      <div className="activity-item"><span className="activity-marker"><WandSparkles size={13} /></span><span className="activity-copy"><strong>4 prompts generated</strong><small>Orbit Finance · Yesterday</small></span></div>
                      <div className="activity-item"><span className="activity-marker"><ShieldCheck size={13} /></span><span className="activity-copy"><strong>Architecture approved</strong><small>Studio Queue · 3 days ago</small></span></div>
                    </div>
                  </div>
                  <div className="next-card">
                    <div className="next-label">Your next move</div>
                    <h3>Keep the momentum. One task at a time.</h3>
                    <p>Pick up where you left off. Your next task is ready when its prerequisites are met.</p>
                    <button className="secondary-btn" onClick={() => { setActiveNav("Projects"); notify(`Continue ${currentProject?.name ?? "your project"} when you're ready.`); }}>Continue building <ArrowRight size={13} /></button>
                  </div>
                </div>
              </section>

              <h2 className="section-title">From plan to implementation</h2>
              <section className="prompt-grid">
                <div className="prompt-card"><div className="prompt-card-top"><span className="prompt-index">TASK / 003</span><span className="status">Ready to build</span></div><h3>Implement document upload validation</h3><p>Validate file type and size on the server, return clear errors, and keep uploaded documents private by default.</p><div className="tag-row"><span className="tag">API route</span><span className="tag">Validation</span><span className="tag">Security</span></div></div>
                <div className="prompt-card"><div className="prompt-card-top"><span className="prompt-index">TASK / 004</span><span className="status">Blocked by 003</span></div><h3>Extract text from uploaded PDFs</h3><p>Build the extraction service with bounded processing, useful failure states, and tests for malformed documents.</p><div className="tag-row"><span className="tag">Processing</span><span className="tag">PDF</span><span className="tag">Tests</span></div></div>
              </section>

              <section className="roadmap-panel">
                <div className="roadmap-heading"><div><div className="eyebrow"><GitBranch size={12} /> BUILD SEQUENCE</div><h2>One decision at a time.</h2><p>PromptForge organizes the work. You stay in control of implementation.</p></div><button className="text-link" onClick={() => notify("The full roadmap workspace is part of the next build phase.")}>Open roadmap <ArrowRight size={13} /></button></div>
                <div className="roadmap-list">
                  {roadmap.map((phase) => <div className={`roadmap-row ${phase.state}`} key={phase.number}><div className="roadmap-state">{phase.state === "complete" ? <Check size={13} /> : phase.state === "active" ? <span /> : <span className="lock-dot" />}</div><div className="roadmap-copy"><div className="roadmap-title">{phase.number} <strong>{phase.title}</strong></div><p>{phase.detail}</p></div><span className="roadmap-tasks">{phase.tasks} tasks</span><span className="roadmap-state-label">{phase.state === "complete" ? "Complete" : phase.state === "active" ? "In progress" : "Up next"}</span></div>)}
                </div>
              </section>
            </>
          ) : activeNav === "Projects" ? (
            <section className="panel">
              <div className="panel-head"><div><h2>All projects</h2><p>Select a project to continue its development plan.</p></div><span className="status">{projects.length} projects</span></div>
              <div className="project-list">
                {projects.map((project) => <button className="project-row" key={project.id} onClick={() => { setActiveProject(project.id); setActiveNav("Project detail"); }}><span className="project-icon"><FolderKanban size={17} /></span><span className="project-info"><strong>{project.name}</strong><small>{project.description}</small></span><span className="project-progress"><span className="project-progress-label"><span>Progress</span><strong>{project.progress}%</strong></span><span className="progress-track"><span className="progress-value" style={{ width: `${project.progress}%` }} /></span></span><ChevronRight size={15} /></button>)}
              </div>
            </section>
          ) : activeNav === "Requirements" ? (
            <section className="requirements-workspace">
              <div className="requirements-overview">
                <div>
                  <span className="detail-kicker">PROJECT / {String(currentProject?.id ?? 0).padStart(3, "0")} · REQUIREMENTS REGISTER</span>
                  <h2>{currentProject?.name ?? "Select a project"}</h2>
                  <p>Keep product intent specific, testable and separate from assumptions.</p>
                </div>
                <div className="requirements-count"><strong>{currentRequirements.length}</strong><span>recorded items</span></div>
              </div>

              <div className="requirements-toolbar">
                <div className="requirements-filters" aria-label="Filter requirements by category">
                  {["All", ...requirementCategories].map((category) => (
                    <button key={category} className={requirementFilter === category ? "active" : ""} onClick={() => setRequirementFilter(category)}>{category}</button>
                  ))}
                </div>
                <span className="requirements-filter-count">{visibleRequirements.length} shown</span>
              </div>

              {requirementFormOpen ? (
                <form className="requirement-editor" onSubmit={(event) => { event.preventDefault(); saveRequirement(); }}>
                  <div className="requirement-editor-heading">
                    <div><span className="detail-kicker">{editingRequirementId === null ? "NEW RECORD" : "EDIT RECORD"}</span><h3>{editingRequirementId === null ? "Add a requirement" : "Update requirement"}</h3></div>
                    <button type="button" className="editor-close" onClick={() => setRequirementFormOpen(false)} aria-label="Close editor">×</button>
                  </div>
                  <div className="requirement-form-grid">
                    <label className="requirement-field requirement-field-wide">Title<input autoFocus required maxLength={140} value={requirementDraft.title} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="A user can reset their password" /></label>
                    <label className="requirement-field">Category<select value={requirementDraft.category} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, category: event.target.value as RequirementCategory }))}>{requirementCategories.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field">Priority<select value={requirementDraft.priority} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, priority: event.target.value as RequirementPriority }))}>{requirementPriorities.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field">Review status<select value={requirementDraft.status} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, status: event.target.value as RequirementStatus }))}>{requirementStatuses.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field requirement-field-wide">Description<textarea required rows={3} maxLength={1200} value={requirementDraft.description} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, description: event.target.value }))} placeholder="Describe the expected outcome and who needs it." /></label>
                    <label className="requirement-field requirement-field-wide">Acceptance criteria<textarea rows={3} maxLength={1600} value={requirementDraft.acceptanceCriteria} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, acceptanceCriteria: event.target.value }))} placeholder="How will someone verify that this requirement is satisfied?" /></label>
                  </div>
                  <div className="requirement-editor-actions"><button type="button" className="secondary-btn" onClick={() => setRequirementFormOpen(false)}>Cancel</button><button type="submit" className="primary-btn">{editingRequirementId === null ? "Save requirement" : "Save changes"}</button></div>
                </form>
              ) : null}

              <div className="requirements-list">
                {visibleRequirements.length ? visibleRequirements.map((item, index) => (
                  <article className="requirement-record" key={item.id}>
                    <div className="requirement-record-index">{String(index + 1).padStart(2, "0")}</div>
                    <div className="requirement-record-body">
                      <div className="requirement-record-meta"><span className={"requirement-category category-" + item.category.toLowerCase().replaceAll(" ", "-")}>{item.category}</span><span className={"requirement-priority priority-" + item.priority.toLowerCase()}>{item.priority} priority</span></div>
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                      {item.acceptanceCriteria ? <div className="requirement-criteria"><span>ACCEPTANCE CRITERIA</span><p>{item.acceptanceCriteria}</p></div> : null}
                    </div>
                    <div className="requirement-record-controls">
                      <select aria-label={"Review status for " + item.title} value={item.status} onChange={(event) => updateRequirement(item.id, { status: event.target.value as RequirementStatus })}>{requirementStatuses.map((status) => <option key={status}>{status}</option>)}</select>
                      <div><button type="button" onClick={() => editRequirement(item)}>Edit</button><button type="button" className="remove-requirement" onClick={() => deleteRequirement(item.id)}>Remove</button></div>
                    </div>
                  </article>
                )) : (
                  <div className="requirements-empty">
                    <FileText size={23} />
                    <h3>{requirementFilter === "All" ? "No requirements yet." : "No " + requirementFilter.toLowerCase() + " items."}</h3>
                    <p>{requirementFilter === "All" ? "Start with one clear outcome the product must deliver. Add assumptions and unanswered questions separately." : "Try another category or add a new requirement."}</p>
                    {requirementFilter === "All" ? <button className="primary-btn" onClick={openNewRequirement}><Plus size={14} /> Add first requirement</button> : null}
                  </div>
                )}
              </div>
              <div className="requirements-footnote"><ShieldCheck size={15} /><span>Changes currently live in this browser session only. Persistent project storage is not connected yet.</span></div>
            </section>
          ) : activeNav === "Project detail" ? (
            <section className="project-detail">
              <div className="project-detail-top">
                <button className="text-link" onClick={() => setActiveNav("Projects")}><ArrowRight size={13} className="back-arrow" /> All projects</button>
                <span className="detail-preview-label">PROJECT WORKSPACE · PREVIEW</span>
              </div>
              <div className="project-detail-hero">
                <div className="project-detail-identity">
                  <span className="project-detail-mark"><FolderKanban size={22} /></span>
                  <div>
                    <div className="eyebrow">PROJECT / {String(currentProject?.id ?? 0).padStart(3, "0")}</div>
                    <h2>{currentProject?.name ?? "Your project"}</h2>
                    <p>{currentProject?.phase ?? "Project discovery"} <span>·</span> {currentProject?.updated ?? "No recent activity"}</p>
                  </div>
                </div>
                <span className="status">{currentProject?.progress === 100 ? "Complete" : currentProject?.progress ? "In progress" : "Not started"}</span>
              </div>

              <div className="project-detail-grid">
                <div className="project-detail-main">
                  <article className="detail-paper-card">
                    <div className="detail-card-heading"><div><span className="detail-kicker">01 / PROJECT BRIEF</span><h3>What you are building</h3></div><FileText size={17} /></div>
                    <p className="detail-brief">{currentProject?.description || "No project brief has been added yet."}</p>
                    <div className="detail-card-footer"><span>PROJECT CONTEXT</span><span>{currentProject?.source ? ({idea:"New idea",readme:"README / specification",github:"GitHub repository",files:"Project files"} as Record<string,string>)[currentProject.source] ?? "Project input" : "Existing project"}</span></div>
                  </article>

                  <article className="detail-paper-card">
                    <div className="detail-card-heading"><div><span className="detail-kicker">02 / BUILD STATUS</span><h3>Where things stand</h3></div><Activity size={17} /></div>
                    <div className="detail-progress-row"><strong>{currentProject?.progress ?? 0}%</strong><span>Recorded progress</span></div>
                    <div className="detail-progress-track"><span style={{width: `${currentProject?.progress ?? 0}%`}} /></div>
                    <p className="detail-muted">Progress shown here is illustrative workspace data. It will become evidence-backed when project tasks are connected.</p>
                  </article>

                  <article className="detail-paper-card">
                    <div className="detail-card-heading"><div><span className="detail-kicker">03 / NEXT IN THE WORKFLOW</span><h3>Move the project forward</h3></div><Compass size={17} /></div>
                    <div className="detail-next-steps">
                      <button onClick={() => setActiveNav("Requirements")}><span>01</span><div><strong>Clarify requirements</strong><small>Define users, capabilities, constraints and open questions.</small></div><ChevronRight size={15} /></button>
                      <button onClick={() => setActiveNav("Architecture")}><span>02</span><div><strong>Review architecture</strong><small>Choose a suitable system shape and approve key decisions.</small></div><ChevronRight size={15} /></button>
                      <button onClick={() => setActiveNav("Planning")}><span>03</span><div><strong>Prepare the build plan</strong><small>Break approved work into ordered, testable tasks.</small></div><ChevronRight size={15} /></button>
                    </div>
                  </article>
                </div>

                <aside className="project-detail-aside">
                  <article className="detail-aside-card">
                    <span className="detail-kicker">PROJECT NOTES</span>
                    <h3>Technical stack</h3>
                    <div className="detail-stack">{(currentProject?.stack ?? []).map((item) => <span key={item}>{item}</span>)}</div>
                    <p className="detail-muted">Stack choices can be reviewed and confirmed during architecture planning.</p>
                  </article>
                  <article className="detail-aside-card">
                    <span className="detail-kicker">SOURCE MATERIAL</span>
                    <h3>Project files</h3>
                    {currentProjectFiles.length ? <div className="project-file-list">{currentProjectFiles.map((file) => <button type="button" key={file.id} onClick={async () => { const { data, error } = await supabase.storage.from("project-assets").createSignedUrl(file.storage_path, 60); if (error || !data) notify(error?.message ?? "File could not be opened."); else window.open(data.signedUrl, "_blank", "noopener,noreferrer"); }}><FileText size={14} /><span>{file.file_name}</span><small>{(file.size_bytes / 1024).toFixed(0)} KB</small></button>)}</div> : <p className="detail-muted">No source files attached. Add a README, specification, or project document when creating a project.</p>}
                  </article>
                  <article className="detail-aside-card detail-boundary-card">
                    <ShieldCheck size={18} />
                    <h3>You stay in control.</h3>
                    <p>PromptForge prepares the plan and coding instructions. You run them in your chosen coding tool; no code is executed or deployed from this workspace.</p>
                  </article>
                </aside>
              </div>
            </section>
          ) : activeNav === "Prompt Studio" ? (
            <section className="prompt-grid">
              {["Project foundation", "Database schema", "Secure API endpoint", "Accessible interface"].map((title, index) => <article className="prompt-card" key={title}><div className="prompt-card-top"><span className="prompt-index">TEMPLATE / 0{index + 1}</span><FileCode2 size={15} color="var(--violet)" /></div><h3>{title}</h3><p>A reusable starting point for focused implementation tasks, with constraints and verification steps.</p><div className="tag-row"><span className="tag">Template preview</span></div></article>)}
            </section>
          ) : (
            <section className="section-workbench">
              <div className="section-workbench-heading">
                <div className="eyebrow">{activeSection?.eyebrow ?? "WORKSPACE"}</div>
                <h2>{activeSection?.title ?? activeNav}</h2>
                <p>{activeSection?.description ?? "Your workspace tools and preferences."}</p>
              </div>
              <div className="section-workbench-grid">
                {(activeSection?.items ?? []).map((item) => (
                  <article className="section-workbench-card" key={item.marker}>
                    <span className="section-card-marker">{item.marker}</span>
                    <h3>{item.title}</h3>
                    <p>{item.detail}</p>
                    <span className="section-card-foot">PLANNED WORKSPACE SURFACE</span>
                  </article>
                ))}
              </div>
              <div className="section-preview-note"><ShieldCheck size={16} /><span>This is a frontend design preview. These surfaces are being organized now; project data, AI workflows and persistence are not connected in this build.</span></div>
            </section>
          )}
        </main>
      </div>

      <Dialog open={modalOpen} onOpenChange={(open) => { setModalOpen(open); if (!open) setIntakeStep(1); }}>
        <DialogContent className="modal intake-modal">
          <DialogHeader>
            <span className="eyebrow" style={{ margin: 0 }}><Sparkles size={12} /> NEW PROJECT · STEP {intakeStep} OF 3</span>
            <div className="intake-progress" aria-label={`Step ${intakeStep} of 3`}><span style={{ width: `${intakeStep / 3 * 100}%` }} /></div>
            <DialogTitle id="new-project-title">{intakeStep === 1 ? "Start with what you have." : intakeStep === 2 ? "Add your project context." : "Review your project intake."}</DialogTitle>
            <DialogDescription>{intakeStep === 1 ? "Choose the best starting point. You can add more context in the next step." : intakeStep === 2 ? "Give PromptForge enough context to understand what you want to build." : "Check the details before creating your project workspace."}</DialogDescription>
          </DialogHeader>

          {intakeStep === 1 ? (
            <div className="source-options" role="radiogroup" aria-label="Project starting point">
              {[
                { id: "idea", icon: <Sparkles size={18} />, title: "A new idea", detail: "Start from a product idea or rough brief." },
                { id: "readme", icon: <FileText size={18} />, title: "README or specification", detail: "Paste existing documentation or requirements." },
                { id: "github", icon: <GitBranch size={18} />, title: "An existing GitHub project", detail: "Use a repository URL as project context." },
                { id: "files", icon: <FileCode2 size={18} />, title: "Project files", detail: "Select documents to include in your intake." }
              ].map((option) => <button type="button" key={option.id} role="radio" aria-checked={sourceType === option.id} className={`source-option ${sourceType === option.id ? "selected" : ""}`} onClick={() => setSourceType(option.id)}><span className="source-icon">{option.icon}</span><span><strong>{option.title}</strong><small>{option.detail}</small></span><span className="source-radio" /></button>)}
            </div>
          ) : null}

          {intakeStep === 2 ? (
            <div className="intake-fields">
              <div><label htmlFor="project-name">Project name</label><input id="project-name" autoFocus maxLength={80} placeholder="e.g. A marketplace for local makers" value={projectName} onChange={(event) => setProjectName(event.target.value)} /></div>
              {sourceType === "github" ? <div><label htmlFor="github-url">GitHub repository URL</label><input id="github-url" type="url" placeholder="https://github.com/owner/repository" value={githubUrl} onChange={(event) => setGithubUrl(event.target.value)} /><small className="field-hint">Repository access and analysis are not connected in this preview.</small></div> : null}
              {sourceType === "files" ? <div><label htmlFor="project-files">Select project documents</label><input id="project-files" type="file" multiple accept=".md,.txt,.pdf,.docx,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py" onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))} /><small className="field-hint">Files are uploaded to private project storage (25 MB per file). Content extraction comes next.</small>{selectedFiles.length ? <div className="selected-files">{selectedFiles.map((file) => <span key={`${file.name}-${file.size}`}>{file.name} · {(file.size / 1024).toFixed(0)} KB</span>)}</div> : null}</div> : null}
              <div><label htmlFor="project-description">{sourceType === "readme" ? "Paste your README or specification" : "What are you building?"} <span className="optional-label">(optional)</span></label><textarea id="project-description" rows={5} maxLength={12000} placeholder={sourceType === "readme" ? "Paste your README, product requirements, or technical specification…" : "Describe the problem, intended users, and what the product should do…"} value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} /><small className="field-hint">{projectDescription.length.toLocaleString()} / 12,000 characters</small></div>
            </div>
          ) : null}

          {intakeStep === 3 ? (
            <div className="intake-review">
              <div className="review-row"><span>Starting point</span><strong>{({ idea: "New idea", readme: "README / specification", github: "GitHub repository", files: "Project files" } as Record<string, string>)[sourceType]}</strong></div>
              <div className="review-row"><span>Project name</span><strong>{projectName.trim()}</strong></div>
              {githubUrl ? <div className="review-row"><span>Repository</span><strong className="review-value">{githubUrl}</strong></div> : null}
              {selectedFiles.length ? <div className="review-row"><span>Selected files</span><strong>{selectedFiles.length} file(s) selected</strong></div> : null}
              <div className="review-description"><span>Project context</span><p>{projectDescription.trim() || "No additional context supplied."}</p></div>
              <div className="preview-notice"><ShieldCheck size={16} /><span>This creates a local preview workspace only. No AI analysis, file upload, or GitHub access will run yet.</span></div>
            </div>
          ) : null}

          <div className="modal-actions intake-actions">
            {intakeStep > 1 ? <Button variant="secondary" onClick={() => setIntakeStep((step) => step - 1)}>Back</Button> : <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>}
            {intakeStep < 3 ? <Button variant="primary" disabled={intakeStep === 2 && (!projectName.trim() || (sourceType === "github" && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(githubUrl.trim())))} onClick={() => setIntakeStep((step) => step + 1)}>Continue <ArrowRight size={13} /></Button> : <Button variant="primary" onClick={createProject}>Create workspace <Check size={14} /></Button>}
          </div>
        </DialogContent>
      </Dialog>

      {toast ? <div role="status" aria-live="polite" className="toast">{toast}</div> : null}
    </div>
  );
}
