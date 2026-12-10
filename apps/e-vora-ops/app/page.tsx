import {
  DEPARTMENTS,
  FOUNDATION_QUEUE,
  OPS_SECTIONS,
  departmentAnchor,
} from "../lib/console";

const DECISION_LEVELS = [
  {
    level: "A — قراءة فقط",
    scope: "بحث، مراجعات، ملخصات وخطط اختبار ضمن نطاق بيانات معتمد",
    authority: "مسموح كمسودة داخلية فقط عند التفعيل",
  },
  {
    level: "B — مسودة داخلية قابلة للتراجع",
    scope: "مسودات محتوى، فروع معزولة، إجراءات مقترحة",
    authority: "تتطلب توثيق الأدلة والمراجعة",
  },
  {
    level: "C — تغيير مؤثر",
    scope: "واجهة العملاء، الاعتماديات، المخططات، التكاملات والنشر العام",
    authority: "موافقة بشرية صريحة قبل التنفيذ",
  },
  {
    level: "D — للمالك فقط / ممنوع آليًا",
    scope: "الإنتاج، النطاقات، الأسرار، المدفوعات والمحافظ، الحذف في قواعد البيانات، التمثيل القانوني والإنفاق المدفوع",
    authority: "لا تنفيذ ذاتيًا إطلاقًا",
  },
] as const;

const FOUNDATION_ACTIVITY = [
  {
    title: "إعداد الهيكل التنظيمي التأسيسي (12 قسمًا)",
    detail: "مرجع ثابت من ميثاق تشغيل الشركة — لا يمثل موظفين يعملون فعليًا",
    state: "توثيق",
  },
  {
    title: "تفعيل الوضع الآمن الافتراضي",
    detail: "لا توجد نماذج متصلة أو استدعاءات API أو إجراءات خارجية",
    state: "آمن",
  },
] as const;

export default function Home() {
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
          <span className="pulse" aria-hidden="true" /> وضع آمن — لا توجد اتصالات AI نشطة
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div>
            <span className="eyebrow">E‑VORA GROUP / COMMAND CENTER</span>
            <h1>مركز قيادة الشركة</h1>
            <p>إدارة الأقسام والمهام والقرارات من مكان واحد</p>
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
          <b>نسخة تأسيسية تجريبية</b>
          <span>
            البيانات المعروضة تعريفية وليست موظفين AI يعملون فعليًا. لا توجد نماذج متصلة أو إجراءات خارجية مفعّلة.
          </span>
        </div>

        <section className="hq-stage hq-campus" aria-label="مقر E-VORA ثلاثي الأبعاد — خريطة الأقسام">
          <div className="hq-copy">
            <span className="stage-kicker">E‑VORA · VIRTUAL HEADQUARTERS</span>
            <h2>مقر الشركة — جولة بين الأقسام</h2>
            <p>مبنى ثلاثي الأبعاد بمنظور علوي مائل، وكل غرفة تمثل قسمًا مستقلًا في الشركة</p>
            <div className="stage-chips"><span>12 غرفة / قسم</span><span>منظور 3D متساوي القياس</span><span>وضع آمن</span></div>
          </div>
          <div className="campus-viewport">
            <div className="campus-floor">
              <div className="campus-grid" aria-label="خريطة أقسام المقر">
                {DEPARTMENTS.map((department, index) => (
                  <a className={`campus-room room-${index + 1} ${department.tone}`}
                    href={`#${departmentAnchor(department.slug)}`} key={department.slug}
                    title={`افتح قسم ${department.name}`}>
                    <span className="room-desk" aria-hidden="true" />
                    <b>{department.name}</b>
                    <small>{department.status}</small>
                  </a>
                ))}
                <div className="campus-lobby"><b>E‑VORA</b><span>الاستقبال والممر الرئيسي</span></div>
                <div className="campus-garden garden-one" aria-hidden="true" />
                <div className="campus-garden garden-two" aria-hidden="true" />
              </div>
            </div>
          </div>
          <div className="scene-caption"><span className="caption-dot" /> اضغط على أي غرفة للانتقال إلى القسم — تصور مكاني، وليس تشغيلًا فعليًا للوكلاء</div>
        </section>

        <div className="stats" aria-label="مؤشرات التأسيس">
          <a className="stat" href="#departments">
            <small>الأقسام المعرفة</small>
            <strong>12</strong>
            <span>هيكل الشركة المقترح</span>
          </a>
          <a className="stat" href="#policies">
            <small>ملفات الأدوار</small>
            <strong>—</strong>
            <span>سيتم تفعيلها تدريجيًا</span>
          </a>
          <a className="stat" href="#tasks">
            <small>مهام قيد التنفيذ</small>
            <strong>01</strong>
            <span>تأسيس لوحة القيادة</span>
          </a>
          <a className="stat" href="#approvals">
            <small>موافقات معلقة</small>
            <strong>00</strong>
            <span>لا توجد إجراءات خارجية</span>
          </a>
        </div>

        <section id="departments" aria-labelledby="departments-title" className="anchor-section">
          <div className="section-head">
            <div>
              <h2 id="departments-title">هيكل الشركة</h2>
              <p>كل قسم له مسؤوليات وحدود صلاحيات ومؤشرات أداء</p>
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
                <span className={`status ${department.tone}`}>{department.status}</span>
              </article>
            ))}
          </div>
        </section>

        <section id="tasks" aria-labelledby="tasks-title" className="anchor-section">
          <div className="section-head task-head">
            <div>
              <h2 id="tasks-title">أولويات التأسيس</h2>
              <p>قائمة عمل أولية — لا تمثل تشغيلًا آليًا بعد</p>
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
                <h2 id="approvals-title">صندوق الموافقات</h2>
                <p>لا يُنفَّذ أي إجراء مؤثر أو خارجي دون موافقة المالك</p>
              </div>
              <span className="tag">0 معلقة</span>
            </div>
            <p className="empty-state">
              لا توجد طلبات موافقة حاليًا. عند تفعيل المرحلة التالية سيعرض كل طلب: الإجراء الدقيق والهدف، الأدلة،
              المخاطر والأثر، قابلية التراجع، الاختبارات، خطة الرجوع، وتكلفة الحصة قبل أي قرار بشري.
            </p>
          </section>

          <section id="activity" aria-labelledby="activity-title" className="anchor-section panel">
            <div className="section-head">
              <div>
                <h2 id="activity-title">سجل النشاط</h2>
                <p>سجل تأسيسي تعريفي ثابت — لا توجد أحداث تشغيل حية</p>
              </div>
              <span className="tag">تعريفي</span>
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
              <p>حدود الصلاحيات المعتمدة في ميثاق التشغيل — مجانية أولًا وبموافقة بشرية للمخاطر</p>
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
            حدود إلزامية: الدور القانوني مساعد بحث وصياغة أولية فقط وليس محاميًا؛ القرارات القانونية الحساسة تُحال
            إلى مستشار قانوني مرخص. النشر الاجتماعي والمراسلات الخارجية والإنفاق والوصول إلى بيانات العملاء أو
            الإنتاج تبقى بموافقة بشرية صريحة.
          </p>
        </section>

        <footer>
          <span>© E‑VORA AI Operations</span>
          <span>الاستقلالية: آمنة • الميزانية: مجانية أولًا • الإنتاج: محمي</span>
        </footer>
      </section>
    </main>
  );
}
