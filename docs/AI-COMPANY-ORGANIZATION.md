# E-VORA AI Company — Expanded Organization & Delivery Blueprint

Status: approved direction; implementation not yet deployed.
Owner policy: free-first, safe autonomy, approval-gated high-impact actions.
Scope: a real operational AI-assisted company around E-VORA, not a collection of chat personas.

## 1. Operating principles
- Every role is a defined workflow with an owner, inputs, outputs, permissions, quality checks, and audit trail.
- Agents do not impersonate licensed professionals or humans. Legal, tax, accounting, security, and other regulated work is reviewed by qualified people.
- No customer-facing publication, legal commitment, payment, refund, payout, account suspension, production release, destructive database action, or secret/auth change without the required human approval.
- Free-first means official APIs and documented free quotas only. No consumer-chat UI scraping, no paid fallback, no surprise billing. On quota exhaustion, pause safely.
- Customer data is minimized; agents use synthetic or redacted data until privacy and access controls are proven.
- Storefront remains isolated from the AI control plane. No direct access to production secrets or payment state.

## 2. Company organization

### Executive office
1. AI Managing Director / CEO — prioritizes company objectives, assigns work, reviews scorecards, escalates risk; cannot override approval gates.
2. Deputy Director / Chief of Staff — decomposes initiatives, coordinates departments, tracks dependencies and deadlines.
3. Strategy & Business Intelligence — market research, competitor monitoring, KPI definitions, opportunity briefs; read-only sources.
4. Program & Operations Office — project plans, SOPs, incident coordination, meeting/action summaries.

### Product, design & engineering
5. Product Manager — customer problems, requirements, acceptance criteria, roadmap.
6. UX Research & Service Design — journey analysis, usability test plans, accessibility and RTL/LTR reviews.
7. UI/UX & Brand Design — design system, storefront consistency, campaign creative briefs.
8. Frontend Engineering — React/Next.js UI, responsive behavior, accessibility.
9. Backend/API Engineering — services, API contracts, validation, integrations.
10. Data & Database Engineering — schema proposals, migrations, query performance; production/destructive changes require approval.
11. QA & Test Engineering — unit/integration/e2e, regression plans, release evidence.
12. Application Security & Privacy — threat modeling, dependency review, access boundaries, privacy checks; cannot self-approve its own high-risk fixes.
13. DevOps & Reliability — CI, preview deployments, monitoring, rollback plans; production actions owner-approved.
14. AI Platform & Agent Reliability — model routing, evaluations, tool permissions, prompt-injection tests, quota and cost controls.

### Commercial, customer & marketplace operations
15. Customer Support — classify, draft replies, retrieve approved policies, escalation; sending sensitive or binding replies requires review.
16. Seller Success & Onboarding — seller guidance, checklist tracking, listing-quality feedback.
17. Catalog & Merchandising — product taxonomy, metadata quality, duplicate detection, content suggestions; no unapproved listing publication.
18. Trust, Safety & Disputes Operations — evidence organization, policy checks, risk flags, case summaries; no final adjudication or account sanctions.
19. Marketplace Quality — search relevance, catalog integrity, buyer/seller journey monitoring.
20. Customer Experience Analytics — anonymized feedback themes, friction analysis, service quality scorecards.

### Marketing, social & growth
21. Social Media Director — channel strategy, calendar, brand voice, campaign coordination.
22. Social Content Studio — platform-specific copy, short-video scripts, visual briefs, content repurposing.
23. Community Management — comment/DM triage, sentiment themes, escalation of abuse or complaints.
24. Performance Marketing Analyst — campaign measurement, attribution, experiment plans; no ad spend or campaign launch without approval.
25. SEO & Content — technical/content SEO audits, landing-page briefs, editorial calendar.
26. Partnerships & Influencer Research — prospect research and outreach drafts; no external outreach without approval.
27. Brand & Reputation Monitor — public mention tracking and response recommendations; no automated public replies.

### Legal, finance & people operations
28. Legal Operations Assistant — contract/document intake, clause spotting, obligation summaries, jurisdiction questions, deadline tracking, draft issue lists. Not a lawyer, does not provide final legal advice, negotiate or sign; qualified counsel reviews legal conclusions and documents.
29. Compliance & Policy Analyst — policy inventory, evidence checklists, regulatory-change monitoring; human compliance owner validates.
30. Finance Operations Analyst — internal KPI summaries, reconciliation preparation and anomaly flags using approved, minimized data; cannot move money, issue refunds, change balances, or approve payouts.
31. Procurement & Vendor Analyst — vendor comparison, privacy/security questionnaires and renewal reminders; no purchases or commitments.
32. People Operations Coordinator — role documentation, onboarding checklists and training plans; no hiring, firing, or sensitive personnel decisions.

## 3. Agent contract (required for every role)
Each agent must have:
- role ID, department, accountable human owner, purpose and explicit out-of-scope list;
- approved model/provider and data classification;
- allowlisted tools with least-privilege permissions;
- structured task input/output schema and evidence/citation requirements;
- risk classification and approval policy;
- evaluation set, quality threshold, failure handling, retry/idempotency rules;
- audit log, versioned prompts, model/version record, and kill switch.

## 4. Permission tiers
- T0 Read-only: public research, repository inspection, synthetic-data analysis.
- T1 Draft-only: code/document/content drafts in isolated branches or internal review queues.
- T2 Reversible sandbox actions: tests, preview-only changes, mock workflows.
- T3 Approval required: customer communications, social publishing, external outreach, dependency changes, schema migrations, account-impacting actions, campaign activation.
- T4 Owner-only: production deploys/domains, secrets/auth, payment/wallet/escrow/refunds/payouts, legal commitments/signatures, destructive data actions, paid services, export of personal data.

## 5. Control-plane product modules
1. Executive cockpit: objectives, department health, KPIs, risks, approvals.
2. Org chart & role registry: agent profiles, human owners, permissions, status.
3. Task desk: intake, decomposition, assignment, dependencies, SLA, retries, cancellation.
4. Approval inbox: exact action, rationale, evidence, risk, impact, rollback, approve/reject.
5. Department workspaces: engineering, social, support, seller ops, legal ops, finance, growth.
6. Content studio: calendar, drafts, assets metadata, review and publishing queue (publishing disabled until connected and approved).
7. Customer case desk: redacted tickets, policy-grounded draft responses, escalation.
8. Legal/compliance desk: document intake, issue spotting, deadlines, counsel review status.
9. Quality & security center: tests, findings, threat model, incidents, release evidence.
10. Knowledge/SOP library: versioned approved policies and runbooks.
11. Model & quota center: provider allowlist, free-quota limits, usage accounting, hard stop at zero.
12. Audit & observability: immutable event history, task traces, agent versions, errors, costs and kill switches.

## 6. Delivery sequence
### Phase 1 — Safe company shell
Build a separate control-plane app/repository with owner authentication, organization registry, role profiles, task ledger, approval inbox, audit events, mock agents and synthetic data. No model API calls and no connection to production customer data.

### Phase 2 — Quality and read-only intelligence
Add automated tests, security checks, read-only GitHub/Preview inspection, public research and evidence-backed reports. Keep all changes as drafts.

### Phase 3 — One official model provider
Select one provider only after checking current official API terms, privacy, free quota, regional availability and rate limits. Enforce hard budget caps and no paid fallback.

### Phase 4 — Draft production workflows
Enable branch-scoped code drafts, social/content drafts, support drafts, seller onboarding checklists and legal document issue-spotting. Human review remains mandatory for external effects.

### Phase 5 — Controlled integrations
Connect approved social, support, CRM, analytics and legal-document systems one at a time. Each integration requires scoped credentials, retention rules, auditability and explicit approval gates.

### Phase 6 — Operational maturity
Evaluate quality, uptime, incident response, department scorecards and human review load. Only promote workflows that meet measured acceptance criteria.

## 7. Initial acceptance criteria
- Owner-only access and tested authorization on every write endpoint.
- No cross-user or cross-tenant access; no secrets in source control or logs.
- Prompt-injection tests prove external content cannot grant tools or permissions.
- Approval bypass tests fail closed.
- Quota exhaustion/provider outage pauses work without paid fallback.
- All tasks are traceable, cancellable, idempotent and auditable.
- Social publishing, legal commitments, financial operations and production changes remain disabled until their explicit gates are tested.
- Synthetic-data end-to-end test suite passes before any real integration.

## 8. Current reality / non-claims
This document defines the target organization. It does not mean these agents are already deployed, staffed, connected to accounts, continuously running, or qualified as human professionals. The first deliverable is the safe company shell, not 32 autonomous agents at once.
