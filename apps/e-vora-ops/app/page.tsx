import {
  DEPARTMENTS,
  FOUNDATION_QUEUE,
  OPS_SECTIONS,
  departmentAnchor,
} from "../lib/console";
import { getProviderRegistryStatus } from "../lib/runtime/providers";
import { createInitialState } from "../lib/runtime/store";

const DECISION_LEVELS = [
  {
    level: "A — قراءة فقط",
    scope: "بحث، مراجعات، ملخصات وخطط اختبار ضمن نطاق بيانات معتمد",
    authority: "مفعّل للموظف الواحد (أمين) فقط",
  },
  {
    level: "B — مسودة داخلية قابلة للتراجع",
    scope: "مسودات تقارير، فروع معزولة، تلخيصات ذاكرة منقّاة",
    authority: "مفعّل للموظف الواحد مع سجل تدقيق",
  },
  {
    level: "C — تغيير مؤثر",
    scope: "واجهة العملاء، الاعتماديات، المخططات، التكاملات والنشر العام",
    authority: "يتطلب اعتماد المالك في صندوق الموافقات",
  },
  {
    level: "D — للمالك فقط / ممنوع آليًا",
    scope: "الإنتاج، النطاقات، الأسرار، المدفوعات والمحافظ، قواعد بيانات المتجر، Claude وأي خدمة مدفوعة",
    authority: "محظور ذاتيًا إطلاقًا",
  },
] as const;

const FOUNDATION_ACTIVITY = [
  {
    title: "تفعيل نظام الموظف الواحد (أمين — مهندس الجودة والمراقبة)",
    detail: "نظام حقيقي معزول عن المتجر مع ذاكرة دائمة وصندوق موافقات وحارس حقن أوامر",
    state: "نشط",
  },
  {
    title: "تطبيق سياسة الموجه الرئيسي والنماذج المجانية فقط",
    detail: "التوقف التلقائي عند نفاد الحصة المجانية، وحظر Claude والخدمات المدفوعة",
    state: "آمن",
  },
] as const;

export default function Home() {
  const initialState = createInitialState();
  const initialProviders = getProviderRegistryStatus().providers.map(
    ({ id, label, role, configured, eligible, tier, connection }) => ({
      id,
      label,
      role,
      configured,
      eligible,
      tier,
      connection,
    }),
  );

  return (
    <main className="shell" id="overview">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">E</span>
          <div>
            <b>E‑VORA</b>
            <small>AI COMPANY</small>
          </div>
        </div>
        <div className="side-label">مركز الإدارة</div>
        <nav className="side-nav" aria-label="أقسام مركز القيادة">
          {OPS_SECTIONS.map((section, index) => (
            <a
              key={section.id}
              className={`nav${index === 0 ? " active" : ""}`}
              href={`#${section.id}`}
              aria-current={index === 0 ? "location" : undefined}
            >
              <span aria-hidden="true">{section.icon}</span>
              {"　"}
              {section.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="pulse" aria-hidden="true" /> موظف واحد نشط — الموجه والمجاني فقط
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div>
            <span className="eyebrow">E‑VORA GROUP / AI OPERATIONS</span>
            <h1>مركز قيادة شركة الذكاء الاصطناعي</h1>
            <p>تشغيل الموظف الواحد والذاكرة المعزولة والموافقات — مفصول تمامًا عن متجر E-VORA</p>
          </div>
          <div className="owner">
            <span className="owner-dot" aria-hidden="true">م</span>
            <div>
              <b>المالك</b>
              <small>صلاحية المراجعة النهائية</small>
            </div>
          </div>
        </header>

        <div className="notice" role="status">
          <b>نظام الموظف الواحد قيد التشغيل الآمن</b>
          <span>
            يعمل حاليًا موظف واحد فقط (أمين — مهندس الجودة والمراقبة) عبر الموجه الرئيسي والنماذج المجانية.
            Claude والخدمات المدفوعة وبيانات المتجر والإنتاج محظورة ومفصولة تمامًا.
          </span>
        </div>

        <div className="stats" aria-label="مؤشرات التأسيس">
          <a className="stat" href="#departments">
            <small>الموظفون الفعليون</small>
            <strong>01</strong>
            <span>من أصل 12 قسمًا مخططًا</span>
          </a>
          <a className="stat" href="#policies">
            <small>المزودون المعتمدون</small>
            <strong>03</strong>
            <span>الموجه والمجاني فقط</span>
          </a>
          <a className="stat" href="#tasks">
            <small>سقف القرار الآلي</small>
            <strong>A/B</strong>
            <span>قراءة ومسودة داخلية</span>
          </a>
          <a className="stat" href="#approvals">
            <small>تأثير على المتجر</small>
            <strong>00</strong>
            <span>عزل كامل عن المتجر</span>
          </a>
        </div>

        <section className="workbench-shell" aria-label="ملخص الموظف الواحد النشط">
          <div className="workbench-grid">
            <article className="panel workbench-card">
              <div className="section-head">
                <div>
                  <h2>الموظف النشط الوحيد: {initialState.activeEmployee.nameAr}</h2>
                  <p>
                    {initialState.activeEmployee.roleTitleAr} • قسم{" "}
                    {initialState.activeEmployee.departmentNameAr}
                  </p>
                </div>
                <span className="status teal">نشط (مجاني فقط)</span>
              </div>
              <div className="chip-row">
                {initialState.activeEmployee.allowedTools.map((tool) => (
                  <span className="tag" key={tool}>
                    أداة: {tool}
                  </span>
                ))}
              </div>
              <form action="/employee" method="get">
                <button type="submit" className="ops-btn primary">
                  فتح غرفة تشغيل الموظف الواحد والذاكرة والموافقات
                </button>
              </form>
            </article>

            <article className="panel workbench-card">
              <div className="section-head">
                <div>
                  <h2>موجه النماذج والحصة المجانية</h2>
                  <p>الموجه الرئيسي والنماذج المجانية فقط — Claude والخدمات المدفوعة محظورة</p>
                </div>
                <span className="tag">
                  {initialState.quota.dailyLimitUnits} وحدة مجانية/يوم
                </span>
              </div>
              <ul className="provider-list">
                {initialProviders.map((item) => (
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
        </section>

        <section id="departments" aria-labelledby="departments-title" className="anchor-section">
          <div className="section-head">
            <div>
              <h2 id="departments-title">هيكل الشركة (12 قسمًا — الموظف الأول في الجودة)</h2>
              <p>يتم التوسع تدريجيًا بعد ثبات الموظف الأول ونجاح اختبارات الأمان والذاكرة</p>
            </div>
            <span className="tag">12 قسمًا</span>
          </div>
          <div className="departments">
            {DEPARTMENTS.map((department) => (
              <article
                className="dept"
                id={departmentAnchor(department.slug)}
                key={department.slug}
                tabIndex={0}
                aria-label={`${department.name} — ${department.status}`}
              >
                <div className={`dept-icon ${department.tone}`} aria-hidden="true">
                  {department.name.slice(0, 1)}
                </div>
                <div className="dept-copy">
                  <b>{department.name}</b>
                  <small>{department.roles}</small>
                </div>
                <span className={`status ${department.tone}`}>
                  {department.slug === "quality-assurance" ? "نشط (موظف 1)" : department.status}
                </span>
              </article>
            ))}
          </div>
        </section>

        <section id="tasks" aria-labelledby="tasks-title" className="anchor-section">
          <div className="section-head task-head">
            <div>
              <h2 id="tasks-title">أولويات التأسيس التشغيلية</h2>
              <p>خارطة التوسع بعد التحقق الكامل من الموظف الأول</p>
            </div>
            <span className="tag">4 مهام</span>
          </div>
          <div className="task-table" role="table" aria-label="أولويات التأسيس">
            <div className="task-row task-header" role="row">
              <span role="columnheader">المهمة</span>
              <span role="columnheader">القسم</span>
              <span role="columnheader">الأولوية</span>
              <span role="columnheader">الحالة</span>
            </div>
            {FOUNDATION_QUEUE.map((item) => (
              <div className="task-row" role="row" key={item.task}>
                <b role="cell">{item.task}</b>
                <span role="cell">
                  <a className="inline-link" href={`#${departmentAnchor(item.deptSlug)}`}>
                    {item.dept}
                  </a>
                </span>
                <span role="cell">{item.priority}</span>
                <span role="cell" className="task-status">{item.status}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="ops-panels">
          <section id="approvals" aria-labelledby="approvals-title" className="anchor-section panel">
            <div className="section-head">
              <div>
                <h2 id="approvals-title">سياسة صندوق الموافقات</h2>
                <p>لا يُنفَّذ أي إجراء مؤثر أو خارجي دون موافقة المالك</p>
              </div>
              <span className="tag">بوابة إلزامية</span>
            </div>
            <p className="empty-state">
              كل طلب موافقة يوثّق الإجراء الدقيق والهدف والأدلة والمخاطر والأثر وقابلية التراجع والاختبارات
              وخطة الرجوع وتأثير الحصة المجانية قبل أي قرار من المالك.
            </p>
          </section>

          <section id="activity" aria-labelledby="activity-title" className="anchor-section panel">
            <div className="section-head">
              <div>
                <h2 id="activity-title">المبادئ التشغيلية الحية</h2>
                <p>مرجع سريع لحالة البيئة التشغيلية للموظف الواحد</p>
              </div>
              <span className="tag">حي</span>
            </div>
            <ul className="activity-list">
              {FOUNDATION_ACTIVITY.map((event) => (
                <li key={event.title}>
                  <div>
                    <b>{event.title}</b>
                    <small>{event.detail}</small>
                  </div>
                  <span className="status teal">{event.state}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section id="policies" aria-labelledby="policies-title" className="anchor-section">
          <div className="section-head">
            <div>
              <h2 id="policies-title">الإعدادات والسياسات</h2>
              <p>حدود الصلاحيات المعتمدة في ميثاق التشغيل — الموجه والمجاني أولًا وبموافقة بشرية للمخاطر</p>
            </div>
            <span className="tag">افتراضي: رفض</span>
          </div>
          <div className="policy-grid">
            {DECISION_LEVELS.map((row) => (
              <article className="policy-card" key={row.level}>
                <b>{row.level}</b>
                <p>{row.scope}</p>
                <span className="status amber">{row.authority}</span>
              </article>
            ))}
          </div>
          <p className="legal-note">
            حدود إلزامية: هذا النظام مفصول بالكامل عن متجر E-VORA الإلكتروني. Claude وأي خدمات مدفوعة محظورة،
            ويتوقف التشغيل تلقائيًا عند نفاد الحصة المجانية دون أي تحويل صامت لخدمة مدفوعة.
          </p>
        </section>

        <footer>
          <span>© E‑VORA AI Operations</span>
          <span>الموظفون: 1 نشط • المزودون: الموجه والمجاني فقط • المتجر: معزول تمامًا</span>
        </footer>
      </section>
    </main>
  );
}
