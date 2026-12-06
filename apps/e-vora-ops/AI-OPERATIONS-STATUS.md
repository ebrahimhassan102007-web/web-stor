# E-VORA AI Operations — Single-Employee Runtime

## Current operational boundary

This application (`apps/e-vora-ops`) runs independently from the E-VORA storefront.

- **Active staffing**: 1 real operational employee only (`emp-qa-01` — `ops-qa-auditor`, QA & Operations Auditor).
- **Allowed model providers**: `coordinator`, `free-model`, and `gemini-free` (free-only policy, hard-stop on quota exhaustion, zero paid fallback).
- **Explicitly blocked providers**: `claude`, `anthropic`, `openai`, and any paid API or billing fallback.
- **Persistent isolated memory**: task summaries and approved SOPs only, stored in the isolated ops state store (`.ops-state.json` or `/tmp/e-vora-ops-state.json`) with automatic secret redaction and owner delete/clear controls.
- **Endpoints**:
  - `GET /api/health/providers` — reports configured environment keys without disclosing secret values and without making paid calls.
  - `GET /api/ops/state` — returns the single employee contract, tasks, runs, persistent memory, approvals, quota ledger, and audit trail.
  - `POST /api/ops/tasks` — creates a deduplicated task guarded against prompt injection and blocked providers.
  - `POST /api/ops/employee/run` — executes a task under the employee's tool allowlist, free quota guard, and kill-switch checks.
  - `POST /api/ops/approvals` — records owner approval or rejection decisions.
  - `POST /api/ops/controls` — toggles global/employee kill switches and manages memory entries.

## Strict project isolation

- No connection to the storefront commerce database (`DATABASE_URL`), payments, wallets, fulfillment vault, or production storefront deployments.
- No autonomous production deploys, schema migrations, or external publishing.
