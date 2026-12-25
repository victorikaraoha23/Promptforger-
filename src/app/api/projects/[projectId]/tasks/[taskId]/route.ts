import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type RouteContext = { params: Promise<{ projectId: string; taskId: string }> };
const updateSchema = z.object({
  status: z.enum(["ready", "in_progress", "blocked", "completed", "todo"]).optional(),
  blocker: z.string().max(1000).optional(),
  notes: z.string().max(3000).optional(),
  evidence: z.string().max(3000).optional(),
});

export async function PATCH(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return NextResponse.json({ error: "No valid task changes were supplied." }, { status: 400 });

  const { projectId, taskId } = await params;
  const { data, error } = await supabase.rpc("update_project_task_atomic", {
    p_project_id: projectId,
    p_task_id: taskId,
    p_status: parsed.data.status ?? null,
    p_blocker: parsed.data.blocker ?? null,
    p_notes: parsed.data.notes ?? null,
    p_evidence: parsed.data.evidence ?? null,
  });

  if (error || !data) {
    const message = error?.message ?? "Task could not be updated.";
    const conflict = /prerequisite|downstream|started or completed|archived|another project operation/i.test(message);
    const missingReason = /add a short reason|blocker reason/i.test(message);
    const notFound = /not found/i.test(message);
    return NextResponse.json(
      { error: conflict || missingReason ? message : notFound ? "Task or project not found." : "Task could not be updated. Apply the latest database migration and retry." },
      { status: conflict ? 409 : missingReason ? 400 : notFound ? 404 : 500 },
    );
  }

  const task = data.task as { id: string; title: string; status: string };
  await supabase.from("project_activity").insert({
    project_id: projectId,
    owner_id: user.id,
    event_type: parsed.data.status ? `task_${parsed.data.status}` : "task_updated",
    summary: parsed.data.status ? `Task ${parsed.data.status.replaceAll("_", " ")}: ${task.title}` : `Task updated: ${task.title}`,
    details: { task_id: taskId, user_reported: parsed.data.status === "completed" },
  });

  return NextResponse.json(data);
}
