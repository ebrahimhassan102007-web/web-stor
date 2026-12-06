import { NextResponse } from "next/server";
import { runSingleEmployeeTask } from "../../../../../lib/runtime/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة JSON غير صالحة." }, { status: 400 });
  }

  const taskId = typeof body.taskId === "string" ? body.taskId : undefined;
  const providerOverride =
    typeof body.providerOverride === "string" ? body.providerOverride : undefined;

  const result = await runSingleEmployeeTask({ taskId, providerOverride });
  const status = result.ok ? 200 : result.blocked ? 403 : result.paused ? 409 : 400;

  return NextResponse.json(result, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
