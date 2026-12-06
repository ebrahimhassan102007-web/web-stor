/**
 * Static, dependency-free definitions and HTML audit for the isolated
 * E-VORA AI operations console.
 *
 * Phase 0/1 boundary: everything here is synthetic/declarative copy from the
 * approved company charter. Nothing calls a model, database, payment rail or
 * external service.
 */

export type Tone = "slate" | "blue" | "amber" | "violet" | "teal";

export const OPS_SECTIONS = [
  { id: "overview", icon: "◫", label: "نظرة عامة" },
  { id: "departments", icon: "▦", label: "الأقسام والموظفون" },
  { id: "tasks", icon: "☷", label: "المهام والمشروعات" },
  { id: "approvals", icon: "♧", label: "الموافقات" },
  { id: "activity", icon: "◷", label: "سجل النشاط" },
  { id: "policies", icon: "⚙", label: "الإعدادات والسياسات" },
] as const;

export const DEPARTMENTS = [
  { slug: "executive", name: "الإدارة التنفيذية", roles: "CEO • Chief of Staff • PMO", status: "تنسيق", tone: "slate" },
  { slug: "product-engineering", name: "المنتج والهندسة", roles: "Product • Frontend • Backend • Data", status: "مخطط", tone: "blue" },
  { slug: "quality-assurance", name: "الجودة والاختبارات", roles: "QA • Automation • Accessibility", status: "مخطط", tone: "blue" },
  { slug: "security-privacy", name: "الأمن والخصوصية", roles: "AppSec • Privacy • Incident Response", status: "مراجعة", tone: "amber" },
  { slug: "legal-compliance", name: "القانون والامتثال", roles: "Legal Research • Contracts • Compliance", status: "مراجعة بشرية", tone: "amber" },
  { slug: "marketing-social", name: "التسويق والسوشيال", roles: "CMO • Social • Content • SEO • Creative", status: "مخطط", tone: "violet" },
  { slug: "sales-partnerships", name: "المبيعات والشراكات", roles: "Sales Ops • Partnerships • Success", status: "مخطط", tone: "violet" },
  { slug: "support-sellers", name: "خدمة العملاء والتجار", roles: "Support • Seller Success • Knowledge", status: "مخطط", tone: "teal" },
  { slug: "finance-procurement", name: "المالية والمشتريات", roles: "Finance • Procurement • Operations", status: "مخطط", tone: "teal" },
  { slug: "people-hr", name: "الموارد البشرية", roles: "Workforce • Recruiting • Learning", status: "مخطط", tone: "slate" },
  { slug: "research-analytics", name: "البحث والتحليلات", roles: "Market Intel • BI • Product Insights", status: "مخطط", tone: "blue" },
  { slug: "ops-infrastructure", name: "التشغيل والبنية التحتية", roles: "DevOps • SRE • IT • Monitoring", status: "مخطط", tone: "slate" },
] as const satisfies readonly { slug: string; name: string; roles: string; status: string; tone: Tone }[];

export const FOUNDATION_QUEUE = [
  { task: "تأسيس مركز القيادة", deptSlug: "executive", dept: "الإدارة التنفيذية", priority: "عالية", status: "قيد البناء" },
  { task: "تصميم صلاحيات وأدوار الوكلاء", deptSlug: "security-privacy", dept: "الأمن والخصوصية", priority: "عالية", status: "بانتظار التنفيذ" },
  { task: "خطة المحتوى والسوشيال", deptSlug: "marketing-social", dept: "التسويق والسوشيال", priority: "متوسطة", status: "بانتظار التنفيذ" },
  { task: "قاعدة المعرفة لخدمة العملاء", deptSlug: "support-sellers", dept: "خدمة العملاء والتجار", priority: "متوسطة", status: "بانتظار التنفيذ" },
] as const;

export function departmentAnchor(slug: string): string {
  return `dept-${slug}`;
}

export type ConsoleAudit = {
  ok: boolean;
  anchorCount: number;
  missingTargets: string[];
  anchorsWithoutHref: number;
  externalAssetUrls: string[];
  missingRequiredIds: string[];
  rtlArabic: boolean;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Audit server-rendered console HTML:
 *  - every in-page `href="#…"` resolves to a rendered `id="…"`;
 *  - no `<a>` tag is missing an `href`;
 *  - no external asset (`src`/`href`/`srcset` on link, script, img, source, iframe)
 *    leaves the deployment;
 *  - every section and department anchor is present, and the document is ar/RTL.
 */
export function auditConsoleHtml(html: string): ConsoleAudit {
  const ids = new Set<string>();
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) {
    if (match[1]) ids.add(decodeEntities(match[1]));
  }

  const missingTargets = new Set<string>();
  let anchorCount = 0;
  let anchorsWithoutHref = 0;
  for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = match[1] ?? "";
    const href = /\shref="([^"]*)"/i.exec(attrs)?.[1];
    if (href === undefined) {
      anchorsWithoutHref += 1;
      continue;
    }
    anchorCount += 1;
    const decoded = decodeEntities(href);
    if (decoded.startsWith("#")) {
      const target = decoded.slice(1);
      if (!target || !ids.has(target)) missingTargets.add(decoded);
    }
  }

  const externalAssetUrls = new Set<string>();
  const assetTagPattern = /<(?:link|script|img|source|iframe)\b[^>]*>/gi;
  for (const tagMatch of html.matchAll(assetTagPattern)) {
    const tag = tagMatch[0];
    for (const attrMatch of tag.matchAll(/\s(?:src|href)="(https?:\/\/[^"]+)"/gi)) {
      if (attrMatch[1]) externalAssetUrls.add(attrMatch[1]);
    }
    for (const srcsetMatch of tag.matchAll(/\ssrcset="([^"]+)"/gi)) {
      for (const candidate of (srcsetMatch[1] ?? "").split(",")) {
        const url = candidate.trim().split(/\s+/)[0] ?? "";
        if (/^https?:\/\//i.test(url)) externalAssetUrls.add(url);
      }
    }
  }

  const requiredIds = [
    ...OPS_SECTIONS.map((section) => section.id),
    ...DEPARTMENTS.map((department) => departmentAnchor(department.slug)),
  ];
  const missingRequiredIds = requiredIds.filter((id) => !ids.has(id));
  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] ?? "";
  const rtlArabic = /\blang="ar"/i.test(htmlTag) && /\bdir="rtl"/i.test(htmlTag);

  return {
    ok:
      anchorCount > 0 &&
      missingTargets.size === 0 &&
      anchorsWithoutHref === 0 &&
      externalAssetUrls.size === 0 &&
      missingRequiredIds.length === 0 &&
      rtlArabic,
    anchorCount,
    missingTargets: [...missingTargets].sort(),
    anchorsWithoutHref,
    externalAssetUrls: [...externalAssetUrls].sort(),
    missingRequiredIds,
    rtlArabic,
  };
}
