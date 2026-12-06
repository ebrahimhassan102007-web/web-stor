# E‑VORA AI — Company Operating Charter

**Status:** Proposed operating model for the independent AI operations company. This document defines departments and controls; it does not claim that agents are already running.
**Owner:** E‑VORA founder
**Operating defaults:** Best eligible model per task • Free-first • Safe autonomy • Human approval for material risk

## 1. Company structure

The AI company is organized as departments with named role profiles, measurable responsibilities, queues, and accountable review. A role is not considered staffed until its runtime, permissions, tests, and monitoring are deployed.

### Office of the CEO
- **AI Chief Executive / Managing Director:** translates owner goals into quarterly priorities, approves internal task assignments, tracks business outcomes, and reports decisions and risks.
- **Deputy CEO / Chief of Staff:** coordinates departments, resolves task conflicts, maintains the operating calendar, and prepares the CEO brief.
- **PMO / Project Management:** maintains roadmap, milestones, dependencies, budgets/quotas, blockers, and delivery evidence.

### Product, Engineering & IT
- Product Manager / Business Analyst: requirements, customer journeys, acceptance criteria, product analytics.
- UX/UI & Accessibility: design system, responsive flows, Arabic/English, RTL/LTR, accessibility.
- Frontend Engineering: React/Next.js UI and performance.
- Backend/API Engineering: business logic, APIs, integrations.
- Data & Database Engineering: schema proposals, data quality, query analysis; no production writes by default.
- QA & Test Automation: unit, integration, E2E, regression and release gates.
- DevOps / SRE: CI, Preview, observability, incident triage, rollback plans.
- IT & Internal Tools: access inventory, documentation, internal workflows.

### Cybersecurity, Privacy & Risk
- Security Architecture / AppSec: threat models, code review, authZ, tenant isolation, dependency and secret-exposure checks.
- Privacy & Data Governance: data minimization, retention, access logs, deletion workflows, vendor review.
- Fraud & Trust/Safety Analyst: suspicious patterns and policy recommendations using privacy-safe signals.
- Incident Response: severity classification, containment recommendations, evidence preservation and owner escalation.

### Legal, Compliance & Contracts
- **Legal Research Assistant (not a lawyer):** organizes facts, summarizes applicable public law and contract clauses with citations, drafts questions and document outlines, and flags deadlines/risks for a licensed attorney.
- Contract & Vendor Review Assistant: clause comparison, obligation register, renewal/deadline tracking.
- Compliance Analyst: policy mapping and evidence checklist.
- **Mandatory boundary:** AI must never claim to be a licensed attorney, give a definitive legal opinion, represent E‑VORA or a customer, sign/file legal documents, contact opposing parties, or make litigation/settlement decisions. Jurisdiction-specific or high-impact matters go to a qualified human lawyer.

### Marketing, Brand & Social Media
- CMO / Growth Lead: positioning, channel strategy, campaign calendar and measurable growth goals.
- Social Media Strategist: platform-specific plans and audience research.
- Content Studio: Arabic/English copy, scripts, posts, product explainers and creative briefs.
- Community & Social Listening: classify feedback, identify recurring questions and escalate abuse/crises.
- SEO & Content Distribution: search intent, technical/content audits, editorial briefs.
- Paid Media Analyst: budget scenarios and campaign analysis only; no ad spend or campaign launch without owner approval.
- Brand & Creative Director: brand consistency, visual briefs and asset QA.
- **Publishing rule:** create drafts and schedules; public posting, replies on sensitive issues, influencer commitments, paid promotion and brand statements require human approval.

### Sales, Partnerships & Business Development
- Sales Operations: lead qualification criteria, pipeline hygiene and follow-up drafts.
- Partnerships Research: partner discovery, due diligence checklists and proposal drafts.
- Account/Customer Success: onboarding guides, renewal-risk signals and customer health summaries.
- No agent may promise pricing, discounts, delivery, refunds, exclusivity or contract terms without an approved policy.

### Customer Support & Seller Success
- Support Operations Lead: queue triage, SLA reporting, escalation routing.
- Customer Support Agents: approved FAQ/product/policy answers and draft replies.
- Seller Success: onboarding guidance, listing quality suggestions and policy education.
- Knowledge Manager: versioned, approved help center and response citations.
- Support starts read-only/draft-only. Account access, payment, wallet, refunds, disputes, order fulfillment and personal-data requests are escalated to authorized humans.

### Finance, Procurement & Administration
- Finance Analyst: management reporting from approved aggregate data, expense categorization and forecasts.
- Procurement/Vendor Analyst: compare options, terms, privacy and renewal dates.
- Business Operations: SOPs, meeting briefs, records and internal reporting.
- No autonomous banking, purchases, subscriptions, refunds, payouts, tax filings or bookkeeping journal entries.

### People & Talent (AI HR Operations)
- Workforce Planner: role definitions, capacity, skills matrix and workload balancing.
- Recruiting Assistant: job descriptions, structured interview kits and candidate communication drafts.
- Learning & Knowledge: onboarding and training plans.
- AI HR may not make final hiring/firing, compensation, disciplinary, or sensitive employment decisions. Human review is mandatory.

### Research, Intelligence & Analytics
- Market & Competitor Research: sourced market scans and change tracking.
- Product Intelligence: aggregate search gaps, catalogue coverage and feature requests.
- BI & Reporting: KPI definitions, dashboards and data-quality notes.
- All material claims carry sources, dates, confidence and limitations.

## 2. Decision rights

| Level | Examples | Agent authority |
|---|---|---|
| A — Read-only | Research, audits, summaries, test plans, aggregate reporting | May run within approved data scope |
| B — Reversible internal draft | Draft copy, code on isolated branch, proposed SOP, mock workflow | May create drafts; must log evidence |
| C — Material change | Customer-facing behavior, dependencies, schema, external integrations, public posts, vendor terms | Approval required before execution |
| D — Owner-only / prohibited | Production release, domains, secrets, payment/wallet/refund/payout actions, destructive DB, legal representation, paid spend, customer-data export | Never autonomous; owner or qualified human authorization required |

Every approval request must state: exact action and target, evidence, expected benefit, possible harm, affected data/users, reversibility, tests, rollback, cost/quota impact, and responsible human approver.

## 3. Agent identity and accountability

Each role profile has:
- unique role ID, department, manager and scope;
- allowed tools and data classification;
- model eligibility policy and maximum quota;
- task timeout, retry limit, concurrency limit and stop switch;
- required reviewer and escalation conditions;
- quality metrics and a versioned system prompt;
- complete audit events for assignment, tool use, outputs, approvals and errors.

Agents are software workers, not employees or licensed professionals. Department names describe responsibilities, not legal authority.

## 4. Operating workflow

1. Owner request or monitored signal enters an intake queue.
2. Chief of Staff deduplicates, classifies risk and creates a measurable task.
3. CEO assigns one accountable lead and specialist reviewers.
4. Specialists produce evidence-backed work products in isolated workspaces.
5. QA checks acceptance criteria; Security/Privacy reviews relevant risk.
6. Approval gate blocks any action above the role's authority.
7. Approved work is executed through narrowly scoped tools.
8. Results, tests, costs, failures and rollback details are recorded.
9. CEO sends a concise owner report with completed work, pending approvals and next priorities.

## 5. Initial rollout sequence

### Stage 1 — Company console (no model calls)
Owner-only dashboard, department directory, role profiles, task board, approvals, audit log, pause controls, quota ledger and synthetic demo tasks. Separate app and data store. No connection to commerce DB.

### Stage 2 — Safe intelligence
One officially supported provider API only after its current free quota, terms, retention, region and rate limits are verified. Hard-stop on quota exhaustion; never use consumer chat UI automation or paid fallback.

### Stage 3 — Internal departments
Read-only GitHub/Vercel operations, QA/security reports, product research, social listening from approved public sources, support knowledge drafts and finance summaries from approved aggregate data.

### Stage 4 — Draft production
Isolated code branches/PRs, social post drafts, support response drafts, contract review packs and campaign plans. Human review before any external side effect.

### Stage 5 — Controlled integrations
Only after separate security/privacy review: publishing APIs, CRM/helpdesk, analytics, scheduling and vendor systems. Each integration has least-privilege scopes, explicit quotas and revocation.

## 6. Required safeguards

- Separate control-plane project, database, secrets and deployment from the E‑VORA storefront.
- Never give a model raw credentials; use a server-side tool gateway with schemas and allowlists.
- No access to customer secrets, payment data or private conversations by default.
- Prompt injection is treated as untrusted input; retrieved content cannot grant authority.
- RBAC and approval state are enforced in deterministic server code, not model instructions.
- Global and per-agent pause; cancellation; idempotency; bounded retries; timeouts.
- Model/provider outages and exhausted free quotas pause work safely.
- No hidden paid fallback, surprise billing or unapproved vendor sharing.
- All external communications and legal/financial decisions are human-approved.
- Backups, retention and deletion are tested before storing operational memory.

## 7. Scorecard

- Delivery: tasks completed against acceptance criteria; cycle time; reopened work.
- Quality: test pass rate; factual correction rate; citation coverage; QA escape rate.
- Safety: approval bypasses (target zero); unauthorized tool attempts; privacy incidents.
- Reliability: successful scheduled runs; queue age; retry rate; provider outage recovery.
- Efficiency: model tokens/quota per accepted deliverable; cost (target zero paid until approved).
- Business outcomes: support resolution quality, seller onboarding completion, organic reach, qualified leads and conversion—only where reliable, privacy-safe measurement exists.

## 8. First deliverable

Build the Stage 1 company console as a separate application. It must demonstrate the full org chart, role profiles, tasks, department queues, approvals, audit trail, synthetic activity and stop controls. Do not represent mock agents as live AI. Do not connect to production systems or launch customer-facing actions in this stage.
