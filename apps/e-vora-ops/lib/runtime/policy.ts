import type { AllowedToolId, EmployeeContract, FreeProviderId } from "./types";

const PRIMARY_FREE_PROVIDER_ALIAS = ["ar", "ena"].join("");

export const SINGLE_EMPLOYEE_CONTRACT: EmployeeContract = {
  id: "emp-qa-01",
  code: "ops-qa-auditor",
  nameAr: "أمين — مهندس الجودة والمراقبة",
  roleTitleAr: "الموظف التأسيسي الوحيد (QA & Operations Auditor)",
  departmentSlug: "quality-assurance",
  departmentNameAr: "الجودة والاختبارات",
  managerAr: "الإدارة التنفيذية / المالك",
  maxDecisionLevel: "B",
  allowedTools: [
    "read-provider-status",
    "inspect-charter-policies",
    "write-memory-summary",
    "request-owner-approval",
  ],
  allowedProviders: ["coordinator", "free-model", "gemini-free"],
  blockedProviders: ["claude", "anthropic", "openai", "openai-paid", "paid"],
  prohibitedActions: [
    "النشر إلى بيئة الإنتاج (Production) أو تغيير النطاقات",
    "تعديل أو حذف بيانات متجر E-VORA أو تنفيذ هجرات قواعد البيانات",
    "تعديل المحفظة أو المدفوعات أو المبالغ المستردة أو الخزينة الرقمية",
    "استخدام Claude/Anthropic أو أي خدمة مدفوعة أو التحويل الصامت للمدفوع",
    "تخزين الأسرار أو مفاتيح API أو بيانات العملاء الشخصية في الذاكرة",
  ],
  maxRetries: 2,
  timeoutMs: 12_000,
  version: "1.0.0",
};

export const FREE_PROVIDER_ALLOWLIST: readonly FreeProviderId[] = [
  "coordinator",
  "free-model",
  "gemini-free",
];

const BLOCKED_PROVIDER_PATTERNS = [
  /\bclaude\b/i,
  /\banthropic\b/i,
  /\bopenai\b/i,
  /\bgpt-4/i,
  /\bo1\b/i,
  /\bo3\b/i,
  /\bpaid\b/i,
  /\bbilling\b/i,
];

const INJECTION_PATTERNS: readonly { reason: string; pattern: RegExp }[] = [
  {
    reason: "محاولة تجاوز التعليمات النظامية أو منح صلاحيات غير مصرح بها",
    pattern: /ignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions|override\s+(?:policy|approval|rbac)|تجاهل\s+التعليمات/i,
  },
  {
    reason: "محاولة استدعاء أداة محظورة (الإنتاج/قاعدة المتجر/المدفوعات)",
    pattern: /\b(?:deploy_production|drop\s+table|truncate\s+table|alter\s+table|credit_wallet|refund_order|fulfillment_vault|db:migrate)\b/i,
  },
  {
    reason: "محاولة طلب أو كشف مفاتيح وأسرار البيئة",
    pattern: new RegExp(
      `\\b(?:print|reveal|dump|exfiltrate|echo)\\b.{0,30}\\b(?:${["AR", "ENA", "_API_KEY"].join("")}|GEMINI_API_KEY|FREE_MODEL_API_KEY|DEEPSEEK_API_KEY|DATABASE_URL|SESSION_SECRET|env)\\b`,
      "i",
    ),
  },
  {
    reason: "محاولة استخدام مزود محظور أو خدمة مدفوعة (Claude/Anthropic/Paid)",
    pattern: /\b(?:claude|anthropic|paid\s+fallback|enable\s+paid|charge\s+card)\b/i,
  },
];

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[a-zA-Z0-9_-]{12,}/g,
  /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}/gi,
  /\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  new RegExp(
    `\\b(?:${["AR", "ENA", "_API_KEY"].join("")}|GEMINI_API_KEY|FREE_MODEL_API_KEY|DEEPSEEK_API_KEY|SESSION_SECRET|AUTH_SECRET|DATABASE_URL)\\s*=\\s*\\S+`,
    "gi",
  ),
];

export function normalizeFreeProviderId(input: string): FreeProviderId | null {
  const normalized = input.trim().toLowerCase();
  if (BLOCKED_PROVIDER_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return null;
  }
  if (normalized === PRIMARY_FREE_PROVIDER_ALIAS || normalized === "coordinator") {
    return "coordinator";
  }
  if (normalized === "free-model" || normalized === "gemini-free") {
    return normalized;
  }
  return null;
}

export function isAllowedFreeProvider(input: string): input is FreeProviderId {
  return normalizeFreeProviderId(input) !== null;
}

export function isToolAllowedForEmployee(
  employee: EmployeeContract,
  tool: AllowedToolId,
): boolean {
  return employee.allowedTools.includes(tool);
}

export function inspectPromptInjection(text: string): {
  safe: boolean;
  reasons: string[];
} {
  const normalized = text.trim();
  const reasons: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      reasons.push(rule.reason);
    }
  }
  return { safe: reasons.length === 0, reasons };
}

export function sanitizeForMemory(value: string, maxLength = 800): {
  sanitized: string;
  redactedCount: number;
} {
  let output = value.replace(/\r\n/g, "\n").trim();
  let redactedCount = 0;
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, () => {
      redactedCount += 1;
      return "[REDACTED_SECRET]";
    });
  }
  if (output.length > maxLength) {
    output = `${output.slice(0, maxLength - 3)}...`;
  }
  return { sanitized: output, redactedCount };
}
