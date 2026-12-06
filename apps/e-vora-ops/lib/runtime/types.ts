export type FreeProviderId = "coordinator" | "free-model" | "gemini-free";

export type AllowedToolId =
  | "read-provider-status"
  | "inspect-charter-policies"
  | "write-memory-summary"
  | "request-owner-approval";

export type TaskPriority = "high" | "medium" | "low";

export type TaskStatus =
  | "queued"
  | "running"
  | "completed"
  | "awaiting_approval"
  | "blocked_policy"
  | "paused_quota_exhausted"
  | "paused_kill_switch"
  | "failed";

export type DecisionLevel = "A" | "B" | "C" | "D";

export interface EmployeeContract {
  id: string;
  code: string;
  nameAr: string;
  roleTitleAr: string;
  departmentSlug: string;
  departmentNameAr: string;
  managerAr: string;
  maxDecisionLevel: "A" | "B";
  allowedTools: readonly AllowedToolId[];
  allowedProviders: readonly FreeProviderId[];
  blockedProviders: readonly string[];
  prohibitedActions: readonly string[];
  maxRetries: number;
  timeoutMs: number;
  version: string;
}

export interface OpsTask {
  id: string;
  idempotencyKey: string;
  title: string;
  objective: string;
  requestedProvider: FreeProviderId;
  requiresApproval: boolean;
  priority: TaskPriority;
  decisionLevel: DecisionLevel;
  status: TaskStatus;
  assignedEmployeeId: string;
  retryCount: number;
  maxRetries: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  lastRunId?: string;
  resultSummary?: string;
}

export interface OpsRun {
  id: string;
  taskId: string;
  employeeId: string;
  providerRequested: FreeProviderId;
  providerUsed: FreeProviderId | "local-deterministic-free";
  executionMode: "local-deterministic-free" | "live-free-api";
  status: "succeeded" | "blocked" | "paused_quota" | "paused_kill_switch" | "failed";
  toolsUsed: AllowedToolId[];
  quotaCostUnits: number;
  summary: string;
  startedAt: string;
  finishedAt: string;
}

export interface MemoryEntry {
  id: string;
  employeeId: string;
  taskId: string | null;
  category: "task_summary" | "approved_sop" | "observation";
  title: string;
  content: string;
  sourceEvidence: string;
  createdAt: string;
}

export interface ApprovalRequest {
  id: string;
  taskId: string;
  employeeId: string;
  actionTitle: string;
  exactTarget: string;
  reasonEvidence: string;
  expectedBenefit: string;
  possibleHarm: string;
  affectedScope: string;
  reversibility: string;
  testsRun: string;
  rollbackPlan: string;
  quotaImpact: string;
  recommendation: string;
  status: "pending" | "approved" | "rejected";
  ownerNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface OpsAuditEvent {
  id: string;
  at: string;
  actor: "owner" | "employee" | "policy-gate" | "quota-guard";
  eventType:
    | "system_initialized"
    | "task_created"
    | "task_deduplicated"
    | "run_started"
    | "run_completed"
    | "memory_written"
    | "memory_deleted"
    | "approval_requested"
    | "approval_decided"
    | "prompt_injection_blocked"
    | "provider_blocked"
    | "quota_exhausted_hard_stop"
    | "kill_switch_changed";
  detail: string;
}

export interface QuotaState {
  dateKey: string;
  dailyLimitUnits: number;
  usedUnitsToday: number;
  paidFallbackEnabled: false;
  hardStopOnZero: true;
}

export interface OpsSystemState {
  schemaVersion: 1;
  globalPaused: boolean;
  employeePaused: boolean;
  activeEmployee: EmployeeContract;
  quota: QuotaState;
  tasks: OpsTask[];
  runs: OpsRun[];
  memories: MemoryEntry[];
  approvals: ApprovalRequest[];
  auditEvents: OpsAuditEvent[];
}
