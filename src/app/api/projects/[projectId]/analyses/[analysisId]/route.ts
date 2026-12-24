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
  if (!parsed.success || (parsed.data.approved === undefined && parsed.data.answers === undefined)) return NextResponse.json({ error: "No valid changes were supplied." }, { status: 400 });

  const { projectId, analysisId } = await params;
  const { data: analysis, error } = await supabase.from("project_analyses").select("id, kind, content, answers, version, source_version")
    .eq("id", analysisId).eq("project_id", projectId).eq("owner_id", user.id).single();
  if (error || !analysis) return NextResponse.json({ error: "Planning record not found." }, { status: 404 });

  const { data: project } = await supabase.from("projects").select("archived_at").eq("id", projectId).eq("owner_id", user.id).single();
  if (project?.archived_at) return NextResponse.json({ error: "Restore this project before changing its planning decisions." }, { status: 409 });

  if (parsed.data.answers && analysis.kind !== "discovery") return NextResponse.json({ error: "Clarification answers can only be saved to a discovery brief." }, { status: 400 });
  if (parsed.data.approved && analysis.kind === "roadmap") return NextResponse.json({ error: "Roadmaps are tracked through their implementation tasks, not a separate approval step." }, { status: 400 });
  if (parsed.data.approved) {
    const { data: latest } = await supabase.from("project_analyses").select("id").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", analysis.kind).order("version", { ascending: false }).limit(1).maybeSingle();
    if (latest?.id !== analysisId) return NextResponse.json({ error: "Only the latest planning version can be approved." }, { status: 409 });
    if (analysis.kind === "architecture") {
      const { data: discovery } = await supabase.from("project_analyses").select("approved_at").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", "discovery").order("version", { ascending: false }).limit(1).maybeSingle();
      const { data: latestDiscovery } = await supabase.from("project_analyses").select("version").eq("project_id", projectId).eq("owner_id", user.id).eq("kind", "discovery").order("version", { ascending: false }).limit(1).maybeSingle();
      if (!discovery?.approved_at || analysis.source_version !== latestDiscovery?.version) return NextResponse.json({ error: "Approve the latest discovery and regenerate architecture from it before approving this proposal." }, { status: 409 });
    }
  }

  const update: { answers?: Record<string, string>; approved_at?: string | null } = {};
  if (parsed.data.answers) {
    if (analysis.kind !== "discovery") return NextResponse.json({ error: "Only discovery records accept clarification answers." }, { status: 400 });
    const questions = (analysis.content as { clarificationQuestions?: unknown[] }).clarificationQuestions ?? [];
    const invalidKey = Object.keys(parsed.data.answers).some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= questions.length);
    if (invalidKey) return NextResponse.json({ error: "An answer references a question that does not exist." }, { status: 400 });
    update.answers = parsed.data.answers;
  }
  if (parsed.data.approved !== undefined) {
    if (analysis.kind === "roadmap" && parsed.data.approved) return NextResponse.json({ error: "Roadmap approval is not available yet." }, { status: 400 });
    update.approved_at = parsed.data.approved ? new Date().toISOString() : null;
  }
  const { data: saved, error: saveError } = await supabase.from("project_analyses").update(update)
    .eq("id", analysisId).eq("project_id", projectId).eq("owner_id", user.id)
    .select("id, kind, content, answers, approved_at, version, source_version, created_at").single();
  if (saveError || !saved) return NextResponse.json({ error: "Could not save this planning decision." }, { status: 500 });

  if (parsed.data.approved) {
    if (analysis.kind === "discovery") {
      await supabase.from("projects").update({ phase: "Discovery approved", status: "planning" }).eq("id", projectId).eq("owner_id", user.id);
    } else if (analysis.kind === "architecture") {
      const content = analysis.content as { recommendedStack?: Array<{ choice: string }> };
      await supabase.from("projects").update({
        phase: "Architecture approved",
        status: "planning",
        stack: (content.recommendedStack ?? []).map((item) => item.choice).slice(0, 12),
      }).eq("id", projectId).eq("owner_id", user.id);
    }
  }

  await supabase.from("project_activity").insert({
    project_id: projectId, owner_id: user.id,
    event_type: parsed.data.approved ? "analysis_approved" : "clarifications_saved",
    summary: parsed.data.approved ? `${analysis.kind} approved` : "Clarification answers saved",
    details: { analysis_id: analysisId },
  });
  return NextResponse.json({ analysis: saved });
}
