import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string }> };
const requirementSchema = z.object({
  title: z.string().trim().min(1).max(180),
  description: z.string().max(12000).default(""),
  category: z.enum(["Functional", "Non-functional", "Constraint", "Assumption", "Open question"]).default("Functional"),
  priority: z.enum(["Must", "Should", "Could"]).default("Must"),
  status: z.enum(["Draft", "Needs review", "Approved"]).default("Draft"),
  acceptance_criteria: z.string().max(6000).default(""),
});

export async function POST(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = requirementSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the requirement fields and try again." }, { status: 400 });

  const { projectId } = await params;
  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "project_update" });
  if (lockError) return NextResponse.json({ error: "Requirement updates are temporarily unavailable." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });
  try {
    const { data, error } = await supabase.rpc("mutate_project_requirement", {
      p_project_id: projectId, p_requirement_id: null, p_action: "create", p_payload: parsed.data,
    });
    if (error || !data) return mutationError(error?.message);
    return NextResponse.json({ requirement: data.requirement, contextVersion: data.context_version }, { status: 201 });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

function mutationError(message?: string) {
  const reason = message ?? "Requirement could not be saved.";
  const conflict = /locked after roadmap|busy|archived|active project update lock/i.test(reason);
  const missing = /not found/i.test(reason);
  return NextResponse.json({ error: reason }, { status: conflict ? 409 : missing ? 404 : 500 });
}
