"use client";

import { useEffect, useState } from "react";
import type { OpsSystemState } from "../lib/runtime/types";

interface ProviderRow {
  id: string;
  label: string;
  role: string;
  configured: boolean;
  eligible: boolean;
  tier: "free-only" | "blocked-paid";
  connection: string;
}

const STATUS_LABELS: Record<string, string> = {
  queued: "في الانتظار",
  running: "قيد التنفيذ",
  completed: "مكتملة",
  awaiting_approval: "بانتظار موافقة المالك",
  blocked_policy: "محظورة أمنيًا",
  paused_quota_exhausted: "متوقفة (نفاد الحصة المجانية)",
  paused_kill_switch: "متوقفة (إيقاف طارئ)",
  failed: "فشلت",
};

export function SingleEmployeeWorkbench({
  initialState,
  initialProviders,
}: {
  initialState: OpsSystemState;
  initialProviders: ProviderRow[];
}) {
  const [state, setState] = useState<OpsSystemState>(initialState);
  const [providers, setProviders] = useState<ProviderRow[]>(initialProviders);
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [provider, setProvider] = useState<"coordinator" | "free-model" | "gemini-free">("coordinator");
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function syncInitial() {
      const response = await fetch("/api/ops/state", { cache: "no-store" });
      if (!response.ok || cancelled) return;
      const data = (await response.json()) as {
        state: OpsSystemState;
        providers: ProviderRow[];
      };
      if (cancelled) return;
      setState(data.state);
      setProviders(data.providers);
    }
    void syncInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateTask(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/ops/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          objective,
          provider,
          requiresApproval,
          idempotencyKey: `ui-${title.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 32)}-${Date.now()}`,
        }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        state?: OpsSystemState;
      };
      if (payload.state) setState(payload.state);
      if (!payload.ok) {
        setFeedback(payload.error ?? "تعذر إنشاء المهمة.");
      } else {
        setTitle("");
        setObjective("");
        setFeedback("تمت إضافة المهمة إلى طابور الموظف الواحد.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRunTask(taskId?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/ops/employee/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(taskId ? { taskId } : {}),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        state?: OpsSystemState;
      };
      if (payload.state) setState(payload.state);
      setFeedback(
        payload.ok
          ? "اكتملت جولة الموظف بنجاح وتم تحديث الذاكرة وسجل التدقيق."
          : payload.error ?? "توقف التشغيل.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleApproval(approvalId: string, decision: "approved" | "rejected") {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/ops/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId, decision }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        state?: OpsSystemState;
      };
      if (payload.state) setState(payload.state);
      setFeedback(
        payload.ok
          ? decision === "approved"
            ? "تم اعتماد الطلب وتسجيله في التدقيق."
            : "تم رفض الطلب."
          : payload.error ?? "فشل تحديث الموافقة.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleControl(
    action:
      | "pause_global"
      | "resume_global"
      | "pause_employee"
      | "resume_employee"
      | "delete_memory"
      | "clear_task_memories",
    memoryId?: string,
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/ops/controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, memoryId }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        state?: OpsSystemState;
      };
      if (payload.state) setState(payload.state);
      if (!payload.ok && payload.error) setFeedback(payload.error);
    } finally {
      setBusy(false);
    }
  }

  const remainingQuota = Math.max(
    0,
    state.quota.dailyLimitUnits - state.quota.usedUnitsToday,
  );
  const employee = state.activeEmployee;

  return (
    <section className="workbench-shell" aria-label="منصة تشغيل الموظف الواحد">
      <div className="workbench-grid">
        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>الموظف النشط الوحيد: {employee.nameAr}</h2>
              <p>
                {employee.roleTitleAr} • قسم {employee.departmentNameAr} • السقف:{" "}
                {employee.maxDecisionLevel}
              </p>
            </div>
            <span
              className={`status ${
                state.globalPaused || state.employeePaused ? "amber" : "teal"
              }`}
            >
              {state.globalPaused
                ? "إيقاف عام"
                : state.employeePaused
                  ? "الموظف متوقف"
                  : "جاهز (مجاني فقط)"}
            </span>
          </div>

          <div className="chip-row">
            {employee.allowedTools.map((tool) => (
              <span className="tag" key={tool}>
                أداة: {tool}
              </span>
            ))}
          </div>

          <div className="controls-row">
            <button
              type="button"
              className="ops-btn primary"
              disabled={busy}
              onClick={() => void handleRunTask()}
            >
              تشغيل المهمة التالية الآن
            </button>
            <button
              type="button"
              className="ops-btn"
              disabled={busy}
              onClick={() =>
                void handleControl(
                  state.employeePaused ? "resume_employee" : "pause_employee",
                )
              }
            >
              {state.employeePaused ? "استئناف الموظف" : "إيقاف الموظف مؤقتًا"}
            </button>
            <button
              type="button"
              className="ops-btn danger"
              disabled={busy}
              onClick={() =>
                void handleControl(
                  state.globalPaused ? "resume_global" : "pause_global",
                )
              }
            >
              {state.globalPaused ? "فك الإيقاف الطارئ العام" : "إيقاف طارئ عام"}
            </button>
          </div>
        </article>

        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>موجه النماذج والحصة المجانية</h2>
              <p>الموجه الرئيسي والنماذج المجانية فقط — Claude والخدمات المدفوعة محظورة تمامًا</p>
            </div>
            <span className="tag">
              {remainingQuota} / {state.quota.dailyLimitUnits} وحدة متبقية
            </span>
          </div>

          <ul className="provider-list">
            {providers.map((item) => (
              <li key={item.id}>
                <div>
                  <b>{item.label}</b>
                  <small>{item.role}</small>
                </div>
                <span className={`status ${item.eligible ? "teal" : "amber"}`}>
                  {!item.eligible
                    ? "محظور بسياسة المالك"
                    : item.configured
                      ? "مفتاح متاح (غير مختبر)"
                      : "تشغيل محلي مجاني"}
                </span>
              </li>
            ))}
          </ul>
        </article>
      </div>

      {feedback && (
        <div className="notice workbench-feedback" role="status">
          <b>حالة التنفيذ</b>
          <span>{feedback}</span>
        </div>
      )}

      <div className="workbench-grid">
        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>إسناد مهمة للموظف الواحد</h2>
              <p>يخضع الإدخال لحارس حقن الأوامر وحظر المزودين المدفوعين</p>
            </div>
          </div>

          <form className="ops-form" onSubmit={(event) => void handleCreateTask(event)}>
            <label>
              <span>عنوان المهمة</span>
              <input
                type="text"
                required
                minLength={4}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="مثال: تدقيق جاهزية روابط لوحة العمليات"
              />
            </label>
            <label>
              <span>الهدف التنفيذي</span>
              <textarea
                required
                minLength={6}
                rows={3}
                value={objective}
                onChange={(event) => setObjective(event.target.value)}
                placeholder="صف النتيجة المطلوبة بدقة ضمن حدود القراءة والمسودة..."
              />
            </label>
            <div className="ops-form-row">
              <label>
                <span>المزود المجاني</span>
                <select
                  value={provider}
                  onChange={(event) =>
                    setProvider(
                      event.target.value as "coordinator" | "free-model" | "gemini-free",
                    )
                  }
                >
                  <option value="coordinator">الموجه الرئيسي (مجاني للتنسيق)</option>
                  <option value="free-model">Free Model (مجاني)</option>
                  <option value="gemini-free">Gemini Free Tier (مجاني)</option>
                </select>
              </label>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(event) => setRequiresApproval(event.target.checked)}
                />
                <span>يتطلب اعتماد المالك (مستوى C)</span>
              </label>
            </div>
            <button type="submit" className="ops-btn primary" disabled={busy}>
              إضافة إلى الطابور
            </button>
          </form>

          <div className="ops-list-block">
            <h3>طابور مهام الموظف ({state.tasks.length})</h3>
            <ul className="activity-list">
              {state.tasks.slice(0, 6).map((task) => (
                <li key={task.id}>
                  <div>
                    <b>{task.title}</b>
                    <small>
                      {task.requestedProvider} • {STATUS_LABELS[task.status] ?? task.status}
                    </small>
                  </div>
                  {(task.status === "queued" ||
                    task.status === "paused_quota_exhausted" ||
                    task.status === "paused_kill_switch") && (
                    <button
                      type="button"
                      className="ops-btn small"
                      disabled={busy}
                      onClick={() => void handleRunTask(task.id)}
                    >
                      تشغيل
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </article>

        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>الذاكرة الدائمة المعزولة ({state.memories.length})</h2>
              <p>خلاصات المهام المنقّاة من الأسرار — معزولة تمامًا عن المتجر</p>
            </div>
            <button
              type="button"
              className="ops-btn small"
              disabled={busy}
              onClick={() => void handleControl("clear_task_memories")}
            >
              تصفير ذاكرة المهام
            </button>
          </div>
          <ul className="activity-list">
            {state.memories.slice(0, 6).map((entry) => (
              <li key={entry.id}>
                <div>
                  <b>{entry.title}</b>
                  <small>{entry.content}</small>
                </div>
                {entry.category !== "approved_sop" && (
                  <button
                    type="button"
                    className="ops-btn small"
                    disabled={busy}
                    onClick={() => void handleControl("delete_memory", entry.id)}
                  >
                    حذف
                  </button>
                )}
              </li>
            ))}
          </ul>
        </article>
      </div>

      <div className="workbench-grid">
        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>صندوق الموافقات التفاعلي ({state.approvals.length})</h2>
              <p>كل طلب تغيير مؤثر يمر بموافقة المالك الصريحة</p>
            </div>
          </div>
          {state.approvals.length === 0 ? (
            <p className="empty-state">
              لا توجد طلبات موافقة معلقة حاليًا. أنشئ مهمة مع تفعيل خيار اعتماد المالك لاختبار
              دورة الموافقة.
            </p>
          ) : (
            <ul className="activity-list">
              {state.approvals.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <div>
                    <b>{item.actionTitle}</b>
                    <small>
                      {item.reasonEvidence} • {item.quotaImpact}
                    </small>
                  </div>
                  {item.status === "pending" ? (
                    <div className="controls-row">
                      <button
                        type="button"
                        className="ops-btn small primary"
                        disabled={busy}
                        onClick={() => void handleApproval(item.id, "approved")}
                      >
                        اعتماد
                      </button>
                      <button
                        type="button"
                        className="ops-btn small danger"
                        disabled={busy}
                        onClick={() => void handleApproval(item.id, "rejected")}
                      >
                        رفض
                      </button>
                    </div>
                  ) : (
                    <span className="status teal">
                      {item.status === "approved" ? "معتمد" : "مرفوض"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="panel workbench-card">
          <div className="section-head">
            <div>
              <h2>سجل التدقيق الحي ({state.auditEvents.length})</h2>
              <p>تتبع كل تشغيل أو حظر أو قرار موافقة</p>
            </div>
          </div>
          <ul className="activity-list">
            {state.auditEvents.slice(0, 6).map((event) => (
              <li key={event.id}>
                <div>
                  <b>{event.eventType}</b>
                  <small>{event.detail}</small>
                </div>
                <span className="status">{event.actor}</span>
              </li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
}
