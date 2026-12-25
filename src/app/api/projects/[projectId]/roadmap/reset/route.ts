import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ projectId: string }> };
const resetSchema = z.object({
  reason: z.string().trim().min(1).max(500).default("User requested a roadmap reset"),
});

export async function POST(request: Request, { params }: RouteContext) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const parsed = resetSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Provide a valid reason for resetting this roadmap." }, { status: 400 });

  const { projectId } = await params;
  const { data: acquired, error: lockError } = await supabase.rpc("acquire_project_generation_lock", {
    p_project_id: projectId,
    p_operation: "roadmap_reset",
  });
  if (lockError) return NextResponse.json({ error: "Roadmap reset is unavailable. Apply the latest database migration and retry." }, { status: 503 });
  if (!acquired) return NextResponse.json({ error: "This project is busy with another operation. Retry shortly." }, { status: 409 });

  try {
    const { data, error } = await supabase.rpc("reset_project_roadmap", {
      p_project_id: projectId,
      p_reason: parsed.data.reason,
    });
    if (error || !data) {
      const message = error?.message ?? "The roadmap could not be archived.";
      const conflict = /not found|archived|active roadmap reset lock|no generated roadmap|no active implementation tasks/i.test(message);
      return NextResponse.json({ error: conflict ? message : "The roadmap could not be archived. No task history was deleted." }, { status: conflict ? 409 : 500 });
    }
    return NextResponse.json({ archive: data });
  } finally {
    await supabase.rpc("release_project_generation_lock", { p_project_id: projectId });
  }
}
