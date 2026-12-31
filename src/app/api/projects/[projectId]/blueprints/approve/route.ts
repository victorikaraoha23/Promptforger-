import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consultationProposalSchema } from "@/lib/ai/consultation";
import { z } from "zod";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const body = z.object({ turnId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Refresh the consultation and approve the proposal currently displayed." }, { status: 400 });
  const { projectId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId });
  if (lockError) return NextResponse.json({ error: "Blueprint approval is temporarily unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "Another project operation is running. Wait for it to finish, then retry." }, { status: 409 });

  try {
    const { data: project, error: projectError } = await supabase.from("projects")
      .select("id, context_version, archived_at").eq("id", projectId).eq("owner_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (project.archived_at) return NextResponse.json({ error: "Restore this project before approving its blueprint." }, { status: 409 });

    const { data: latestTurn, error: turnError } = await supabase.from("project_consultation_turns")
      .select("id, context_version, proposal, status").eq("project_id", projectId).eq("owner_id", user.id)
      .eq("id", body.data.turnId).maybeSingle();
    if (turnError || !latestTurn) return NextResponse.json({ error: "The proposal you reviewed is no longer available. Refresh the consultation before approving." }, { status: 409 });
    const { data: currentTurn, error: currentTurnError } = await supabase.from("project_consultation_turns").select("id").eq("project_id", projectId).eq("owner_id", user.id).order("turn_number", { ascending: false }).limit(1).maybeSingle();
    if (currentTurnError || currentTurn?.id !== latestTurn.id) return NextResponse.json({ error: "A newer proposal exists. Review the latest proposal before approving." }, { status: 409 });
    if (latestTurn.context_version !== project.context_version) return NextResponse.json({ error: "The project brief changed after this proposal. Refresh the consultation before approving it." }, { status: 409 });
    if (latestTurn.status !== "ready_for_review") return NextResponse.json({ error: "The proposal still has important unanswered questions. Resolve them before approval." }, { status: 409 });
    const proposal = consultationProposalSchema.safeParse(latestTurn.proposal);
    if (proposal.success && proposal.data.openQuestions.some((question) => question.blocking)) {
      return NextResponse.json({ error: "Resolve the blocking questions before approving this blueprint." }, { status: 409 });
    }
    if (!proposal.success) return NextResponse.json({ error: "The proposal is incomplete and cannot be approved. Continue the consultation and retry." }, { status: 422 });

    const [{ data: previous, error: previousError }, { data: existingTasks, error: tasksError }] = await Promise.all([
      supabase.from("project_blueprints").select("version")
        .eq("project_id", projectId).eq("owner_id", user.id).order("version", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("project_tasks").select("id").eq("project_id", projectId).eq("owner_id", user.id).limit(1),
    ]);
    if (previousError || tasksError) return NextResponse.json({ error: "Blueprint history and implementation state could not be checked." }, { status: 500 });
    if (existingTasks?.length && previous?.version) {
      return NextResponse.json({ error: "This project already has an approved blueprint and implementation work. Use Request a change so its impact can be assessed before updating the approved direction." }, { status: 409 });
    }

    const { data: blueprint, error: insertError } = await supabase.from("project_blueprints").insert({
      project_id: projectId,
      owner_id: user.id,
      version: (previous?.version ?? 0) + 1,
      context_version: project.context_version,
      consultation_turn_id: latestTurn.id,
      content: proposal.data,
    }).select("id, version, context_version, approved_at, created_at").single();
    if (insertError || !blueprint) {
      if (insertError?.code === "23505") return NextResponse.json({ error: "This proposal has already been approved." }, { status: 409 });
      return NextResponse.json({ error: "Blueprint approval could not be saved." }, { status: 500 });
    }
    await supabase.from("project_activity").insert({
      project_id: projectId, owner_id: user.id, event_type: "blueprint_approved",
      summary: `Blueprint v${blueprint.version} approved`, details: { blueprint_id: blueprint.id, version: blueprint.version },
    });
    return NextResponse.json({ blueprint });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
