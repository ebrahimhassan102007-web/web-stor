import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROVIDERS = [
  { id: "arena", label: "Arena", env: "ARENA_API_KEY", role: "مدير التنسيق" },
  { id: "deepseek", label: "DeepSeek", env: "DEEPSEEK_API_KEY", role: "الهندسة والتحليل" },
  { id: "free-model", label: "Free Model", env: "FREE_MODEL_API_KEY", role: "المهام الاقتصادية" },
  { id: "gemini", label: "Gemini", env: "GEMINI_API_KEY", role: "البحث والمراجعة" },
] as const;

/**
 * Reports configuration presence only. Never returns secret values and never
 * makes provider requests, so opening the dashboard cannot incur API charges.
 */
export async function GET() {
  const providers = PROVIDERS.map(({ id, label, env, role }) => ({
    id,
    label,
    role,
    configured: Boolean(process.env[env]?.trim()),
    connection: "not-tested" as const,
  }));

  return NextResponse.json(
    {
      service: "e-vora-ai-operations",
      mode: "safe-read-only",
      providerCallsEnabled: false,
      providers,
      note: "وجود المفتاح لا يثبت صحة الاتصال. لا توجد استدعاءات نماذج في هذا الفحص.",
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
