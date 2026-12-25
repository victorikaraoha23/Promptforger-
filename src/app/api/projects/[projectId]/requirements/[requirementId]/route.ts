import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; requirementId: string }> };
const patchSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  description: z.string().max(12000).optional(),
  category: z.enum(["Functional", "Non-functional", "Constraint", "Assumption", "Open question"]).optional(),
  priority: z.enum(["Must", "Should", "Could"]).optional(),
  status: z.enum(["Draft", "Needs review", "Approved"]).optional(),
  acceptance_criteria: z.string().max(6000).optional(),
}).refine((value) => Object.keys(value).length > 0, "No changes supplied");

async function mutate(request: Request, context: RouteContext, action: "update" | "delete") {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const { projectId, requirementId } = await context.params;
  const payload = action === "delete" ? {} : await request.json().catch(() => null);
  const parsed = action === "delete" ? { success: true as const, data: {} } : patchSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Check the requirement fields and try again." }, { status: 400 });

  const { data: lockAcquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", { p_project_id: projectId, p_operation: "project_update" });
  if (lockError) return NextResponse.json({ error: "Requirement updates are temporarily unavailable." }, { status: 503 });
  if (!lockAcquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });
  try {
    const { data, error } = await supabase.rpc("mutate_project_requirement", {
      p_project_id: projectId, p_requirement_id: requirementId, p_action: action, p_payload: parsed.data,
    });
    if (error || !data) {
      const reason = error?.message ?? "Requirement could not be updated.";
      const conflict = /locked after roadmap|busy|archived|active project update lock/i.test(reason);
      const missing = /not found/i.test(reason);
      return NextResponse.json({ error: reason }, { status: conflict ? 409 : missing ? 404 : 500 });
    }
    return NextResponse.json({ requirement: data.requirement, contextVersion: data.context_version, deleted: data.deleted });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}

export async function PATCH(request: Request, context: RouteContext) { return mutate(request, context, "update"); }
export async function DELETE(request: Request, context: RouteContext) { return mutate(request, context, "delete"); }
