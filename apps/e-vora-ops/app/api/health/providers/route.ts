import { NextResponse } from "next/server";
import { getProviderRegistryStatus } from "../../../../lib/runtime/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reports free-tier provider configuration presence only.
 * Never returns secret values, never calls external models, and explicitly
 * marks Claude and paid providers as blocked by owner policy.
 */
export async function GET() {
  const registry = getProviderRegistryStatus();

  return NextResponse.json(
    {
      service: "e-vora-ai-operations",
      mode: "free-only-single-employee",
      providerCallsEnabledByHealthCheck: false,
      paidFallbackEnabled: registry.paidFallbackEnabled,
      blockedProviders: registry.blockedProviders,
      providers: registry.providers.map(({ id, label, role, configured, eligible, tier, connection, note }) => ({
        id,
        label,
        role,
        configured,
        eligible,
        tier,
        connection,
        note,
      })),
      note: "وجود المفتاح لا يثبت الاتصال. يُسمح فقط بالموجه الرئيسي والنماذج المجانية، ويُحظر Claude وأي خدمة مدفوعة.",
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
