const departments = [
  ["الإدارة التنفيذية", "CEO • Chief of Staff • PMO", "تنسيق", "slate"],
  ["المنتج والهندسة", "Product • Frontend • Backend • Data", "مخطط", "blue"],
  ["الجودة والاختبارات", "QA • Automation • Accessibility", "مخطط", "blue"],
  ["الأمن والخصوصية", "AppSec • Privacy • Incident Response", "مراجعة", "amber"],
  ["القانون والامتثال", "Legal Research • Contracts • Compliance", "مراجعة بشرية", "amber"],
  ["التسويق والسوشيال", "CMO • Social • Content • SEO • Creative", "مخطط", "violet"],
  ["المبيعات والشراكات", "Sales Ops • Partnerships • Success", "مخطط", "violet"],
  ["خدمة العملاء والتجار", "Support • Seller Success • Knowledge", "مخطط", "teal"],
  ["المالية والمشتريات", "Finance • Procurement • Operations", "مخطط", "teal"],
  ["الموارد البشرية", "Workforce • Recruiting • Learning", "مخطط", "slate"],
  ["البحث والتحليلات", "Market Intel • BI • Product Insights", "مخطط", "blue"],
  ["التشغيل والبنية التحتية", "DevOps • SRE • IT • Monitoring", "مخطط", "slate"],
] as const;

const queue = [
  ["تأسيس مركز القيادة", "الإدارة التنفيذية", "عالية", "قيد البناء"],
  ["تصميم صلاحيات وأدوار الوكلاء", "الأمن والخصوصية", "عالية", "بانتظار التنفيذ"],
  ["خطة المحتوى والسوشيال", "التسويق والسوشيال", "متوسطة", "بانتظار التنفيذ"],
  ["قاعدة المعرفة لخدمة العملاء", "خدمة العملاء والتجار", "متوسطة", "بانتظار التنفيذ"],
];

export default function Home() {
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">E</span><div><b>E‑VORA</b><small>AI COMPANY</small></div></div>
        <div className="side-label">مركز الإدارة</div>
        <a className="nav active">◫　نظرة عامة</a>
        <a className="nav">▦　الأقسام والموظفون</a>
        <a className="nav">☷　المهام والمشروعات</a>
        <a className="nav">♧　الموافقات</a>
        <a className="nav">◷　سجل النشاط</a>
        <a className="nav">⚙　الإعدادات والسياسات</a>
        <div className="sidebar-bottom"><span className="pulse" /> وضع آمن — لا توجد اتصالات AI نشطة</div>
      </aside>
      <section className="content">
        <header className="topbar"><div><span className="eyebrow">E‑VORA GROUP / COMMAND CENTER</span><h1>مركز قيادة الشركة</h1><p>إدارة الأقسام والمهام والقرارات من مكان واحد</p></div><div className="owner"><span className="owner-dot">م</span><div><b>المالك</b><small>صلاحية المراجعة النهائية</small></div></div></header>
        <div className="notice"><b>نسخة تأسيسية تجريبية</b><span>البيانات المعروضة تعريفية وليست موظفين AI يعملون فعليًا. لا توجد نماذج متصلة أو إجراءات خارجية مفعّلة.</span></div>
        <div className="stats">
          <article className="stat"><small>الأقسام المعرفة</small><strong>12</strong><span>هيكل الشركة المقترح</span></article>
          <article className="stat"><small>ملفات الأدوار</small><strong>—</strong><span>سيتم تفعيلها تدريجيًا</span></article>
          <article className="stat"><small>مهام قيد التنفيذ</small><strong>01</strong><span>تأسيس لوحة القيادة</span></article>
          <article className="stat"><small>موافقات معلقة</small><strong>00</strong><span>لا توجد إجراءات خارجية</span></article>
        </div>
        <div className="section-head"><div><h2>هيكل الشركة</h2><p>كل قسم له مسؤوليات وحدود صلاحيات ومؤشرات أداء</p></div><span className="tag">12 قسمًا</span></div>
        <div className="departments">{departments.map(([name, roles, status, tone]) => <article className="dept" key={name}><div className={`dept-icon ${tone}`}>{name.slice(0,1)}</div><div className="dept-copy"><b>{name}</b><small>{roles}</small></div><span className={`status ${tone}`}>{status}</span></article>)}</div>
        <div className="section-head task-head"><div><h2>أولويات التأسيس</h2><p>قائمة عمل أولية — لا تمثل تشغيلًا آليًا بعد</p></div><span className="tag">4 مهام</span></div>
        <div className="task-table"><div className="task-row task-header"><span>المهمة</span><span>القسم</span><span>الأولوية</span><span>الحالة</span></div>{queue.map(([task, dept, priority, status]) => <div className="task-row" key={task}><b>{task}</b><span>{dept}</span><span>{priority}</span><span className="task-status">{status}</span></div>)}</div>
        <footer>© E‑VORA AI Operations <span>الاستقلالية: آمنة • الميزانية: مجانية أولًا • الإنتاج: محمي</span></footer>
      </section>
    </main>
  );
}
