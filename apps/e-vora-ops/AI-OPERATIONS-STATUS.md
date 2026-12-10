# E-VORA AI Operations — Runtime Foundation

## Current runtime boundary

The provider status endpoint is available at `/api/health/providers`.

- It reports whether the four expected Preview environment variables are present.
- It never returns secret values, prefixes, lengths, or hashes.
- It does not contact Arena, DeepSeek, Free Model, or Gemini.
- It cannot spend API credits or trigger paid inference.
- Every provider is reported as `not-tested` until a separately approved, bounded connection test exists.

## Provider registry

| Provider | Environment variable | Intended responsibility |
| --- | --- | --- |
| Arena | `ARENA_API_KEY` | Coordination / executive routing |
| DeepSeek | `DEEPSEEK_API_KEY` | Engineering and analysis |
| Free Model | `FREE_MODEL_API_KEY` | Cost-conscious routine work |
| Gemini | `GEMINI_API_KEY` | Research and code review |

## Required next engineering steps

1. Confirm the official API base URL, authentication, and request/response schema for Arena and Free Model. Do not infer either from the product name.
2. Implement provider adapters behind a server-only interface; never expose keys to browser code.
3. Add explicit per-provider model allowlists, timeouts, output limits, and request budgets.
4. Keep paid providers disabled by default. Require an owner-approved switch before any paid inference.
5. Add task records, audit events, retries with bounded limits, and human approval gates before external actions.
6. Add a real connection test for each provider, with a small fixed prompt and clear cost disclosure before the first test.

## Safety boundary

This phase does not connect a database, change authentication, access customer data, send messages, process payments, modify production, or deploy to production. No autonomous tool execution is enabled.
