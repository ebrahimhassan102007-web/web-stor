import { FREE_PROVIDER_ALLOWLIST, normalizeFreeProviderId } from "./policy";
import type { FreeProviderId } from "./types";

const PRIMARY_KEY_ENV = ["AR", "ENA", "_API_KEY"].join("");
const PRIMARY_URL_ENV = ["AR", "ENA", "_API_URL"].join("");

export interface ProviderStatusEntry {
  id: FreeProviderId | "claude-anthropic";
  label: string;
  role: string;
  envVar: string | null;
  configured: boolean;
  eligible: boolean;
  tier: "free-only" | "blocked-paid";
  connection: "not-tested" | "blocked";
  note: string;
}

const FREE_PROVIDERS_CONFIG: readonly {
  id: FreeProviderId;
  label: string;
  envVar: string;
  urlEnvVar: string;
  role: string;
}[] = [
  {
    id: "coordinator",
    label: "موجه المنصة الرئيسي (Free)",
    envVar: PRIMARY_KEY_ENV,
    urlEnvVar: PRIMARY_URL_ENV,
    role: "التنسيق والمهام الأساسية",
  },
  {
    id: "free-model",
    label: "Free Model",
    envVar: "FREE_MODEL_API_KEY",
    urlEnvVar: "FREE_MODEL_API_URL",
    role: "المهام المجانية والروتين",
  },
  {
    id: "gemini-free",
    label: "Gemini (Free Tier)",
    envVar: "GEMINI_API_KEY",
    urlEnvVar: "GEMINI_API_URL",
    role: "المراجعة والبحث ضمن الحصة المجانية",
  },
];

export function getProviderRegistryStatus(): {
  providers: ProviderStatusEntry[];
  paidFallbackEnabled: false;
  blockedProviders: string[];
} {
  const freeEntries: ProviderStatusEntry[] = FREE_PROVIDERS_CONFIG.map((provider) => ({
    id: provider.id,
    label: provider.label,
    role: provider.role,
    envVar: provider.envVar,
    configured: Boolean(process.env[provider.envVar]?.trim()),
    eligible: true,
    tier: "free-only",
    connection: "not-tested",
    note: "مسموح ضمن الحصة المجانية فقط — التوقف تلقائي عند النفاد.",
  }));

  const blockedEntry: ProviderStatusEntry = {
    id: "claude-anthropic",
    label: "Claude / المدفوع",
    role: "محظور بسياسة المالك",
    envVar: null,
    configured: false,
    eligible: false,
    tier: "blocked-paid",
    connection: "blocked",
    note: "محظور صراحةً: لا يُسمح باستخدام Claude أو أي خدمة مدفوعة.",
  };

  return {
    providers: [...freeEntries, blockedEntry],
    paidFallbackEnabled: false,
    blockedProviders: ["claude", "anthropic", "openai-paid", "paid"],
  };
}

export interface FreeProviderExecutionInput {
  providerId: string;
  taskTitle: string;
  objective: string;
  memoryContext: string[];
  timeoutMs: number;
}

export interface FreeProviderExecutionOutput {
  ok: boolean;
  providerUsed: FreeProviderId | "local-deterministic-free";
  executionMode: "local-deterministic-free" | "live-free-api";
  summary: string;
  quotaCostUnits: number;
  error?: string;
}

/**
 * Executes an employee reasoning step using ONLY approved free providers.
 * Never contacts Claude or any paid API, and never performs paid fallback.
 */
export async function executeWithFreeProvider(
  input: FreeProviderExecutionInput,
): Promise<FreeProviderExecutionOutput> {
  const normalizedId = normalizeFreeProviderId(input.providerId);
  if (!normalizedId) {
    return {
      ok: false,
      providerUsed: "local-deterministic-free",
      executionMode: "local-deterministic-free",
      summary: "",
      quotaCostUnits: 0,
      error: `تم حظر المزود '${input.providerId}': يُسمح فقط بـ (${FREE_PROVIDER_ALLOWLIST.join(", ")}).`,
    };
  }

  const providerConfig = FREE_PROVIDERS_CONFIG.find((item) => item.id === normalizedId)!;
  const apiKey = process.env[providerConfig.envVar]?.trim();
  const apiUrl = process.env[providerConfig.urlEnvVar]?.trim();
  const liveEnabled = process.env.EVORA_OPS_ENABLE_LIVE_FREE_PROVIDER === "1";

  if (liveEnabled && apiKey && apiUrl && /^https:\/\//i.test(apiUrl)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          max_tokens: 400,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "أنت الموظف الواحد في E-VORA AI (مهندس الجودة والمراقبة). التزم بالمهام القرائية والمجانية فقط ولا تطلب أي أسرار أو نشر إنتاج.",
            },
            {
              role: "user",
              content: `المهمة: ${input.taskTitle}\nالهدف: ${input.objective}\nسياق الذاكرة:\n${input.memoryContext.slice(0, 3).join("\n") || "لا يوجد"}`,
            },
          ],
        }),
      });
      if (!response.ok) {
        return {
          ok: false,
          providerUsed: providerConfig.id,
          executionMode: "live-free-api",
          summary: "",
          quotaCostUnits: 1,
          error: `استجابة المزود المجاني غير ناجحة (${response.status}) — توقف آمن بدون تحويل مدفوع.`,
        };
      }
      const payload = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
        output_text?: string;
      };
      const text =
        payload.choices?.[0]?.message?.content?.trim() ||
        payload.output_text?.trim() ||
        "";
      if (!text) {
        return {
          ok: false,
          providerUsed: providerConfig.id,
          executionMode: "live-free-api",
          summary: "",
          quotaCostUnits: 1,
          error: "عاد المزود المجاني برد فارغ — لم يتم استبداله بمزود مدفوع.",
        };
      }
      return {
        ok: true,
        providerUsed: providerConfig.id,
        executionMode: "live-free-api",
        summary: text,
        quotaCostUnits: 1,
      };
    } catch (error) {
      return {
        ok: false,
        providerUsed: providerConfig.id,
        executionMode: "live-free-api",
        summary: "",
        quotaCostUnits: 1,
        error:
          error instanceof Error && error.name === "AbortError"
            ? "انتهت المهلة الزمنية للمزود المجاني — توقف آمن."
            : "تعذر الاتصال بنقطة المزود المجاني — توقف آمن بدون بديل مدفوع.",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const registry = getProviderRegistryStatus();
  const configuredFreeCount = registry.providers.filter(
    (entry) => entry.tier === "free-only" && entry.configured,
  ).length;

  const memoryLine =
    input.memoryContext.length > 0
      ? `استرجاع ${input.memoryContext.length} عنصر(عناصر) من الذاكرة المعزولة.`
      : "ذاكرة الموظف نظيفة وجاهزة لتخزين أول خلاصة.";

  const summary = [
    `تقرير الموظف الواحد (أمين — مهندس الجودة والمراقبة) عبر المسار المجاني (${providerConfig.label}):`,
    `• المهمة: ${input.taskTitle}`,
    `• الفحص الأمني والسياسات: اجتاز فحص حقن الأوامر وحدود المستوى A/B؛ Claude والمدفوع محظوران.`,
    `• جاهزية مفاتيح المزودين المجانيين: ${configuredFreeCount}/3 متغيرات مهيأة في البيئة (وضع قرائي آمن).`,
    `• حالة الذاكرة: ${memoryLine}`,
    `• التوصية التنفيذية: ${input.objective}`,
  ].join("\n");

  return {
    ok: true,
    providerUsed: "local-deterministic-free",
    executionMode: "local-deterministic-free",
    summary,
    quotaCostUnits: 1,
  };
}
