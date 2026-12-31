"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { WorkflowPanel } from "@/components/workspace/WorkflowPanel";
import { ConsultationPanel } from "@/components/workspace/ConsultationPanel";
import { ProjectJourney } from "@/components/workspace/ProjectJourney";
import { deriveProjectJourneyState, hasMatchingAnalysisSource } from "@/lib/project-journey";
import { AccountPanel } from "@/components/workspace/AccountPanel";
import { BillingPanel } from "@/components/workspace/BillingPanel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Activity, ArrowRight, MessageSquareText,
  Check, ChevronDown, ChevronRight, CircleHelp,
  Command, Compass, FileCode2, FileText, FolderKanban, GitBranch,
  Layers3, LayoutDashboard, LifeBuoy, ListChecks, LogOut, Menu, MoreHorizontal, CreditCard,
  Plus, Search, Settings2, ShieldCheck, Sparkles, Trash2, WandSparkles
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
type ProjectJourneyState = ReturnType<typeof deriveProjectJourneyState>;

type Project = {
  id: string;
  name: string;
  description: string;
  stack: string[];
  progress: number;
  phase: string;
  updated: string;
  source?: string;
  archived_at?: string | null;
  context_version?: number;
};

const navItems = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Projects", icon: FolderKanban, count: true },
  { label: "Trash", icon: Trash2 },
  { label: "Consultation", displayLabel: "Define product", icon: MessageSquareText },
  { label: "Planning", displayLabel: "Build plan", icon: Compass },
  { label: "Tasks & Progress", displayLabel: "Build & track", icon: ListChecks },
  { label: "Activity", displayLabel: "Project history", icon: Activity }
];



async function uploadProjectFile(projectId: string, file: File): Promise<string | null> {
  const supabase = createClient();
  let storagePath: string | null = null;
  let uploadCompleted = false;
  let finalizeStarted = false;
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return "Your session expired. Sign in again.";
    const sessionResponse = await fetch(`/api/projects/${projectId}/files/upload-session`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, sizeBytes: file.size }),
    });
    const session = await sessionResponse.json().catch(() => null);
    if (!sessionResponse.ok) return session?.error ?? "A secure upload session could not be created.";
    storagePath = session.storagePath;
    const { error: uploadError } = await supabase.storage.from("project-assets")
      .upload(storagePath!, file, { upsert: false, contentType: session.mimeType });
    if (uploadError) {
      await fetch(`/api/projects/${projectId}/files/upload-session`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storagePath }),
      }).catch(() => undefined);
      return uploadError.message;
    }
    uploadCompleted = true;
    finalizeStarted = true;
    const response = await fetch(`/api/projects/${projectId}/files`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath, fileName: file.name, mimeType: session.mimeType, sizeBytes: file.size }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) return payload?.error ?? "The source file could not be recorded.";
    storagePath = null;
    return null;
  } catch {
    // Once finalization has been sent, its outcome is ambiguous after a network failure.
    // Keep the object so a committed DB row is never left pointing at a deleted file.
    if (storagePath && !uploadCompleted && !finalizeStarted) {
      await fetch(`/api/projects/${projectId}/files/upload-session`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storagePath }),
      }).catch(() => undefined);
    }
    return "The upload could not complete. Check your connection and refresh the file list before retrying.";
  }
}

export default function WorkspacePage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [workspaceStats, setWorkspaceStats] = useState({ totalTasks: 0, completedTasks: 0, prompts: 0, requirements: 0 });
  const [recentActivity, setRecentActivity] = useState<Array<{ id: string; summary: string; created_at: string; project_id: string }>>([]);
  const [nextTasks, setNextTasks] = useState<Array<{ id: string; title: string; description: string; phase: string; status: string; project_id: string }>>([]);
  const [stageStatus, setStageStatus] = useState<Record<string, boolean>>({});
  const [journeyByProject, setJourneyByProject] = useState<Record<string, ProjectJourneyState>>({});
  const [activeNav, setActiveNav] = useState("Overview");
  const [modalOpen, setModalOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [intakeStep, setIntakeStep] = useState(1);
  const [sourceType, setSourceType] = useState("idea");
  const [githubUrl, setGithubUrl] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [activeProject, setActiveProject] = useState("");
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectPickerQuery, setProjectPickerQuery] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [dataLoading, setDataLoading] = useState(true);
  const [requirementsByProject, setRequirementsByProject] = useState<Record<string, Requirement[]>>({});
  const [projectFilesByProject, setProjectFilesByProject] = useState<Record<string, ProjectFile[]>>({});
  const [requirementFilter, setRequirementFilter] = useState("All");
  const [requirementFormOpen, setRequirementFormOpen] = useState(false);
  const [requirementProjectId, setRequirementProjectId] = useState<string | null>(null);
  const [savingRequirement, setSavingRequirement] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [failedUploadsByProject, setFailedUploadsByProject] = useState<Record<string, Array<{ file: File; error: string }>>>({});
  const [retryingUploads, setRetryingUploads] = useState(false);
  const [uploadingAdditionalFiles, setUploadingAdditionalFiles] = useState(false);
  const [projectEditOpen, setProjectEditOpen] = useState(false);
  const [projectEditDraft, setProjectEditDraft] = useState({ name: "", description: "" });
  const [projectActionBusy, setProjectActionBusy] = useState(false);
  const [editingRequirementId, setEditingRequirementId] = useState<string | null>(null);
  const [requirementDraft, setRequirementDraft] = useState<Omit<Requirement, "id">>({ title: "", description: "", category: "Functional", priority: "Must", status: "Draft", acceptanceCriteria: "" });
  const currentProject = useMemo(() => projects.find((project) => project.id === activeProject), [projects, activeProject]);

  const notify = useCallback((message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); }, []);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const target = event.target as HTMLElement | null;
        if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")) return;
        event.preventDefault();
        setCommandPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      const [{ data: { user } }, { data, error }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("projects").select("*").order("updated_at", { ascending: false })
      ]);
      if (cancelled) return;
      if (error) {
        notify("Projects could not be loaded. Refresh the workspace to retry.");
        setDataLoading(false);
        return;
      }
      setUserEmail(user?.email ?? "");
      const rows = (data ?? []).map((row) => ({ id: row.id, name: row.name, description: row.description ?? "", stack: row.stack ?? [], progress: row.progress ?? 0, phase: row.phase ?? "Project discovery", updated: new Date(row.updated_at).toLocaleDateString(), source: row.source, archived_at: row.archived_at ?? null, context_version: row.context_version ?? 1 })) as Project[];
      setProjects(rows);
      setActiveProject((current) => rows.some((project) => project.id === current && !project.archived_at) ? current : rows.find((project) => !project.archived_at)?.id ?? "");
      const projectIds = rows.filter((project) => !project.archived_at).map((project) => project.id);
      if (projectIds.length) {
        const [taskResult, activityResult, requirementResult, analysisResult, consultationResult, blueprintResult] = await Promise.all([
          supabase.from("project_tasks").select("id, title, description, phase, status, prompt, project_id, context_version").in("project_id", projectIds),
          supabase.from("project_activity").select("id, summary, created_at, project_id").in("project_id", projectIds).order("created_at", { ascending: false }).limit(5),
          supabase.from("requirements").select("id").in("project_id", projectIds),
          supabase.from("project_analyses").select("project_id, kind, approved_at, version, source_version, source_blueprint_id, context_version").in("project_id", projectIds).order("version", { ascending: false }),
          supabase.from("project_consultation_turns").select("id,project_id,context_version,status,turn_number").in("project_id", projectIds).order("turn_number", { ascending: false }),
          supabase.from("project_blueprints").select("project_id, context_version, consultation_turn_id, approved_at").in("project_id", projectIds),
        ]);
        if (taskResult.error || activityResult.error || requirementResult.error || analysisResult.error || consultationResult.error || blueprintResult.error) {
          notify("Project progress could not be loaded. Refresh the workspace to retry.");
          setDataLoading(false);
          return;
        }
        const taskRows = taskResult.data ?? [];
        const journey: Record<string, ProjectJourneyState> = {};
        const contextVersionByProject = new Map(rows.map((project) => [project.id, project.context_version ?? 1]));
        for (const projectId of projectIds) {
          journey[projectId] = deriveProjectJourneyState({
            projectId,
            contextVersion: contextVersionByProject.get(projectId) ?? 1,
            turns: consultationResult.data ?? [],
            blueprints: blueprintResult.data ?? [],
            analyses: analysisResult.data ?? [],
            tasks: taskRows,
          });
        }
        setJourneyByProject(journey);
        setWorkspaceStats({ totalTasks: taskRows.length, completedTasks: taskRows.filter((task) => task.status === "completed").length, prompts: taskRows.filter((task) => Boolean(task.prompt)).length, requirements: requirementResult.data?.length ?? 0 });
        setNextTasks(taskRows.filter((task) => task.status !== "completed").slice(0, 3) as Array<{ id: string; title: string; description: string; phase: string; status: string; project_id: string }>);
        setRecentActivity((activityResult.data ?? []) as Array<{ id: string; summary: string; created_at: string; project_id: string }>);
        const stageMap: Record<string, boolean> = {};
        const discoveryByProject = new Map<string, (typeof analysisResult.data)[number]>();
        const contextVersions = new Map(rows.map((project) => [project.id, project.context_version ?? 1]));
        for (const item of analysisResult.data ?? []) if (item.kind === "discovery" && !discoveryByProject.has(item.project_id)) discoveryByProject.set(item.project_id, item);
        for (const item of analysisResult.data ?? []) {
          const key = `${item.project_id}:${item.kind}`;
          if (key in stageMap) continue;
          const discovery = discoveryByProject.get(item.project_id);
          stageMap[key] = item.context_version === contextVersions.get(item.project_id) && (item.kind === "roadmap" || Boolean(item.approved_at) && (item.kind !== "architecture" || hasMatchingAnalysisSource(item, discovery)));
        }
        setStageStatus(stageMap);
      } else {
        setWorkspaceStats({ totalTasks: 0, completedTasks: 0, prompts: 0, requirements: 0 });
        setRecentActivity([]); setNextTasks([]); setStageStatus({}); setJourneyByProject({});
      }
      setDataLoading(false);
    }
    void load(); return () => { cancelled = true; };
  }, [supabase, notify]);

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
  }, [activeProject, supabase, notify]);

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
  }, [activeProject, supabase, notify]);

  async function createProject() {
    if (creatingProject) return;
    const name = projectName.trim();
    const description = projectDescription.trim();
    if (!name || description.length < 30) return;
    setCreatingProject(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { notify("Your session expired. Sign in again."); return; }
      const { data, error } = await supabase.from("projects").insert({
        owner_id: user.id, name,
        description,
        source: sourceType, github_url: githubUrl.trim() || null, stack: [], progress: 0, phase: "Project discovery",
      }).select("*").single();
      if (error || !data) { notify(error?.message ?? "Project could not be created."); return; }

      await supabase.from("project_activity").insert({ project_id: data.id, owner_id: user.id, event_type: "project_created", summary: "Project workspace created", details: { name: data.name } });
      const failures: Array<{ file: File; error: string }> = [];
      let uploaded = 0;
      for (const file of selectedFiles) {
        const error = await uploadProjectFile(data.id, file);
        if (error) failures.push({ file, error });
        else uploaded++;
      }
      const project: Project = {
        id: data.id, name: data.name, description: data.description, stack: data.stack ?? [],
        progress: data.progress ?? 0, phase: data.phase ?? "Project discovery", updated: "Created just now",
        source: data.source, archived_at: data.archived_at ?? null,
      };
      setProjects((current) => [project, ...current]);
      setActiveProject(data.id);
      setProjectName(""); setProjectDescription(""); setGithubUrl(""); setSelectedFiles([]);
      setIntakeStep(1); setSourceType("idea"); setModalOpen(false); setActiveNav("Project detail");
      setFailedUploadsByProject((current) => ({ ...current, [data.id]: failures }));
      void refreshOverview();
      notify(failures.length ? `Project created. ${uploaded} file(s) uploaded; ${failures.length} need attention and can be retried.` : uploaded ? "Project created and source files uploaded." : "Project workspace created.");
    } finally {
      setCreatingProject(false);
    }
  }

  async function retryFailedUploads() {
    if (!currentProject || retryingUploads) return;
    const projectFailures = failedUploadsByProject[currentProject.id] ?? [];
    if (!projectFailures.length) return;
    setRetryingUploads(true);
    try {
      const remaining: Array<{ file: File; error: string }> = [];
      let uploaded = 0;
      for (const item of projectFailures) {
        const error = await uploadProjectFile(currentProject.id, item.file);
        if (error) remaining.push({ file: item.file, error });
        else uploaded++;
      }
      setFailedUploadsByProject((current) => ({ ...current, [currentProject.id]: remaining }));
      const { data } = await supabase.from("project_files").select("id, storage_path, file_name, mime_type, size_bytes").eq("project_id", currentProject.id).order("created_at", { ascending: false });
      setProjectFilesByProject((current) => ({ ...current, [currentProject.id]: (data ?? []) as ProjectFile[] }));
      void refreshOverview();
      notify(remaining.length ? `${uploaded} file(s) uploaded; ${remaining.length} still need attention.` : "All source files uploaded successfully.");
    } finally {
      setRetryingUploads(false);
    }
  }

  function selectProject(projectId: string) {
    setRequirementFormOpen(false);
    setRequirementProjectId(null);
    setEditingRequirementId(null);
    setActiveProject(projectId);
  }

  async function addSourceFiles(files: File[]) {
    if (!currentProject || uploadingAdditionalFiles || !files.length) return;
    setUploadingAdditionalFiles(true);
    try {
      const failures: Array<{ file: File; error: string }> = [];
      let uploaded = 0;
      for (const file of files) {
        const error = await uploadProjectFile(currentProject.id, file);
        if (error) failures.push({ file, error }); else uploaded++;
      }
      if (failures.length) {
        setFailedUploadsByProject((current) => ({ ...current, [currentProject.id]: [...(current[currentProject.id] ?? []), ...failures] }));
      }
      const { data } = await supabase.from("project_files").select("id, storage_path, file_name, mime_type, size_bytes").eq("project_id", currentProject.id).order("created_at", { ascending: false });
      setProjectFilesByProject((current) => ({ ...current, [currentProject.id]: (data ?? []) as ProjectFile[] }));
      void refreshOverview();
      notify(failures.length ? `${uploaded} file(s) uploaded; ${failures.length} need attention.` : `${uploaded} source file(s) added.`);
    } finally { setUploadingAdditionalFiles(false); }
  }

  async function removeSourceFile(file: ProjectFile) {
    if (!currentProject || projectActionBusy) return;
    if (!window.confirm(`Remove “${file.file_name}” from this project?`)) return;
    setProjectActionBusy(true);
    try {
      const response = await fetch(`/api/projects/${currentProject.id}/files/${file.id}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Source file could not be removed.");
      setProjectFilesByProject((current) => ({ ...current, [currentProject.id]: (current[currentProject.id] ?? []).filter((item) => item.id !== file.id) }));
      void refreshOverview();
      notify("Source file removed.");
    } catch (error) { notify(error instanceof Error ? error.message : "Source file could not be removed."); }
    finally { setProjectActionBusy(false); }
  }

  const refreshOverview = useCallback(async () => {
    const { data: projectRows, error: projectError } = await supabase.from("projects").select("*").order("updated_at", { ascending: false });
    if (projectError) { notify("Workspace overview could not be refreshed."); return; }
    const rows = (projectRows ?? []).map((row) => ({ id: row.id, name: row.name, description: row.description ?? "", stack: row.stack ?? [], progress: row.progress ?? 0, phase: row.phase ?? "Project discovery", updated: new Date(row.updated_at).toLocaleDateString(), source: row.source, archived_at: row.archived_at ?? null, context_version: row.context_version ?? 1 })) as Project[];
    setProjects(rows);
    setActiveProject((current) => rows.some((project) => project.id === current && !project.archived_at) ? current : rows.find((project) => !project.archived_at)?.id ?? "");
    const ids = rows.filter((project) => !project.archived_at).map((project) => project.id);
    if (!ids.length) {
      setWorkspaceStats({ totalTasks: 0, completedTasks: 0, prompts: 0, requirements: 0 });
      setRequirementsByProject({});
      setRecentActivity([]); setNextTasks([]); setStageStatus({}); setJourneyByProject({}); return;
    }
    const [taskResult, activityResult, requirementResult, analysisResult, consultationResult, blueprintResult] = await Promise.all([
      supabase.from("project_tasks").select("id, title, description, phase, status, prompt, project_id, context_version").in("project_id", ids),
      supabase.from("project_activity").select("id, summary, created_at, project_id").in("project_id", ids).order("created_at", { ascending: false }).limit(5),
      supabase.from("requirements").select("*").in("project_id", ids),
      supabase.from("project_analyses").select("project_id, kind, approved_at, version, source_version, context_version").in("project_id", ids).order("version", { ascending: false }),
      supabase.from("project_consultation_turns").select("id,project_id,context_version,status,turn_number").in("project_id", ids).order("turn_number", { ascending: false }),
      supabase.from("project_blueprints").select("project_id, context_version, consultation_turn_id, approved_at").in("project_id", ids),
    ]);
    if (taskResult.error || activityResult.error || requirementResult.error || analysisResult.error || consultationResult.error || blueprintResult.error) { notify("Some workspace overview metrics could not be refreshed."); return; }
    const tasks = taskResult.data ?? [];
    const journey: Record<string, ProjectJourneyState> = {};
    const contextVersionByProject = new Map(rows.map((project) => [project.id, project.context_version ?? 1]));
    for (const projectId of ids) {
      journey[projectId] = deriveProjectJourneyState({
        projectId,
        contextVersion: contextVersionByProject.get(projectId) ?? 1,
        turns: consultationResult.data ?? [],
        blueprints: blueprintResult.data ?? [],
        analyses: analysisResult.data ?? [],
        tasks,
      });
    }
    setJourneyByProject(journey);
    setWorkspaceStats({ totalTasks: tasks.length, completedTasks: tasks.filter((task) => task.status === "completed").length, prompts: tasks.filter((task) => Boolean(task.prompt)).length, requirements: requirementResult.data?.length ?? 0 });
    const groupedRequirements: Record<string, Requirement[]> = {};
    for (const row of requirementResult.data ?? []) {
      (groupedRequirements[row.project_id] ??= []).push({ id: row.id, title: row.title, description: row.description ?? "", category: row.category, priority: row.priority, status: row.status, acceptanceCriteria: row.acceptance_criteria ?? "" });
    }
    setRequirementsByProject(groupedRequirements);
    setNextTasks(tasks.filter((task) => task.status !== "completed").slice(0, 3) as Array<{ id: string; title: string; description: string; phase: string; status: string; project_id: string }>);
    setRecentActivity((activityResult.data ?? []) as Array<{ id: string; summary: string; created_at: string; project_id: string }>);
    const stages: Record<string, boolean> = {};
    const discoveryByProject = new Map<string, (typeof analysisResult.data)[number]>();
    const contextVersions = new Map(rows.map((project) => [project.id, project.context_version ?? 1]));
    for (const item of analysisResult.data ?? []) if (item.kind === "discovery" && !discoveryByProject.has(item.project_id)) discoveryByProject.set(item.project_id, item);
    for (const item of analysisResult.data ?? []) {
      const key = `${item.project_id}:${item.kind}`;
      if (key in stages) continue;
      const discovery = discoveryByProject.get(item.project_id);
      stages[key] = item.context_version === contextVersions.get(item.project_id) && (item.kind === "roadmap" || Boolean(item.approved_at) && (item.kind !== "architecture" || hasMatchingAnalysisSource(item, discovery)));
    }
    setStageStatus(stages);
  }, [notify, supabase]);

  function openProjectEditor() {
    if (!currentProject) return;
    setProjectEditDraft({ name: currentProject.name, description: currentProject.description });
    setProjectEditOpen(true);
  }

  async function saveProjectDetails() {
    if (!currentProject || projectActionBusy || !projectEditDraft.name.trim()) return;
    setProjectActionBusy(true);
    try {
      const response = await fetch(`/api/projects/${currentProject.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: projectEditDraft.name.trim(), description: projectEditDraft.description }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Project details could not be saved.");
      setProjects((current) => current.map((project) => project.id === currentProject.id ? { ...project, name: payload.project.name, description: payload.project.description, updated: new Date(payload.project.updated_at).toLocaleDateString() } : project));
      setProjectEditOpen(false); void refreshOverview(); notify("Project details saved.");
    } catch (error) { notify(error instanceof Error ? error.message : "Project details could not be saved."); }
    finally { setProjectActionBusy(false); }
  }

  async function archiveProjectById(projectId: string, projectName: string) {
    if (projectActionBusy || !window.confirm(`Move “${projectName}” to Trash? You can restore it later. Nothing will be permanently deleted.`)) return;
    setProjectActionBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: true }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Project could not be moved to Trash.");
      setProjects((current) => current.map((project) => project.id === projectId ? { ...project, archived_at: payload.project.archived_at } : project));
      if (activeProject === projectId) {
        const next = projects.find((project) => project.id !== projectId && !project.archived_at);
        setActiveProject(next?.id ?? "");
        setActiveNav("Projects");
      }
      void refreshOverview();
      notify(`“${projectName}” moved to Trash. You can restore it from the Projects page.`);
    } catch (error) { notify(error instanceof Error ? error.message : "Project could not be moved to Trash."); }
    finally { setProjectActionBusy(false); }
  }

  async function archiveProject() {
    if (!currentProject) return;
    await archiveProjectById(currentProject.id, currentProject.name);
  }

  async function restoreProject(projectId: string) {
    if (projectActionBusy) return;
    setProjectActionBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: false }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Project could not be restored.");
      setProjects((current) => current.map((project) => project.id === projectId ? { ...project, archived_at: null } : project));
      void refreshOverview(); notify("Project restored.");
    } catch (error) { notify(error instanceof Error ? error.message : "Project could not be restored."); }
    finally { setProjectActionBusy(false); }
  }

  async function deleteProjectById(projectId: string, projectName: string) {
    if (projectActionBusy || !window.confirm(`Permanently delete “${projectName}” and its PromptForge data and uploaded files? This cannot be undone. Your connected GitHub repository will not be changed.`)) return;
    const confirmation = window.prompt(`To permanently delete this project, type its name exactly:\n\n${projectName}`);
    if (confirmation !== projectName) {
      if (confirmation !== null) notify("Project name did not match. Nothing was deleted.");
      return;
    }
    setProjectActionBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Project could not be deleted.");
      const remaining = projects.filter((project) => project.id !== projectId && !project.archived_at);
      setProjects((current) => current.filter((project) => project.id !== projectId));
      setProjectFilesByProject((current) => { const next = { ...current }; delete next[projectId]; return next; });
      setRequirementsByProject((current) => { const next = { ...current }; delete next[projectId]; return next; });
      setFailedUploadsByProject((current) => { const next = { ...current }; delete next[projectId]; return next; });
      if (activeProject === projectId) {
        setActiveProject(remaining[0]?.id ?? "");
        setActiveNav("Projects");
      }
      void refreshOverview();
      notify(`“${projectName}” and its PromptForge data were deleted. Your GitHub repository was left untouched.`);
    } catch (error) { notify(error instanceof Error ? error.message : "Project could not be deleted."); }
    finally { setProjectActionBusy(false); }
  }

  const currentRequirements = requirementsByProject[currentProject?.id ?? ""] ?? [];
  const currentProjectFiles = projectFilesByProject[currentProject?.id ?? ""] ?? [];
  const visibleRequirements = requirementFilter === "All" ? currentRequirements : currentRequirements.filter((item) => item.category === requirementFilter);
  function openNewRequirement() { if (!currentProject) return; setRequirementProjectId(currentProject.id); setEditingRequirementId(null); setRequirementDraft({ title: "", description: "", category: "Functional", priority: "Must", status: "Draft", acceptanceCriteria: "" }); setRequirementFormOpen(true); }
  function editRequirement(item: Requirement) { if (!currentProject) return; setRequirementProjectId(currentProject.id); setEditingRequirementId(item.id); setRequirementDraft({ title: item.title, description: item.description, category: item.category, priority: item.priority, status: item.status, acceptanceCriteria: item.acceptanceCriteria }); setRequirementFormOpen(true); }

  async function saveRequirement() {
    const projectId = requirementProjectId;
    if (savingRequirement || !requirementDraft.title.trim() || !projectId || projectId !== currentProject?.id) return;
    setSavingRequirement(true);
    try {
      const payload = { title: requirementDraft.title.trim(), description: requirementDraft.description, category: requirementDraft.category, priority: requirementDraft.priority, status: requirementDraft.status, acceptance_criteria: requirementDraft.acceptanceCriteria };
      const response = await fetch(editingRequirementId
        ? `/api/projects/${projectId}/requirements/${editingRequirementId}`
        : `/api/projects/${projectId}/requirements`, {
        method: editingRequirementId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) { notify(result?.error ?? "Requirement could not be saved."); return; }
      const { data, error } = await supabase.from("requirements").select("*").eq("project_id", projectId).order("position").order("created_at");
      if (error) { notify("Saved, but the register could not refresh."); return; }
      setRequirementsByProject((current) => ({ ...current, [projectId]: (data ?? []).map((row) => ({ id: row.id, title: row.title, description: row.description, category: row.category, priority: row.priority, status: row.status, acceptanceCriteria: row.acceptance_criteria })) as Requirement[] }));
      setRequirementFormOpen(false); setEditingRequirementId(null); setRequirementProjectId(null);
      if (!editingRequirementId) setWorkspaceStats((stats) => ({ ...stats, requirements: stats.requirements + 1 }));
      void refreshOverview();
      notify(editingRequirementId ? "Requirement updated." : "Requirement added to this project.");
    } catch {
      notify("The requirement change could not reach the server. Check your connection and retry.");
    } finally {
      setSavingRequirement(false);
    }
  }

  async function updateRequirement(id: string, update: Partial<Requirement>) {
    if (!currentProject) return;
    const payload: Record<string, string> = {};
    if (update.status) payload.status = update.status; if (update.priority) payload.priority = update.priority; if (update.category) payload.category = update.category; if (update.title) payload.title = update.title; if (update.description !== undefined) payload.description = update.description; if (update.acceptanceCriteria !== undefined) payload.acceptance_criteria = update.acceptanceCriteria;
    try {
      const response = await fetch(`/api/projects/${currentProject.id}/requirements/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json().catch(() => null);
      if (!response.ok) { notify(result?.error ?? "Requirement could not be updated."); return; }
      if (typeof result?.contextVersion === "number") {
        // Update the workspace revision immediately so downstream workflow controls
        // become stale before the background overview refresh completes.
        setProjects((current) => current.map((project) => project.id === currentProject.id
          ? { ...project, context_version: result.contextVersion }
          : project));
      }
    } catch {
      notify("The requirement change could not reach the server. Check your connection and retry.");
      return;
    }
    setRequirementsByProject((current) => ({ ...current, [currentProject.id]: (current[currentProject.id] ?? []).map((item) => item.id === id ? { ...item, ...update } : item) }));
    // Requirement mutations increment context_version; refresh the project and workflow
    // snapshots so stale approvals cannot remain actionable in the current session.
    void refreshOverview();
  }

  async function deleteRequirement(id: string) {
    if (!currentProject) return;
    try {
      const response = await fetch(`/api/projects/${currentProject.id}/requirements/${id}`, { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok) { notify(result?.error ?? "Requirement could not be removed."); return; }
    } catch {
      notify("The requirement change could not reach the server. Check your connection and retry.");
      return;
    }
    setRequirementsByProject((current) => ({ ...current, [currentProject.id]: (current[currentProject.id] ?? []).filter((item) => item.id !== id) }));
    setWorkspaceStats((stats) => ({ ...stats, requirements: Math.max(0, stats.requirements - 1) })); void refreshOverview(); notify("Requirement removed.");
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
      eyebrow: "ACCOUNT / PROFILE",
      title: "Manage your account.",
      description: "Update your profile, change your password or safely end your session.",
      items: [
        { title: "Profile", detail: "Your account email and display name.", marker: "01" },
        { title: "Security", detail: "Password changes and sign-in controls.", marker: "02" },
        { title: "Session", detail: "Sign out when you finish working.", marker: "03" }
      ]
    },
    Billing: {
      eyebrow: "PLAN / USAGE",
      title: "Know where your workspace stands.",
      description: "See your current plan and how much AI usage is available.",
      items: [
        { title: "Current plan", detail: "Your active subscription and access level.", marker: "01" },
        { title: "AI usage", detail: "Requests counted against your rolling allowance.", marker: "02" },
        { title: "Billing", detail: "Subscription management will be enabled with checkout.", marker: "03" }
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
  const activeNavTitle = navItems.find((item) => item.label === activeNav)?.displayLabel ?? activeNav;
  const currentJourney = currentProject ? journeyByProject[currentProject.id] : undefined;
  const normalizedCommandQuery = commandQuery.trim().toLowerCase();
  const matchingNavigation = navItems.filter((item) => item.label.toLowerCase().includes(normalizedCommandQuery));
  const matchingPickerProjects = projects.filter((project) => !project.archived_at
    && (project.name.toLowerCase().includes(projectPickerQuery.trim().toLowerCase())
      || project.description.toLowerCase().includes(projectPickerQuery.trim().toLowerCase())));
  const matchingProjects = projects.filter((project) => !project.archived_at && project.name.toLowerCase().includes(normalizedCommandQuery));

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-symbol"><Command size={19} strokeWidth={2.5} /></div>
          <div className="brand-name">prompt<span>forge</span></div>
        </div>

        <div className="workspace-switch" aria-label="Personal workspace">
          <span className="workspace-avatar">VI</span>
          <span className="workspace-meta"><strong>Your workspace</strong><small>Personal workspace</small></span>
          <ChevronDown size={14} color="var(--subtle)" />
        </div>

        <div className="nav-label">Your work</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navItems.map(({ label, displayLabel, icon: Icon, count }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setMobileNavOpen(false); }}>
              <Icon size={16} strokeWidth={1.8} />
              <span>{displayLabel ?? label}</span>
              {count ? <span className="nav-count">{projects.filter((project) => !project.archived_at).length}</span> : label === "Trash" && projects.some((project) => project.archived_at) ? <span className="nav-count">{projects.filter((project) => project.archived_at).length}</span> : null}
            </button>
          ))}
        </nav>

        <div style={{ height: 26 }} />
        <div style={{ height: 22 }} />
        <div className="nav-label">Workspace tools</div>
        <nav className="nav-list" aria-label="Workspace tools">
          <button className={`nav-item ${activeNav === "Settings" ? "active" : ""}`} onClick={() => { setActiveNav("Settings"); setMobileNavOpen(false); }}><Settings2 size={16} /><span>Account</span></button>
          <button className={`nav-item ${activeNav === "Billing" ? "active" : ""}`} onClick={() => { setActiveNav("Billing"); setMobileNavOpen(false); }}><CreditCard size={16} /><span>Plan & usage</span></button>
          <button className="nav-item" onClick={() => setHelpOpen(true)}><LifeBuoy size={16} /><span>Help & documentation</span></button>
        </nav>

        <div className="sidebar-spacer" />
        <div className="usage-card workspace-status-card">
          <div className="usage-top"><span>Workspace status</span><strong>Private</strong></div>
          <div className="usage-note">Your projects and source files are isolated to your account.</div>
        </div>
        <div className="profile-row">
          <div className="profile-avatar">VI</div>
          <div className="profile-copy"><strong>{userEmail || "Workspace owner"}</strong><small>Personal workspace</small></div>
          <button type="button" aria-label="Sign out" title="Sign out" onClick={() => router.push("/sign-out")}><LogOut size={16} color="var(--subtle)" /></button>
        </div>
      </aside>

      {mobileNavOpen ? <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} /> : null}

      <div className="main-area">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={17} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{activeNav}</strong></div>
          <button type="button" className="topbar-project-switcher" onClick={() => { setProjectPickerQuery(""); setProjectPickerOpen(true); }} aria-label="Switch project">
            <FolderKanban size={15} />
            <span>{currentProject?.name ?? "Select a project"}</span>
            <ChevronDown size={13} />
          </button>
          <div className="top-actions">
            <button className="search-trigger" onClick={() => setCommandPaletteOpen(true)}><Search size={14} /><span>Search projects and pages</span><span className="keycap">⌘ K</span></button>
            <button className="icon-action" aria-label="View project activity" title="View project activity" onClick={() => setActiveNav("Activity")}><Activity size={15} /></button>
            <button className="icon-action" aria-label="Help" title="Getting started" onClick={() => setHelpOpen(true)}><CircleHelp size={15} /></button>
          </div>
        </header>

        <main className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DEVELOPMENT, WITH DIRECTION <span className="preview-badge">{dataLoading ? "SYNCING WORKSPACE" : "LIVE WORKSPACE DATA"}</span></div>
              <h1>{isOverview ? "Make the next step obvious." : activeNav === "Project detail" ? currentProject?.name ?? "Project workspace" : activeNavTitle}</h1>
              <p>{isOverview ? "A working plan for turning a product idea into clear, reviewable implementation steps." : activeNav === "Project detail" ? "A single place to understand the brief, see the current state and decide what comes next." : activeNav === "Projects" ? "Every idea, organized into a path you can actually build." : activeNav === "Trash" ? "Deleted projects stay here until you restore them or permanently delete them." : activeNav === "Consultation" ? "Work through the product and technical decisions with an experienced engineering partner." : activeNav === "Prompt Studio" ? "Reusable instructions for more consistent AI-assisted development." : activeNav === "Requirements" ? "Clarify the product, its users, constraints and open questions." : activeNav === "Architecture" ? "Review system boundaries and technical decisions before implementation." : activeNav === "Planning" ? "Shape the approved direction into phases, tasks and dependencies." : activeNav === "Tasks & Progress" ? "Track what is ready, underway, blocked and supported by evidence." : activeNav === "Settings" ? "Workspace preferences and account controls." : "A running history of the decisions and progress across your workspace."}</p>
            </div>
            <Button variant="primary" onClick={() => activeNav === "Requirements" && currentProject ? openNewRequirement() : setModalOpen(true)}><Plus size={15} strokeWidth={2.5} /> {activeNav === "Requirements" && currentProject ? "Add requirement" : "New project"}</Button>
          </div>

          {currentProject && !["Projects", "Trash", "Settings", "Billing"].includes(activeNav) ? (
            <ProjectJourney
              projectName={currentProject.name}
              activeSection={activeNav}
              consultationStarted={Boolean(currentJourney?.consultationStarted)}
              hasApprovedDirection={Boolean(currentJourney?.hasApprovedDirection)}
              hasImplementationPlan={Boolean(stageStatus[`${currentProject.id}:roadmap`]) || (currentJourney?.taskCount ?? 0) > 0}
              taskCount={currentJourney?.taskCount ?? 0}
              progress={currentProject.progress}
              onNavigate={setActiveNav}
            />
          ) : null}

          {isOverview ? (
            <>
              <section className="stats-grid" aria-label="Workspace summary">
                <div className="stat-card"><div className="stat-label"><FolderKanban size={13} /> Active projects</div><div className="stat-value">{projects.filter((project) => !project.archived_at).length.toString().padStart(2, "0")}</div><div className="stat-foot">Your saved project workspaces</div></div>
                <div className="stat-card"><div className="stat-label"><ListChecks size={13} /> Tasks completed</div><div className="stat-value">{workspaceStats.completedTasks}<span style={{ color: "var(--subtle)", fontSize: 14 }}> / {workspaceStats.totalTasks}</span></div><div className="stat-foot">Completion reported by you</div></div>
                <div className="stat-card"><div className="stat-label"><WandSparkles size={13} /> Prompts generated</div><div className="stat-value">{workspaceStats.prompts}</div><div className="stat-foot">Ready for your coding assistant</div></div>
                <div className="stat-card"><div className="stat-label"><FileText size={13} /> Requirements</div><div className="stat-value">{workspaceStats.requirements}</div><div className="stat-foot">Saved across your projects</div></div>
              </section>

              <section className="dashboard-grid">
                <div className="panel">
                  <div className="panel-head"><div><h2>Projects on the workbench</h2><p>Pick up a plan or start shaping a new idea.</p></div><button className="text-link" onClick={() => setActiveNav("Projects")}>All projects <ArrowRight size={13} /></button></div>
                  <div className="project-list">
                    {projects.filter((project) => !project.archived_at).slice(0, 4).map((project, index) => (
                      <button className="project-row" key={project.id} onClick={() => { selectProject(project.id); setActiveNav("Project detail"); }}>
                        <span className="project-icon">{index === 0 ? <FileText size={17} /> : index === 1 ? <Layers3 size={17} /> : <Compass size={17} />}</span>
                        <span className="project-info"><strong>{project.name}</strong><small>{project.phase} · {project.updated}</small></span>
                        <span className="project-progress"><span className="project-progress-label"><span>Progress</span><strong>{project.progress}%</strong></span><span className="progress-track"><span className="progress-value" style={{ width: `${project.progress}%` }} /></span></span>
                        <span className="status">{project.progress === 100 ? "Complete" : project.progress > 0 ? "In progress" : "Not started"}</span>
                        <ChevronRight size={15} color="var(--subtle)" />
                      </button>
                    ))}
                    {projects.every((project) => project.archived_at) || projects.length === 0 ? <div className="empty-note">Your first project starts here. Create one to get moving.</div> : null}
                  </div>
                </div>

                <div>
                  <div className="panel">
                    <div className="panel-head"><div><h2>Recent activity</h2><p>A little progress adds up.</p></div><button className="icon-action" aria-label="More activity" onClick={() => setActiveNav("Activity")}><MoreHorizontal size={15} /></button></div>
                    <div className="activity-list">
                      {recentActivity.map((item) => <div className="activity-item" key={item.id}><span className="activity-marker"><Activity size={13} /></span><span className="activity-copy"><strong>{item.summary}</strong><small>{projects.find((project) => project.id === item.project_id)?.name ?? "Project"} · {new Date(item.created_at).toLocaleString()}</small></span></div>)}
                      {!recentActivity.length ? <div className="empty-note">Project decisions and progress will appear here.</div> : null}
                    </div>
                  </div>
                  <div className="next-card">
                    <div className="next-label">Your next move</div>
                    <h3>Keep the momentum. One task at a time.</h3>
                    <p>Pick up where you left off. Your next task is ready when its prerequisites are met.</p>
                    <button className="secondary-btn" onClick={() => setActiveNav(nextTasks.length ? "Tasks & Progress" : "Requirements")}>{nextTasks.length ? "Open next task" : "Start project discovery"} <ArrowRight size={13} /></button>
                  </div>
                </div>
              </section>

              <h2 className="section-title">Your next build steps</h2>
              <section className="prompt-grid">
                {nextTasks.slice(0, 2).map((task) => <article className="prompt-card" key={task.id}><div className="prompt-card-top"><span className="prompt-index">{task.phase}</span><span className="status">{task.status.replaceAll("_", " ")}</span></div><h3>{task.title}</h3><p>{task.description}</p><button className="text-link" onClick={() => { selectProject(task.project_id); setActiveNav("Tasks & Progress"); }}>Open task <ArrowRight size={13} /></button></article>)}
                {!nextTasks.length ? <article className="prompt-card"><div className="prompt-card-top"><span className="prompt-index">START HERE</span><Sparkles size={15} /></div><h3>Build your first project plan</h3><p>Create a project, generate its discovery brief, approve the architecture and produce your first implementation roadmap.</p><button className="text-link" onClick={() => setActiveNav("Projects")}>Open projects <ArrowRight size={13} /></button></article> : null}
              </section>
              {currentProject ? (
              <section className="roadmap-panel">
                <div className="roadmap-heading"><div><div className="eyebrow"><FileText size={12} /> PROJECT DELIVERABLES</div><h2>Everything you need to start building.</h2><p>These are the outputs PromptForge creates as your project moves forward.</p></div></div>
                <div className="roadmap-list">
                  <button type="button" className="roadmap-row" onClick={() => setActiveNav("Consultation")}>
                    <div className="roadmap-state">{currentJourney?.hasApprovedDirection ? <Check size={13} /> : <span />}</div>
                    <div className="roadmap-copy"><div className="roadmap-title">01 <strong>Product specification & technical direction</strong></div><p>Product scope, user needs, architecture, stack, risks and decisions.</p></div>
                    <span className="roadmap-state-label">{currentJourney?.hasApprovedDirection ? "Approved" : "In progress"}</span><ChevronRight size={14} />
                  </button>
                  <button type="button" className="roadmap-row" onClick={() => setActiveNav("Planning")}>
                    <div className="roadmap-state">{(stageStatus[`${currentProject?.id}:roadmap`] || (currentJourney?.taskCount ?? 0) > 0) ? <Check size={13} /> : <span />}</div>
                    <div className="roadmap-copy"><div className="roadmap-title">02 <strong>Implementation roadmap</strong></div><p>Phases, milestones, dependencies and ordered development tasks.</p></div>
                    <span className="roadmap-state-label">{stageStatus[`${currentProject?.id}:roadmap`] || (currentJourney?.taskCount ?? 0) > 0 ? "Generated" : "Next"}</span><ChevronRight size={14} />
                  </button>
                  <button type="button" className="roadmap-row" onClick={() => setActiveNav("Prompt Studio")}>
                    <div className="roadmap-state">{(currentJourney?.taskCount ?? 0) > 0 ? <Check size={13} /> : <span />}</div>
                    <div className="roadmap-copy"><div className="roadmap-title">03 <strong>Agent-ready coding prompts</strong></div><p>Self-contained instructions with context, acceptance criteria and verification.</p></div>
                    <span className="roadmap-state-label">{(currentJourney?.taskCount ?? 0) > 0 ? "Ready" : "After roadmap"}</span><ChevronRight size={14} />
                  </button>
                </div>
              </section>
              ) : null}
            </>
          ) : activeNav === "Projects" ? (
            <section className="panel">
              <div className="panel-head"><div><h2>All projects</h2><p>Select a project to continue its development plan.</p></div><span className="status">{projects.filter((project) => !project.archived_at).length} active projects</span></div>
              <div className="project-list">
                {projects.filter((project) => !project.archived_at).map((project) => (
                  <div className="project-row-with-actions" key={project.id} style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
                    <button className="project-row" style={{ flex: 1, minWidth: 0 }} onClick={() => { selectProject(project.id); setActiveNav("Project detail"); }}>
                      <span className="project-icon"><FolderKanban size={17} /></span>
                      <span className="project-info"><strong>{project.name}</strong><small>{project.description}</small></span>
                      <span className="project-progress"><span className="project-progress-label"><span>Progress</span><strong>{project.progress}%</strong></span><span className="progress-track"><span className="progress-value" style={{ width: `${project.progress}%` }} /></span></span>
                      <ChevronRight size={15} />
                    </button>
                    <button type="button" aria-label={`Move ${project.name} to Trash`} title="Move to Trash" disabled={projectActionBusy} onClick={() => void archiveProjectById(project.id, project.name)} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 40px", border: "1px solid var(--line, #dedbd3)", borderRadius: 9, background: "transparent", color: "#b42318" }}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                {!projects.some((project) => !project.archived_at) ? <div className="empty-note">No active projects. Create one or restore an archived workspace.</div> : null}
              </div>
            </section>
          ) : activeNav === "Trash" ? (
            <section className="panel">
              <div className="panel-head">
                <div><h2>Trash</h2><p>Restore a project to continue working on it, or permanently delete it and its PromptForge data.</p></div>
                <span className="status">{projects.filter((project) => project.archived_at).length} deleted projects</span>
              </div>
              <div className="archived-projects" style={{ marginTop: 0 }}>
                {projects.filter((project) => project.archived_at).map((project) => (
                  <div className="archived-project-row" key={project.id}>
                    <div><strong>{project.name}</strong><small>{project.description || "No description"}</small><small>Moved to Trash {new Date(project.archived_at!).toLocaleDateString()}</small></div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <button type="button" disabled={projectActionBusy} onClick={() => restoreProject(project.id)}>Restore</button>
                      <button type="button" aria-label={`Permanently delete ${project.name}`} title="Delete permanently" disabled={projectActionBusy} onClick={() => void deleteProjectById(project.id, project.name)} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", border: 0, background: "transparent", color: "#b42318", padding: 6 }}><Trash2 size={14} /></button>
                    </div>
                  </div>
                ))}
                {!projects.some((project) => project.archived_at) ? <div className="empty-note">Trash is empty. Projects you move here can be restored or permanently deleted.</div> : null}
              </div>
            </section>
          ) : activeNav === "Requirements" ? (
            <section className="requirements-workspace">
              <WorkflowPanel project={currentProject ?? null} section="Requirements" onNotify={notify} onNavigate={setActiveNav} onWorkspaceChanged={refreshOverview} />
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
                    <button type="button" className="editor-close" onClick={() => { setRequirementFormOpen(false); setRequirementProjectId(null); }} aria-label="Close editor">×</button>
                  </div>
                  <div className="requirement-form-grid">
                    <label className="requirement-field requirement-field-wide">Title<input autoFocus required maxLength={140} value={requirementDraft.title} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="A user can reset their password" /></label>
                    <label className="requirement-field">Category<select value={requirementDraft.category} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, category: event.target.value as RequirementCategory }))}>{requirementCategories.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field">Priority<select value={requirementDraft.priority} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, priority: event.target.value as RequirementPriority }))}>{requirementPriorities.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field">Review status<select value={requirementDraft.status} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, status: event.target.value as RequirementStatus }))}>{requirementStatuses.map((item) => <option key={item}>{item}</option>)}</select></label>
                    <label className="requirement-field requirement-field-wide">Description<textarea required rows={3} maxLength={1200} value={requirementDraft.description} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, description: event.target.value }))} placeholder="Describe the expected outcome and who needs it." /></label>
                    <label className="requirement-field requirement-field-wide">Acceptance criteria<textarea rows={3} maxLength={1600} value={requirementDraft.acceptanceCriteria} onChange={(event) => setRequirementDraft((draft) => ({ ...draft, acceptanceCriteria: event.target.value }))} placeholder="How will someone verify that this requirement is satisfied?" /></label>
                  </div>
                  <div className="requirement-editor-actions"><button type="button" className="secondary-btn" onClick={() => { setRequirementFormOpen(false); setRequirementProjectId(null); }}>Cancel</button><button type="submit" className="primary-btn" disabled={savingRequirement}>{savingRequirement ? "Saving…" : editingRequirementId === null ? "Save requirement" : "Save changes"}</button></div>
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
              <div className="requirements-footnote"><ShieldCheck size={15} /><span>Requirements are stored in your private project database and remain available across sessions.</span></div>
            </section>
          ) : activeNav === "Consultation" ? (
            <ConsultationPanel key={currentProject?.id ?? "no-project"} project={currentProject ?? null} onNotify={notify} onWorkspaceChanged={refreshOverview} onNavigate={setActiveNav} />
          ) : activeNav === "Project detail" ? (
            <section className="project-detail">
              <div className="project-detail-top">
                <button className="text-link" onClick={() => setActiveNav("Projects")}><ArrowRight size={13} className="back-arrow" /> All projects</button>
                <div className="project-detail-actions"><button type="button" className="primary-btn" onClick={() => setActiveNav("Consultation")}><MessageSquareText size={13} /> Start consultation</button><button type="button" className="secondary-btn" onClick={openProjectEditor}>Edit details</button><button type="button" className="secondary-btn" disabled={projectActionBusy} onClick={archiveProject}>Archive</button><button type="button" className="secondary-btn" disabled={projectActionBusy} onClick={archiveProject}>Move to Trash</button></div>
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
                    <p className="detail-muted">Progress is calculated from task states. Completion is based on your reported implementation and verification evidence.</p>
                  </article>

                  <article className="detail-paper-card">
                    <div className="detail-card-heading"><div><span className="detail-kicker">03 / NEXT IN THE WORKFLOW</span><h3>Move the project forward</h3></div><Compass size={17} /></div>
                    <div className="detail-next-steps">
                      <button onClick={() => setActiveNav("Consultation")}><span>01</span><div><strong>Start engineering consultation</strong><small>Discuss the product and let PromptForge recommend the right direction.</small></div><ChevronRight size={15} /></button>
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
                    <div className="source-file-actions"><label className="secondary-btn source-add-btn"><Plus size={12} /> {uploadingAdditionalFiles ? "Uploading…" : "Add source files"}<input type="file" multiple disabled={uploadingAdditionalFiles} accept=".md,.txt,.pdf,.docx,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.png,.jpg,.jpeg,.webp" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void addSourceFiles(files); }} /></label></div>
                    {currentProjectFiles.length ? <div className="project-file-list">{currentProjectFiles.map((file) => <div className="project-file-row" key={file.id}><button type="button" className="project-file-open" onClick={async () => { const { data, error } = await supabase.storage.from("project-assets").createSignedUrl(file.storage_path, 60); if (error || !data) notify(error?.message ?? "File could not be opened."); else window.open(data.signedUrl, "_blank", "noopener,noreferrer"); }}><FileText size={14} /><span>{file.file_name}</span><small>{(file.size_bytes / 1024).toFixed(0)} KB</small></button><button type="button" className="project-file-remove" aria-label={`Remove ${file.file_name}`} disabled={projectActionBusy} onClick={() => removeSourceFile(file)}><Trash2 size={12} /></button></div>)}</div> : <p className="detail-muted">No source files attached yet. Add a README or specification. Source contents are sent to AI Gateway for analysis; do not upload credentials or customer data.</p>}
                  </article>
                  {(failedUploadsByProject[currentProject?.id ?? ""] ?? []).length ? <article className="detail-aside-card upload-retry-card">
                    <span className="detail-kicker">UPLOAD ATTENTION</span>
                    <h3>{(failedUploadsByProject[currentProject?.id ?? ""] ?? []).length} file(s) need a retry</h3>
                    <div className="upload-failure-list">{(failedUploadsByProject[currentProject?.id ?? ""] ?? []).map((item) => <div key={`${item.file.name}-${item.file.size}`}><strong>{item.file.name}</strong><small>{item.error}</small></div>)}</div>
                    <button type="button" className="primary-btn" disabled={retryingUploads} onClick={retryFailedUploads}>{retryingUploads ? "Retrying uploads…" : "Retry failed uploads"}</button>
                  </article> : null}
                  <article className="detail-aside-card detail-boundary-card">
                    <ShieldCheck size={18} />
                    <h3>You stay in control.</h3>
                    <p>PromptForge prepares the plan and coding instructions. You run them in your chosen coding tool; no code is executed or deployed from this workspace.</p>
                  </article>
                </aside>
              </div>
            </section>
          ) : activeNav === "Settings" ? (
            <AccountPanel email={userEmail} />
          ) : activeNav === "Billing" ? (
            <BillingPanel />
          ) : ["Architecture", "Planning", "Prompt Studio", "Tasks & Progress", "Activity"].includes(activeNav) ? (
            <WorkflowPanel project={currentProject ?? null} section={activeNav} onNotify={notify} onNavigate={setActiveNav} onWorkspaceChanged={refreshOverview} />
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

      <Dialog open={commandPaletteOpen} onOpenChange={(open) => { setCommandPaletteOpen(open); if (!open) setCommandQuery(""); }}>
        <DialogContent className="modal command-palette">
          <DialogHeader><DialogTitle>Find a project or workspace page</DialogTitle><DialogDescription>Search your projects and jump directly to a workspace section.</DialogDescription></DialogHeader>
          <div className="command-search-field"><Search size={16} /><input autoFocus aria-label="Search projects and pages" placeholder="Type a project or page name…" value={commandQuery} onChange={(event) => setCommandQuery(event.target.value)} /></div>
          <div className="command-results">
            {matchingNavigation.map((item) => { const Icon = item.icon; return <button type="button" key={item.label} onClick={() => { setActiveNav(item.label); setCommandPaletteOpen(false); setMobileNavOpen(false); }}><Icon size={15} /><span>{item.label}</span><small>Workspace page</small><ChevronRight size={14} /></button>; })}
            {matchingProjects.map((project) => <button type="button" key={project.id} onClick={() => { selectProject(project.id); setActiveNav("Project detail"); setCommandPaletteOpen(false); }}><FolderKanban size={15} /><span>{project.name}</span><small>Project</small><ChevronRight size={14} /></button>)}
            {!matchingNavigation.length && !matchingProjects.length ? <p className="command-empty">No matching projects or pages. Try a shorter search.</p> : null}
          </div>
          <div className="command-footer"><span>Navigate without leaving your keyboard</span><kbd>ESC</kbd><span>to close</span></div>
        </DialogContent>
      </Dialog>

      <Dialog open={projectPickerOpen} onOpenChange={(open) => { setProjectPickerOpen(open); if (!open) setProjectPickerQuery(""); }}>
        <DialogContent className="modal project-picker-dialog">
          <DialogHeader>
            <span className="eyebrow" style={{ margin: 0 }}>PROJECT WORKSPACE</span>
            <DialogTitle>Choose a project</DialogTitle>
            <DialogDescription>Each project has its own consultation, approved direction, implementation plan and atomic prompts.</DialogDescription>
          </DialogHeader>
          <div className="project-picker-search"><Search size={15} /><input autoFocus aria-label="Search projects" placeholder="Search your projects…" value={projectPickerQuery} onChange={(event) => setProjectPickerQuery(event.target.value)} /></div>
          <div className="project-picker-list">
            {matchingPickerProjects.map((project) => (
              <button type="button" key={project.id} className={project.id === activeProject ? "is-selected" : ""} onClick={() => {
                selectProject(project.id);
                if (["Overview", "Projects", "Project detail"].includes(activeNav)) setActiveNav("Project detail");
                setProjectPickerOpen(false);
              }}>
                <span className="project-picker-icon"><FolderKanban size={16} /></span>
                <span className="project-picker-copy"><strong>{project.name}</strong><small>{project.description || "No project description yet."}</small><em>{project.phase || "Project discovery"} · {project.progress ?? 0}% complete</em></span>
                {project.id === activeProject ? <Check size={16} className="project-picker-check" /> : <ChevronRight size={15} />}
              </button>
            ))}
            {!matchingPickerProjects.length ? <p className="project-picker-empty">{projects.some((project) => !project.archived_at) ? "No projects match that search." : "You have not created a project yet."}</p> : null}
          </div>
          <div className="project-picker-footer">
            <span>Switching projects keeps each project’s work separate.</span>
            <button type="button" onClick={() => { setProjectPickerOpen(false); setModalOpen(true); }}><Plus size={14} /> New project</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="modal help-dialog">
          <DialogHeader><span className="eyebrow" style={{ margin: 0 }}>PROMPTFORGE GUIDE</span><DialogTitle>From idea to implementation plan</DialogTitle><DialogDescription>PromptForge helps you clarify a product, review its technical shape and prepare focused coding tasks. You stay in control of implementation.</DialogDescription></DialogHeader>
          <div className="help-steps">
            <button type="button" onClick={() => { setHelpOpen(false); setActiveNav("Projects"); }}><span>01</span><div><strong>Create a project</strong><small>Start with an idea, specification, repository or source files.</small></div><ChevronRight size={14} /></button>
            <button type="button" onClick={() => { setHelpOpen(false); setActiveNav("Requirements"); }}><span>02</span><div><strong>Review discovery</strong><small>Check suggested requirements, assumptions and unanswered questions.</small></div><ChevronRight size={14} /></button>
            <button type="button" onClick={() => { setHelpOpen(false); setActiveNav("Architecture"); }}><span>03</span><div><strong>Approve the design</strong><small>Review the system proposal before generating the build sequence.</small></div><ChevronRight size={14} /></button>
            <button type="button" onClick={() => { setHelpOpen(false); setActiveNav("Planning"); }}><span>04</span><div><strong>Generate and track tasks</strong><small>Use the roadmap and prompts in your coding assistant, then record progress.</small></div><ChevronRight size={14} /></button>
          </div>
          <p className="help-boundary"><ShieldCheck size={14} /> PromptForge does not run code or deploy your project.</p>
        </DialogContent>
      </Dialog>

      <Dialog open={projectEditOpen} onOpenChange={setProjectEditOpen}>
        <DialogContent className="modal project-edit-modal">
          <DialogHeader><span className="eyebrow" style={{ margin: 0 }}>PROJECT SETTINGS</span><DialogTitle>Edit project details</DialogTitle><DialogDescription>Update the name and brief used throughout this workspace.</DialogDescription></DialogHeader>
          <div className="intake-fields"><div><label htmlFor="edit-project-name">Project name</label><input id="edit-project-name" maxLength={100} value={projectEditDraft.name} onChange={(event) => setProjectEditDraft((current) => ({ ...current, name: event.target.value }))} /></div><div><label htmlFor="edit-project-description">Project brief</label><textarea id="edit-project-description" rows={5} maxLength={12000} value={projectEditDraft.description} onChange={(event) => setProjectEditDraft((current) => ({ ...current, description: event.target.value }))} /></div></div>
          <div className="modal-actions"><Button variant="secondary" onClick={() => setProjectEditOpen(false)}>Cancel</Button><Button variant="primary" disabled={projectActionBusy || !projectEditDraft.name.trim()} onClick={saveProjectDetails}>{projectActionBusy ? "Saving…" : "Save details"}</Button></div>
        </DialogContent>
      </Dialog>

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
              {sourceType === "github" ? <div><label htmlFor="github-url">GitHub repository URL</label><input id="github-url" type="url" placeholder="https://github.com/owner/repository" value={githubUrl} onChange={(event) => setGithubUrl(event.target.value)} /><small className="field-hint">Public repository README files are imported for analysis. Private repository access is not enabled in this MVP.</small></div> : null}
              {sourceType === "files" ? <div><label htmlFor="project-files">Select project documents</label><input id="project-files" type="file" multiple accept=".md,.txt,.pdf,.docx,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.png,.jpg,.jpeg,.webp" onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))} /><small className="field-hint">Files are stored privately and sent to AI Gateway when you generate a plan. Do not upload credentials, private keys or customer data. Maximum 25 MB per file.</small>{selectedFiles.length ? <div className="selected-files">{selectedFiles.map((file) => <span key={`${file.name}-${file.size}`}>{file.name} · {(file.size / 1024).toFixed(0)} KB</span>)}</div> : null}</div> : null}
              <div><label htmlFor="project-description">{sourceType === "readme" ? "README, specification or project brief" : "Project description"} <span className="required-label">(required)</span></label><textarea id="project-description" rows={5} minLength={30} maxLength={12000} required aria-describedby="project-description-hint" placeholder={sourceType === "readme" ? "Paste your README or explain the product, its users and what it should do…" : "Explain what you are building, who it is for, the problem it solves and the key outcome you want…"} value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} /><small id="project-description-hint" className="field-hint">{projectDescription.length.toLocaleString()} / 12,000 characters · At least 30 characters. A name alone does not give the AI enough context to create a reliable plan.</small>{projectDescription.trim().length > 0 && projectDescription.trim().length < 30 ? <small className="field-error">Add {30 - projectDescription.trim().length} more characters to continue.</small> : null}</div>
            </div>
          ) : null}

          {intakeStep === 3 ? (
            <div className="intake-review">
              <div className="review-row"><span>Starting point</span><strong>{({ idea: "New idea", readme: "README / specification", github: "GitHub repository", files: "Project files" } as Record<string, string>)[sourceType]}</strong></div>
              <div className="review-row"><span>Project name</span><strong>{projectName.trim()}</strong></div>
              {githubUrl ? <div className="review-row"><span>Repository</span><strong className="review-value">{githubUrl}</strong></div> : null}
              {selectedFiles.length ? <div className="review-row"><span>Selected files</span><strong>{selectedFiles.length} file(s) selected</strong></div> : null}
              <div className="review-description"><span>Project description</span><p>{projectDescription.trim()}</p></div>
              <div className="preview-notice"><ShieldCheck size={16} /><span>This creates a private, persistent workspace. Uploaded source files stay private and are analyzed only when you request it.</span></div>
            </div>
          ) : null}

          <div className="modal-actions intake-actions">
            {intakeStep > 1 ? <Button variant="secondary" onClick={() => setIntakeStep((step) => step - 1)}>Back</Button> : <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>}
            {intakeStep < 3 ? <Button variant="primary" disabled={intakeStep === 2 && (!projectName.trim() || projectDescription.trim().length < 30 || (sourceType === "github" && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(githubUrl.trim())))} onClick={() => setIntakeStep((step) => step + 1)}>Continue <ArrowRight size={13} /></Button> : <Button variant="primary" disabled={creatingProject} onClick={createProject}>{creatingProject ? "Creating workspace…" : "Create workspace"} <Check size={14} /></Button>}
          </div>
        </DialogContent>
      </Dialog>

      {toast ? <div role="status" aria-live="polite" className="toast">{toast}</div> : null}
    </div>
  );
}
