export type ProjectJourneyTurn = { id: string; project_id: string; context_version: number; status: string; turn_number: number };
export type ProjectJourneyBlueprint = { project_id: string; context_version: number; approved_at: string | null };
export type ProjectJourneyAnalysis = { project_id: string; context_version: number; kind: string; approved_at: string | null };
export type ProjectJourneyTask = { project_id: string; status: string };
export type ProjectJourneyState = { consultationStarted: boolean; hasConsultation: boolean; hasApprovedDirection: boolean; taskCount: number };

export function deriveProjectJourneyState({
  projectId, contextVersion, turns, blueprints, analyses, tasks,
}: {
  projectId: string;
  contextVersion: number;
  turns: ProjectJourneyTurn[];
  blueprints: ProjectJourneyBlueprint[];
  analyses: ProjectJourneyAnalysis[];
  tasks: ProjectJourneyTask[];
}): ProjectJourneyState {
  const currentTurns = turns.filter((turn) => turn.project_id === projectId && turn.context_version === contextVersion);
  const hasApprovedBlueprint = blueprints.some((blueprint) => blueprint.project_id === projectId && blueprint.context_version === contextVersion && Boolean(blueprint.approved_at));
  const currentAnalyses = analyses.filter((analysis) => analysis.project_id === projectId && analysis.context_version === contextVersion);
  const hasApprovedDiscovery = currentAnalyses.some((analysis) => analysis.kind === "discovery" && Boolean(analysis.approved_at));
  const hasApprovedArchitecture = currentAnalyses.some((analysis) => analysis.kind === "architecture" && Boolean(analysis.approved_at));
  const taskCount = tasks.filter((task) => task.project_id === projectId && task.status !== "superseded").length;
  return {
    consultationStarted: currentTurns.length > 0 || hasApprovedDiscovery || hasApprovedArchitecture || taskCount > 0,
    hasConsultation: currentTurns.some((turn) => turn.status === "ready_for_review") || hasApprovedBlueprint || hasApprovedDiscovery || hasApprovedArchitecture,
    hasApprovedDirection: hasApprovedBlueprint || hasApprovedArchitecture,
    taskCount,
  };
}

export type VersionedAnalysisLineage = { version: number; source_version: number | null; source_blueprint_id?: string | null };

/** Prefer immutable blueprint identity when both analyses belong to an approved blueprint.
 * Fall back to numeric source versions for projects created before blueprint lineage existed.
 */
export function hasMatchingAnalysisSource(
  derived: VersionedAnalysisLineage | null | undefined,
  source: VersionedAnalysisLineage | null | undefined,
): boolean {
  if (!derived || !source) return false;
  if (derived.source_blueprint_id && source.source_blueprint_id) {
    return derived.source_blueprint_id === source.source_blueprint_id;
  }
  return derived.source_version === source.version;
}
