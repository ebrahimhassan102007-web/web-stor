import { NextResponse } from "next/server";
import { applyOpsControl } from "../../../../lib/runtime/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set([
  "pause_global",
  "resume_global",
  "pause_employee",
  "resume_employee",
  "delete_memory",
  "clear_task_memories",
  "exhaust_quota_test",
  "reset_quota_test",
]);

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة JSON غير صالحة." }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "";
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { ok: false, error: "إجراء التحكم غير معروف." },
      { status: 400 },
    );
  }

  const memoryId = typeof body.memoryId === "string" ? body.memoryId : undefined;
  const result = await applyOpsControl({
    action: action as Parameters<typeof applyOpsControl>[0]["action"],
    memoryId,
  });

  return NextResponse.json(result, {
    status: result.ok ? 200 : 400,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
