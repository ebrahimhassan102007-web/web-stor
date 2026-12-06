import { NextResponse } from "next/server";
import { decideApproval } from "../../../../lib/runtime/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة JSON غير صالحة." }, { status: 400 });
  }

  const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
  const decision = body.decision === "approved" || body.decision === "rejected"
    ? body.decision
    : null;
  const note = typeof body.note === "string" ? body.note : undefined;

  if (!approvalId || !decision) {
    return NextResponse.json(
      { ok: false, error: "يجب تحديد معرف الطلب والقرار (approved أو rejected)." },
      { status: 400 },
    );
  }

  const result = await decideApproval({ approvalId, decision, note });
  return NextResponse.json(result, {
    status: result.ok ? 200 : 400,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
