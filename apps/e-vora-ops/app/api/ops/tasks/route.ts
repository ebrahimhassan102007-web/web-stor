import { NextResponse } from "next/server";
import { createOpsTask } from "../../../../lib/runtime/store";
import type { TaskPriority } from "../../../../lib/runtime/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة JSON غير صالحة." }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title : "";
  const objective = typeof body.objective === "string" ? body.objective : "";
  const provider = typeof body.provider === "string" ? body.provider : "coordinator";
  const idempotencyKey =
    typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined;
  const requiresApproval = Boolean(body.requiresApproval);
  const rawPriority = typeof body.priority === "string" ? body.priority : "medium";
  const priority: TaskPriority =
    rawPriority === "high" || rawPriority === "low" ? rawPriority : "medium";

  const result = await createOpsTask({
    idempotencyKey,
    title,
    objective,
    provider,
    priority,
    requiresApproval,
  });

  const status = result.ok ? (result.deduplicated ? 200 : 201) : result.blocked ? 403 : 400;
  return NextResponse.json(result, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
