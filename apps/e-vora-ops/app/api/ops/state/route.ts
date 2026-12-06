import { NextResponse } from "next/server";
import { getProviderRegistryStatus } from "../../../../lib/runtime/providers";
import { getOpsState } from "../../../../lib/runtime/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [state, registry] = await Promise.all([
    getOpsState(),
    Promise.resolve(getProviderRegistryStatus()),
  ]);

  return NextResponse.json(
    {
      state,
      providers: registry.providers.map(({ id, label, role, configured, eligible, tier, connection }) => ({
        id,
        label,
        role,
        configured,
        eligible,
        tier,
        connection,
      })),
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
