"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Activity, ArrowRight, ArrowUpRight, Bell, BookOpen,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3,
  Command, Compass, FileCode2, FileText, FolderKanban, GitBranch,
  Layers3, LayoutDashboard, LifeBuoy, ListChecks, Menu, MoreHorizontal,
  Plus, Search, Settings2, ShieldCheck, Sparkles, WandSparkles, Zap
} from "lucide-react";

type Project = {
  id: number;
  name: string;
  description: string;
  stack: string[];
  progress: number;
  phase: string;
  updated: string;
  source?: string;
};

const initialProjects: Project[] = [
  { id: 1, name: "Papertrail AI", description: "A calm workspace for reading, understanding and discussing long documents.", stack: ["Next.js", "Supabase", "AI"], progress: 68, phase: "AI summarization", updated: "Updated 24 min ago" },
  { id: 2, name: "Orbit Finance", description: "Personal finance tools that turn scattered transactions into clear decisions.", stack: ["React", "FastAPI", "Postgres"], progress: 34, phase: "Core dashboard", updated: "Updated yesterday" },
  { id: 3, name: "Studio Queue", description: "A lightweight booking and client workflow for independent creative studios.", stack: ["Next.js", "Stripe"], progress: 12, phase: "Project foundation", updated: "Updated 3 days ago" }
];

const navItems = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "My projects", icon: FolderKanban, count: "3" },
  { label: "Prompt library", icon: FileCode2 },
  { label: "Activity", icon: Activity }
];

const roadmap = [
  { number: "01", title: "Project foundation", detail: "App shell, tooling and environment", state: "complete", tasks: "4 / 4" },
  { number: "02", title: "Authentication & data", detail: "Accounts, schema and access rules", state: "complete", tasks: "6 / 6" },
  { number: "03", title: "Core product experience", detail: "Document workspace and interactions", state: "active", tasks: "3 / 7" },
  { number: "04", title: "AI summarization", detail: "Provider integration and structured output", state: "locked", tasks: "0 / 5" }
];

export default function WorkspacePage() {
  const [projects, setProjects] = useState(initialProjects);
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
  const [activeProject, setActiveProject] = useState("Papertrail AI");

  const currentProject = useMemo(() => projects.find((project) => project.name === activeProject) ?? projects[0], [projects, activeProject]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function createProject() {
    const name = projectName.trim();
    if (!name) return;
    const nextProject: Project = {
      id: Date.now(),
      name,
      description: [projectDescription.trim() || "A new idea, ready to become a well-planned build.", githubUrl.trim() ? `GitHub: ${githubUrl.trim()}` : "", selectedFiles.length ? `Selected files: ${selectedFiles.map((file) => file.name).join(", ")}` : ""].filter(Boolean).join("\n\n"),
      stack: ["Not decided"],
      progress: 0,
      phase: "Project discovery",
      updated: "Created just now",
      source: sourceType
    };
    setProjects((current) => [nextProject, ...current]);
    setActiveProject(name);
    setProjectName("");
    setProjectDescription("");
    setGithubUrl("");
    setSelectedFiles([]);
    setIntakeStep(1);
    setSourceType("idea");
    setModalOpen(false);
    setActiveNav("My projects");
    notify("Project workspace created.");
  }

  const isOverview = activeNav === "Overview";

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

        <div className="nav-label">Workspace</div>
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
        <div className="nav-label">Resources</div>
        <nav className="nav-list" aria-label="Resources">
          <button className="nav-item" onClick={() => notify("Documentation is coming with the first release.")}><BookOpen size={16} /><span>Documentation</span><ArrowUpRight size={12} style={{ marginLeft: "auto" }} /></button>
          <button className="nav-item" onClick={() => notify("Help center is being prepared.")}><LifeBuoy size={16} /><span>Help & support</span></button>
          <button className="nav-item" onClick={() => notify("Settings will be available after account setup.")}><Settings2 size={16} /><span>Settings</span></button>
        </nav>

        <div className="sidebar-spacer" />
        <div className="usage-card">
          <div className="usage-top"><span>Planning credits</span><strong>34 / 100</strong></div>
          <div className="usage-track"><div className="usage-fill" /></div>
          <div className="usage-note">Your monthly allowance</div>
        </div>
        <div className="profile-row">
          <div className="profile-avatar">VI</div>
          <div className="profile-copy"><strong>Workspace owner</strong><small>Free plan · Preview</small></div>
          <MoreHorizontal size={17} color="var(--subtle)" />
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
              <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DEVELOPMENT, WITH DIRECTION <span className="preview-badge">PREVIEW · SAMPLE DATA</span></div>
              <h1>{isOverview ? "Your workspace, in focus." : activeNav}</h1>
              <p>{isOverview ? "This visual preview uses sample projects and metrics. Your real workspace will appear here once project storage is connected." : activeNav === "My projects" ? "Every idea, organized into a path you can actually build." : activeNav === "Prompt library" ? "Reusable instructions for more consistent AI-assisted development." : "A running history of the decisions and progress across your workspace."}</p>
            </div>
            <Button variant="primary" onClick={() => setModalOpen(true)}><Plus size={15} strokeWidth={2.5} /> New project</Button>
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
                  <div className="panel-head"><div><h2>Projects in motion</h2><p>Your latest work, with the next step always in view.</p></div><button className="text-link" onClick={() => setActiveNav("My projects")}>All projects <ArrowRight size={13} /></button></div>
                  <div className="project-list">
                    {projects.slice(0, 4).map((project, index) => (
                      <button className="project-row" key={project.id} onClick={() => { setActiveProject(project.name); notify(`Opened ${project.name} workspace.`); }}>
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
                    <button className="secondary-btn" onClick={() => { setActiveNav("My projects"); notify(`Continue ${currentProject?.name ?? "your project"} when you're ready.`); }}>Continue building <ArrowRight size={13} /></button>
                  </div>
                </div>
              </section>

              <h2 className="section-title">A peek inside your plan</h2>
              <section className="prompt-grid">
                <div className="prompt-card"><div className="prompt-card-top"><span className="prompt-index">TASK / 003</span><span className="status">Ready to build</span></div><h3>Implement document upload validation</h3><p>Validate file type and size on the server, return clear errors, and keep uploaded documents private by default.</p><div className="tag-row"><span className="tag">API route</span><span className="tag">Validation</span><span className="tag">Security</span></div></div>
                <div className="prompt-card"><div className="prompt-card-top"><span className="prompt-index">TASK / 004</span><span className="status">Blocked by 003</span></div><h3>Extract text from uploaded PDFs</h3><p>Build the extraction service with bounded processing, useful failure states, and tests for malformed documents.</p><div className="tag-row"><span className="tag">Processing</span><span className="tag">PDF</span><span className="tag">Tests</span></div></div>
              </section>

              <section className="roadmap-panel">
                <div className="roadmap-heading"><div><div className="eyebrow"><GitBranch size={12} /> BUILD SEQUENCE</div><h2>One clear step after another.</h2><p>A quick look at how a project moves from setup to shipped software.</p></div><button className="text-link" onClick={() => notify("The full roadmap workspace is part of the next build phase.")}>Open roadmap <ArrowRight size={13} /></button></div>
                <div className="roadmap-list">
                  {roadmap.map((phase) => <div className={`roadmap-row ${phase.state}`} key={phase.number}><div className="roadmap-state">{phase.state === "complete" ? <Check size={13} /> : phase.state === "active" ? <span /> : <span className="lock-dot" />}</div><div className="roadmap-copy"><div className="roadmap-title">{phase.number} <strong>{phase.title}</strong></div><p>{phase.detail}</p></div><span className="roadmap-tasks">{phase.tasks} tasks</span><span className="roadmap-state-label">{phase.state === "complete" ? "Complete" : phase.state === "active" ? "In progress" : "Up next"}</span></div>)}
                </div>
              </section>
            </>
          ) : activeNav === "My projects" ? (
            <section className="panel">
              <div className="panel-head"><div><h2>All projects</h2><p>Select a project to continue its development plan.</p></div><span className="status">{projects.length} projects</span></div>
              <div className="project-list">
                {projects.map((project) => <button className="project-row" key={project.id} onClick={() => { setActiveProject(project.name); notify(`Selected ${project.name}. Project detail view is the next build milestone.`); }}><span className="project-icon"><FolderKanban size={17} /></span><span className="project-info"><strong>{project.name}</strong><small>{project.description}</small></span><span className="project-progress"><span className="project-progress-label"><span>Progress</span><strong>{project.progress}%</strong></span><span className="progress-track"><span className="progress-value" style={{ width: `${project.progress}%` }} /></span></span><ChevronRight size={15} /></button>)}
              </div>
            </section>
          ) : activeNav === "Prompt library" ? (
            <section className="prompt-grid">
              {["Project foundation", "Database schema", "Secure API endpoint", "Accessible interface"].map((title, index) => <article className="prompt-card" key={title}><div className="prompt-card-top"><span className="prompt-index">TEMPLATE / 0{index + 1}</span><FileCode2 size={15} color="var(--violet)" /></div><h3>{title}</h3><p>A reusable starting point for focused implementation tasks, with constraints and verification steps.</p><div className="tag-row"><span className="tag">Template preview</span></div></article>)}
            </section>
          ) : (
            <section className="panel"><div className="panel-head"><div><h2>Workspace activity</h2><p>Your implementation history will appear here.</p></div></div><div className="activity-list"><div className="activity-item"><span className="activity-marker"><CheckCircle2 size={13} /></span><span className="activity-copy"><strong>Project foundation reviewed</strong><small>Papertrail AI · Today</small></span></div><div className="activity-item"><span className="activity-marker"><Clock3 size={13} /></span><span className="activity-copy"><strong>Next task awaiting implementation</strong><small>Orbit Finance · Yesterday</small></span></div></div></section>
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
              {sourceType === "files" ? <div><label htmlFor="project-files">Select project documents</label><input id="project-files" type="file" multiple accept=".md,.txt,.pdf,.docx,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py" onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))} /><small className="field-hint">Files are selected in your browser only. They are not uploaded or processed yet.</small>{selectedFiles.length ? <div className="selected-files">{selectedFiles.map((file) => <span key={`${file.name}-${file.size}`}>{file.name} · {(file.size / 1024).toFixed(0)} KB</span>)}</div> : null}</div> : null}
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
