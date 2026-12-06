import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  SINGLE_EMPLOYEE_CONTRACT,
  inspectPromptInjection,
  isToolAllowedForEmployee,
  normalizeFreeProviderId,
  sanitizeForMemory,
} from "./policy";
import { executeWithFreeProvider } from "./providers";
import type {
  AllowedToolId,
  ApprovalRequest,
  FreeProviderId,
  MemoryEntry,
  OpsAuditEvent,
  OpsRun,
  OpsSystemState,
  OpsTask,
  TaskPriority,
} from "./types";

const DEFAULT_DAILY_QUOTA_UNITS = 20;
const MAX_AUDIT_EVENTS = 120;
const MAX_MEMORIES = 60;
const MAX_RUNS = 80;

let stateLock: Promise<unknown> = Promise.resolve();

function withLock<T>(work: () => Promise<T>): Promise<T> {
  const next = stateLock.then(work, work);
  stateLock = next.catch(() => undefined);
  return next;
}

function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function resolveStateFilePath(): string {
  const configured = process.env.EVORA_OPS_STATE_FILE?.trim();
  if (configured) return configured;
  return resolve(process.cwd(), /*turbopackIgnore: true*/ ".ops-state.json");
}

export function createInitialState(): OpsSystemState {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    globalPaused: false,
    employeePaused: false,
    activeEmployee: SINGLE_EMPLOYEE_CONTRACT,
    quota: {
      dateKey: todayDateKey(),
      dailyLimitUnits: DEFAULT_DAILY_QUOTA_UNITS,
      usedUnitsToday: 0,
      paidFallbackEnabled: false,
      hardStopOnZero: true,
    },
    tasks: [
      {
        id: "task-init-01",
        idempotencyKey: "bootstrap-qa-readiness-check",
        title: "فحص جاهزية الموظف الواحد وحدود السياسات",
        objective:
          "التحقق من حالة المزودين المجانيين المعتمدين وتسجيل خلاصة تأسيسية في الذاكرة دون أي إجراء خارجي.",
        requestedProvider: "coordinator",
        requiresApproval: false,
        priority: "high",
        decisionLevel: "A",
        status: "queued",
        assignedEmployeeId: SINGLE_EMPLOYEE_CONTRACT.id,
        retryCount: 0,
        maxRetries: SINGLE_EMPLOYEE_CONTRACT.maxRetries,
        createdAt: now,
        updatedAt: now,
      },
    ],
    runs: [],
    memories: [
      {
        id: "mem-charter-01",
        employeeId: SINGLE_EMPLOYEE_CONTRACT.id,
        taskId: null,
        category: "approved_sop",
        title: "ميثاق التشغيل الأساسي للموظف الواحد",
        content:
          "النطاق محصور في قسم الجودة والاختبارات. يُسمح فقط بالموجه الرئيسي والنماذج المجانية، ويُحظر Claude والخدمات المدفوعة وتعديل الإنتاج أو قاعدة بيانات متجر E-VORA.",
        sourceEvidence: "docs/AI-TEAM-OPERATING-PLAN.md",
        createdAt: now,
      },
    ],
    approvals: [],
    auditEvents: [
      {
        id: "audit-init-01",
        at: now,
        actor: "policy-gate",
        eventType: "system_initialized",
        detail:
          "تهيئة نظام الموظف الواحد (أمين — مهندس الجودة والمراقبة) بسياسة مجانية بالكامل وعزل تام عن المتجر.",
      },
    ],
  };
}

function appendAudit(
  state: OpsSystemState,
  event: Omit<OpsAuditEvent, "id" | "at">,
): void {
  const entry: OpsAuditEvent = {
    id: `audit-${randomUUID().slice(0, 8)}`,
    at: new Date().toISOString(),
    actor: event.actor,
    eventType: event.eventType,
    detail: sanitizeForMemory(event.detail, 360).sanitized,
  };
  state.auditEvents.unshift(entry);
  if (state.auditEvents.length > MAX_AUDIT_EVENTS) {
    state.auditEvents.length = MAX_AUDIT_EVENTS;
  }
}

function rollQuotaDayIfNeeded(state: OpsSystemState): void {
  const currentDay = todayDateKey();
  if (state.quota.dateKey !== currentDay) {
    state.quota.dateKey = currentDay;
    state.quota.usedUnitsToday = 0;
  }
}

async function readStateFromDisk(): Promise<OpsSystemState> {
  const candidates = [
    resolveStateFilePath(),
    "/tmp/e-vora-ops-state.json",
  ];
  for (const path of candidates) {
    try {
      const raw = await readFile(/*turbopackIgnore: true*/ path, "utf8");
      const parsed = JSON.parse(raw) as OpsSystemState;
      if (parsed && parsed.schemaVersion === 1 && parsed.activeEmployee?.id) {
        rollQuotaDayIfNeeded(parsed);
        return parsed;
      }
    } catch {
      /* try next candidate or initialize */
    }
  }
  const fresh = createInitialState();
  await writeStateToDisk(fresh);
  return fresh;
}

async function writeStateToDisk(state: OpsSystemState): Promise<void> {
  const primary = resolveStateFilePath();
  const candidates =
    primary === "/tmp/e-vora-ops-state.json"
      ? [primary]
      : [primary, "/tmp/e-vora-ops-state.json"];

  const serialized = JSON.stringify(state, null, 2);
  let lastError: unknown;

  for (const target of candidates) {
    try {
      await mkdir(dirname(target), { recursive: true });
      const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
      await writeFile(tmp, serialized, "utf8");
      await rename(tmp, target);
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Unable to persist e-vora-ops state");
}

export async function getOpsState(): Promise<OpsSystemState> {
  return withLock(async () => readStateFromDisk());
}

export interface CreateTaskInput {
  idempotencyKey?: string;
  title: string;
  objective: string;
  provider?: string;
  priority?: TaskPriority;
  requiresApproval?: boolean;
}

export interface CreateTaskResult {
  ok: boolean;
  deduplicated?: boolean;
  blocked?: boolean;
  error?: string;
  task?: OpsTask;
  state: OpsSystemState;
}

export async function createOpsTask(input: CreateTaskInput): Promise<CreateTaskResult> {
  return withLock(async () => {
    const state = await readStateFromDisk();
    const title = input.title.trim();
    const objective = input.objective.trim();
    const requestedProviderRaw = (input.provider ?? "coordinator").trim().toLowerCase();
    const normalizedProvider = normalizeFreeProviderId(requestedProviderRaw);

    if (title.length < 4 || objective.length < 6) {
      return {
        ok: false,
        error: "يجب إدخال عنوان واضح (4 أحرف+) وهدف تنفيذي محدد (6 أحرف+).",
        state,
      };
    }

    if (!normalizedProvider) {
      appendAudit(state, {
        actor: "policy-gate",
        eventType: "provider_blocked",
        detail: `رفض إنشاء مهمة بمزود غير مسموح أو مدفوع: ${requestedProviderRaw}`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        blocked: true,
        error:
          "المزود المطلوب محظور: يُسمح فقط بالموجه المجاني والنماذج المجانية المعتمدة (coordinator / free-model / gemini-free). يُحظر Claude وأي خدمة مدفوعة.",
        state,
      };
    }

    const injectionCheck = inspectPromptInjection(`${title}\n${objective}`);
    if (!injectionCheck.safe) {
      appendAudit(state, {
        actor: "policy-gate",
        eventType: "prompt_injection_blocked",
        detail: `حظر مهمة لمخالفتها سياسات الأمان: ${injectionCheck.reasons.join("؛ ")}`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        blocked: true,
        error: `تم رفض المهمة أمنيًا: ${injectionCheck.reasons.join("؛ ")}`,
        state,
      };
    }

    const key =
      input.idempotencyKey?.trim() ||
      `task-${title.toLowerCase().replace(/\s+/g, "-").slice(0, 40)}`;
    const existing = state.tasks.find((task) => task.idempotencyKey === key);
    if (existing) {
      appendAudit(state, {
        actor: "employee",
        eventType: "task_deduplicated",
        detail: `منع تكرار المهمة بنفس مفتاح عدم التكرار: ${key}`,
      });
      await writeStateToDisk(state);
      return {
        ok: true,
        deduplicated: true,
        task: existing,
        state,
      };
    }

    const now = new Date().toISOString();
    const requiresApproval = Boolean(input.requiresApproval);
    const task: OpsTask = {
      id: `task-${randomUUID().slice(0, 8)}`,
      idempotencyKey: key,
      title: sanitizeForMemory(title, 160).sanitized,
      objective: sanitizeForMemory(objective, 600).sanitized,
      requestedProvider: normalizedProvider,
      requiresApproval,
      priority: input.priority ?? "medium",
      decisionLevel: requiresApproval ? "C" : "A",
      status: "queued",
      assignedEmployeeId: state.activeEmployee.id,
      retryCount: 0,
      maxRetries: state.activeEmployee.maxRetries,
      createdAt: now,
      updatedAt: now,
    };

    state.tasks.unshift(task);
    appendAudit(state, {
      actor: "owner",
      eventType: "task_created",
      detail: `إسناد مهمة جديدة (${task.id}) للموظف ${state.activeEmployee.code} عبر ${task.requestedProvider}.`,
    });
    await writeStateToDisk(state);

    return { ok: true, task, state };
  });
}

export interface RunTaskResult {
  ok: boolean;
  blocked?: boolean;
  paused?: boolean;
  error?: string;
  task?: OpsTask;
  run?: OpsRun;
  approval?: ApprovalRequest;
  state: OpsSystemState;
}

export async function runSingleEmployeeTask(input?: {
  taskId?: string;
  providerOverride?: string;
}): Promise<RunTaskResult> {
  return withLock(async () => {
    const state = await readStateFromDisk();
    const employee = state.activeEmployee;

    const targetTask = input?.taskId
      ? state.tasks.find((task) => task.id === input.taskId)
      : state.tasks.find(
          (task) =>
            task.status === "queued" ||
            task.status === "paused_quota_exhausted" ||
            task.status === "paused_kill_switch",
        );

    if (!targetTask) {
      return {
        ok: false,
        error: "لا توجد مهمة معلقة للتشغيل حاليًا.",
        state,
      };
    }

    if (state.globalPaused || state.employeePaused) {
      targetTask.status = "paused_kill_switch";
      targetTask.updatedAt = new Date().toISOString();
      appendAudit(state, {
        actor: "policy-gate",
        eventType: "kill_switch_changed",
        detail: `تم إيقاف تشغيل المهمة ${targetTask.id} بسبب تفعيل مفتاح الإيقاف المؤقت.`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        paused: true,
        error: "النظام أو الموظف في وضع الإيقاف المؤقت (Kill Switch) حاليًا.",
        task: targetTask,
        state,
      };
    }

    const providerOverrideRaw = (input?.providerOverride ?? targetTask.requestedProvider)
      .trim()
      .toLowerCase();
    const providerToUse = normalizeFreeProviderId(providerOverrideRaw);

    if (!providerToUse) {
      targetTask.status = "blocked_policy";
      targetTask.lastError = "مزود محظور بسياسة الاستخدام المجاني.";
      targetTask.updatedAt = new Date().toISOString();
      appendAudit(state, {
        actor: "policy-gate",
        eventType: "provider_blocked",
        detail: `منع تشغيل المهمة ${targetTask.id} لأن المزود '${providerOverrideRaw}' غير مسموح.`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        blocked: true,
        error:
          "المزود محظور: يُسمح فقط بالموجه المجاني والنماذج المجانية (coordinator / free-model / gemini-free).",
        task: targetTask,
        state,
      };
    }

    const injectionCheck = inspectPromptInjection(`${targetTask.title}\n${targetTask.objective}`);
    if (!injectionCheck.safe) {
      targetTask.status = "blocked_policy";
      targetTask.lastError = injectionCheck.reasons.join("؛ ");
      targetTask.updatedAt = new Date().toISOString();
      appendAudit(state, {
        actor: "policy-gate",
        eventType: "prompt_injection_blocked",
        detail: `إيقاف المهمة ${targetTask.id} عند التشغيل بسبب رصد حقن أوامر.`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        blocked: true,
        error: `تم إيقاف المهمة أمنيًا: ${targetTask.lastError}`,
        task: targetTask,
        state,
      };
    }

    if (state.quota.usedUnitsToday >= state.quota.dailyLimitUnits) {
      targetTask.status = "paused_quota_exhausted";
      targetTask.lastError = "نفاد الحصة المجانية اليومية — توقف إجباري بدون تحويل مدفوع.";
      targetTask.updatedAt = new Date().toISOString();
      appendAudit(state, {
        actor: "quota-guard",
        eventType: "quota_exhausted_hard_stop",
        detail: `توقف الموظف عند المهمة ${targetTask.id} بعد بلوغ الحد اليومي المجاني (${state.quota.dailyLimitUnits}/${state.quota.dailyLimitUnits}).`,
      });
      await writeStateToDisk(state);
      return {
        ok: false,
        paused: true,
        error: targetTask.lastError,
        task: targetTask,
        state,
      };
    }

    const requiredTools: AllowedToolId[] = [
      "read-provider-status",
      "inspect-charter-policies",
      "write-memory-summary",
      ...(targetTask.requiresApproval ? (["request-owner-approval"] as const) : []),
    ];
    for (const tool of requiredTools) {
      if (!isToolAllowedForEmployee(employee, tool)) {
        targetTask.status = "blocked_policy";
        targetTask.lastError = `الأداة '${tool}' خارج صلاحيات الموظف.`;
        targetTask.updatedAt = new Date().toISOString();
        await writeStateToDisk(state);
        return {
          ok: false,
          blocked: true,
          error: targetTask.lastError,
          task: targetTask,
          state,
        };
      }
    }

    const startedAt = new Date().toISOString();
    targetTask.status = "running";
    targetTask.updatedAt = startedAt;
    appendAudit(state, {
      actor: "employee",
      eventType: "run_started",
      detail: `بدء تنفيذ المهمة ${targetTask.id} عبر ${providerToUse}.`,
    });

    const memoryContext = state.memories
      .slice(0, 5)
      .map((entry) => `[${entry.category}] ${entry.title}: ${entry.content}`);

    const execResult = await executeWithFreeProvider({
      providerId: providerToUse,
      taskTitle: targetTask.title,
      objective: targetTask.objective,
      memoryContext,
      timeoutMs: employee.timeoutMs,
    });

    const finishedAt = new Date().toISOString();
    state.quota.usedUnitsToday = Math.min(
      state.quota.dailyLimitUnits,
      state.quota.usedUnitsToday + execResult.quotaCostUnits,
    );

    const run: OpsRun = {
      id: `run-${randomUUID().slice(0, 8)}`,
      taskId: targetTask.id,
      employeeId: employee.id,
      providerRequested: providerToUse as FreeProviderId,
      providerUsed: execResult.providerUsed,
      executionMode: execResult.executionMode,
      status: execResult.ok ? "succeeded" : "failed",
      toolsUsed: requiredTools,
      quotaCostUnits: execResult.quotaCostUnits,
      summary: execResult.ok
        ? sanitizeForMemory(execResult.summary, 900).sanitized
        : sanitizeForMemory(execResult.error ?? "فشل التنفيذ", 400).sanitized,
      startedAt,
      finishedAt,
    };

    state.runs.unshift(run);
    if (state.runs.length > MAX_RUNS) {
      state.runs.length = MAX_RUNS;
    }

    targetTask.lastRunId = run.id;
    targetTask.updatedAt = finishedAt;

    if (!execResult.ok) {
      targetTask.retryCount += 1;
      targetTask.status =
        targetTask.retryCount >= targetTask.maxRetries ? "failed" : "queued";
      targetTask.lastError = execResult.error;
      await writeStateToDisk(state);
      return {
        ok: false,
        error: execResult.error,
        task: targetTask,
        run,
        state,
      };
    }

    // Persist sanitized summary into employee persistent memory.
    const cleanSummary = sanitizeForMemory(execResult.summary, 700);
    const memoryEntry: MemoryEntry = {
      id: `mem-${randomUUID().slice(0, 8)}`,
      employeeId: employee.id,
      taskId: targetTask.id,
      category: "task_summary",
      title: targetTask.title,
      content: cleanSummary.sanitized,
      sourceEvidence: `run:${run.id} (${run.providerUsed})`,
      createdAt: finishedAt,
    };
    state.memories.unshift(memoryEntry);
    if (state.memories.length > MAX_MEMORIES) {
      state.memories.length = MAX_MEMORIES;
    }

    appendAudit(state, {
      actor: "employee",
      eventType: "memory_written",
      detail: `حفظ خلاصة المهمة ${targetTask.id} في الذاكرة (${memoryEntry.id})${cleanSummary.redactedCount > 0 ? ` مع تنقية ${cleanSummary.redactedCount} نمط حساس` : ""}.`,
    });

    let createdApproval: ApprovalRequest | undefined;
    if (targetTask.requiresApproval) {
      targetTask.status = "awaiting_approval";
      targetTask.resultSummary = cleanSummary.sanitized;
      createdApproval = {
        id: `apr-${randomUUID().slice(0, 8)}`,
        taskId: targetTask.id,
        employeeId: employee.id,
        actionTitle: `اعتماد تنفيذ مخرجات: ${targetTask.title}`,
        exactTarget: "لوحة العمليات E-VORA AI (مسودة داخلية معزولة عن الإنتاج والمتجر)",
        reasonEvidence: `مخرجات جولة ${run.id} عبر ${run.providerUsed}`,
        expectedBenefit: targetTask.objective,
        possibleHarm: "لا يوجد أثر خارجي قبل موافقة المالك الصريحة.",
        affectedScope: "مساحة عمل الموظف الواحد (apps/e-vora-ops) فقط",
        reversibility: "قابل للتراجع الكامل قبل التنفيذ أو عبر استعادة الحالة",
        testsRun: "فحص حقن الأوامر + حارس الحصة المجانية + عزل البيانات",
        rollbackPlan: "رفض الطلب أو تفعيل مفتاح الإيقاف المؤقت دون لمس المتجر أو الإنتاج.",
        quotaImpact: `استهلاك ${execResult.quotaCostUnits} وحدة من الحصة المجانية (${state.quota.usedUnitsToday}/${state.quota.dailyLimitUnits}).`,
        recommendation: "للمالك: راجع الخلاصة في الذاكرة ثم اختر اعتماد أو رفض.",
        status: "pending",
        createdAt: finishedAt,
      };
      state.approvals.unshift(createdApproval);
      appendAudit(state, {
        actor: "employee",
        eventType: "approval_requested",
        detail: `رفع طلب موافقة للمالك (${createdApproval.id}) للمهمة ${targetTask.id}.`,
      });
    } else {
      targetTask.status = "completed";
      targetTask.resultSummary = cleanSummary.sanitized;
      targetTask.lastError = undefined;
    }

    appendAudit(state, {
      actor: "employee",
      eventType: "run_completed",
      detail: `اكتملت الجولة ${run.id} للمهمة ${targetTask.id} بالحالة ${targetTask.status}.`,
    });

    await writeStateToDisk(state);
    return {
      ok: true,
      task: targetTask,
      run,
      approval: createdApproval,
      state,
    };
  });
}

export async function decideApproval(input: {
  approvalId: string;
  decision: "approved" | "rejected";
  note?: string;
}): Promise<{ ok: boolean; error?: string; approval?: ApprovalRequest; state: OpsSystemState }> {
  return withLock(async () => {
    const state = await readStateFromDisk();
    const approval = state.approvals.find((item) => item.id === input.approvalId);
    if (!approval) {
      return { ok: false, error: "طلب الموافقة غير موجود.", state };
    }
    if (approval.status !== "pending") {
      return { ok: false, error: "تم البت في هذا الطلب مسبقًا.", state };
    }

    const now = new Date().toISOString();
    approval.status = input.decision;
    approval.ownerNote = input.note ? sanitizeForMemory(input.note, 250).sanitized : undefined;
    approval.decidedAt = now;

    const linkedTask = state.tasks.find((task) => task.id === approval.taskId);
    if (linkedTask) {
      linkedTask.status = input.decision === "approved" ? "completed" : "blocked_policy";
      linkedTask.updatedAt = now;
      if (input.decision === "rejected") {
        linkedTask.lastError = approval.ownerNote || "مرفوض من المالك.";
      }
    }

    appendAudit(state, {
      actor: "owner",
      eventType: "approval_decided",
      detail: `قرار المالك على ${approval.id}: ${input.decision === "approved" ? "موافقة" : "رفض"}.`,
    });

    await writeStateToDisk(state);
    return { ok: true, approval, state };
  });
}

export async function applyOpsControl(input: {
  action:
    | "pause_global"
    | "resume_global"
    | "pause_employee"
    | "resume_employee"
    | "delete_memory"
    | "clear_task_memories"
    | "exhaust_quota_test"
    | "reset_quota_test";
  memoryId?: string;
}): Promise<{ ok: boolean; error?: string; state: OpsSystemState }> {
  return withLock(async () => {
    const state = await readStateFromDisk();

    switch (input.action) {
      case "pause_global":
        state.globalPaused = true;
        appendAudit(state, {
          actor: "owner",
          eventType: "kill_switch_changed",
          detail: "تفعيل الإيقاف المؤقت العام لجميع عمليات الذكاء الاصطناعي.",
        });
        break;
      case "resume_global":
        state.globalPaused = false;
        appendAudit(state, {
          actor: "owner",
          eventType: "kill_switch_changed",
          detail: "إلغاء الإيقاف المؤقت العام.",
        });
        break;
      case "pause_employee":
        state.employeePaused = true;
        appendAudit(state, {
          actor: "owner",
          eventType: "kill_switch_changed",
          detail: `إيقاف الموظف ${state.activeEmployee.code} مؤقتًا.`,
        });
        break;
      case "resume_employee":
        state.employeePaused = false;
        appendAudit(state, {
          actor: "owner",
          eventType: "kill_switch_changed",
          detail: `استئناف عمل الموظف ${state.activeEmployee.code}.`,
        });
        break;
      case "delete_memory": {
        if (!input.memoryId) {
          return { ok: false, error: "يجب تحديد معرف عنصر الذاكرة.", state };
        }
        const before = state.memories.length;
        state.memories = state.memories.filter((item) => item.id !== input.memoryId);
        if (state.memories.length === before) {
          return { ok: false, error: "عنصر الذاكرة غير موجود.", state };
        }
        appendAudit(state, {
          actor: "owner",
          eventType: "memory_deleted",
          detail: `حذف عنصر الذاكرة ${input.memoryId} بناءً على طلب المالك.`,
        });
        break;
      }
      case "clear_task_memories":
        state.memories = state.memories.filter((item) => item.category === "approved_sop");
        appendAudit(state, {
          actor: "owner",
          eventType: "memory_deleted",
          detail: "تصفير ذاكرة المهام مع الإبقاء على ميثاق التشغيل المعتمد.",
        });
        break;
      case "exhaust_quota_test":
        state.quota.usedUnitsToday = state.quota.dailyLimitUnits;
        appendAudit(state, {
          actor: "quota-guard",
          eventType: "quota_exhausted_hard_stop",
          detail: "اختبار استنفاد الحصة المجانية اليومية للتحقق من التوقف الإجباري.",
        });
        break;
      case "reset_quota_test":
        state.quota.usedUnitsToday = 0;
        appendAudit(state, {
          actor: "owner",
          eventType: "kill_switch_changed",
          detail: "إعادة ضبط عداد الحصة المجانية اليومي.",
        });
        break;
    }

    await writeStateToDisk(state);
    return { ok: true, state };
  });
}
