import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; analysisId: string }> };
const updateSchema = z.object({ answers: z.record(z.string(), z.string().max(2000)).optional(), approved: z.boolean().optional() });

export async function PATCH(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (parsed.data.approved === undefined && parsed.data.answers === undefined)) {
    return NextResponse.json({ error: "No valid planning changes were supplied." }, { status: 400 });
  }

  const { projectId, analysisId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId });
  if (lockError) return NextResponse.json({ error: "Project planning is temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "Another planning operation is already running for this project." }, { status: 409 });

  try {
    const { data: analysis, error } = await supabase.from("project_analyses")
      .select("id, kind, content, answers, version, source_version, context_version, approved_at, model, input_tokens, output_tokens")
      .eq("id", analysisId).eq("project_id", projectId).eq("owner_id", user.id).single();
    if (error || !analysis) return NextResponse.json({ error: "Planning record not found." }, { status: 404 });

    const { data: project, error: projectError } = await supabase.from("projects")
      .select("archived_at, context_version").eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before changing its planning decisions." }, { status: 409 });
    if (analysis.context_version !== project.context_version) return NextResponse.json({ error: "This planning artifact is stale because project sources or requirements changed. Regenerate it before editing or approving." }, { status: 409 });
    if (parsed.data.answers && analysis.kind !== "discovery") return NextResponse.json({ error: "Clarification answers can only be saved to a discovery brief." }, { status: 400 });
    if (parsed.data.approved && analysis.kind === "roadmap") return NextResponse.json({ error: "Roadmaps are tracked through their implementation tasks." }, { status: 400 });

    const { data: latest, error: latestError } = await supabase.from("project_analyses")
      .select("id, version, approved_at").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", analysis.kind)
      .order("version", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return NextResponse.json({ error: "Could not verify the latest planning version." }, { status: 500 });
    if (latest?.id !== analysisId) return NextResponse.json({ error: "Only the latest planning version can be edited or approved." }, { status: 409 });

    const answers = parsed.data.answers ?? (analysis.answers as Record<string, string>);
    if (parsed.data.answers) {
      const questions = (analysis.content as { clarificationQuestions?: unknown[] }).clarificationQuestions ?? [];
      const invalidKey = Object.keys(parsed.data.answers).some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= questions.length);
      if (invalidKey) return NextResponse.json({ error: "An answer references a question that does not exist." }, { status: 400 });
    }

    if (parsed.data.approved && analysis.kind === "architecture") {
      const { data: discovery, error: discoveryError } = await supabase.from("project_analyses")
        .select("approved_at, version").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", "discovery")
        .order("version", { ascending: false }).limit(1).maybeSingle();
      if (discoveryError || !discovery?.approved_at || analysis.source_version !== discovery.version) {
        return NextResponse.json({ error: "Approve the latest discovery and regenerate architecture from it before approving this proposal." }, { status: 409 });
      }
    }

    const answersChanged = parsed.data.answers !== undefined && JSON.stringify(sortRecord(parsed.data.answers)) !== JSON.stringify(sortRecord(analysis.answers as Record<string, string>));
    let saved;
    if (answersChanged) {
      const { data: tasks, error: tasksError } = await supabase.from("project_tasks").select("id").eq("project_id", projectId).eq("owner_id", user.id).limit(1);
      if (tasksError) return NextResponse.json({ error: "Could not verify whether planning is locked." }, { status: 500 });
      if (tasks?.length) return NextResponse.json({ error: "Clarification answers are locked after roadmap tasks exist. Preserve the existing implementation history." }, { status: 409 });

      const { data: next, error: insertError } = await supabase.from("project_analyses").insert({
        project_id: projectId, owner_id: user.id, kind: analysis.kind, version: (latest?.version ?? analysis.version) + 1,
        content: analysis.content, answers, source_version: analysis.source_version,
        model: analysis.model, input_tokens: analysis.input_tokens, output_tokens: analysis.output_tokens,
        approved_at: parsed.data.approved ? new Date().toISOString() : null,
      }).select("id, kind, content, answers, approved_at, version, source_version, created_at").single();
      if (insertError || !next) return NextResponse.json({ error: "A new discovery version could not be saved." }, { status: 500 });
      saved = next;
    } else {
      const update: { approved_at?: string | null } = {};
      if (parsed.data.approved !== undefined) update.approved_at = parsed.data.approved ? new Date().toISOString() : null;
      if (Object.keys(update).length === 0) {
        saved = analysis;
      } else {
        const { data: updated, error: saveError } = await supabase.from("project_analyses").update(update)
          .eq("id", analysisId).eq("project_id", projectId).eq("owner_id", user.id)
          .select("id, kind, content, answers, approved_at, version, source_version, created_at").single();
        if (saveError || !updated) return NextResponse.json({ error: "Could not save this planning decision." }, { status: 500 });
        saved = updated;
      }
    }

    if (parsed.data.approved) {
      if (analysis.kind === "architecture") {
        const content = analysis.content as { recommendedStack?: Array<{ choice: string }> };
        await supabase.from("projects").update({
          phase: "Architecture approved", status: "planning",
          stack: (content.recommendedStack ?? []).map((item) => item.choice).slice(0, 12),
        }).eq("id", projectId).eq("owner_id", user.id);
      } else if (analysis.kind === "discovery") {
        await supabase.from("projects").update({ phase: "Discovery approved", status: "planning" })
          .eq("id", projectId).eq("owner_id", user.id);
      }
    }

    await supabase.from("project_activity").insert({
      project_id: projectId, owner_id: user.id,
      event_type: parsed.data.approved ? "analysis_approved" : answersChanged ? "clarifications_revised" : "clarifications_saved",
      summary: answersChanged ? "Discovery answers revised" : parsed.data.approved ? `${analysis.kind} approved` : "Clarification answers saved",
      details: { analysis_id: saved.id, version: saved.version },
    });
    return NextResponse.json({ analysis: saved });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

function sortRecord(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).sort(([left], [right]) => left.localeCompare(right)));
}
