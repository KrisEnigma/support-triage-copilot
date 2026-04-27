# Support Triage Copilot — V1 Architecture

**Date:** 2026-04-27  
**Goal:** Prove the core pattern works on synthetic data before touching real integrations.

---

## Core Pattern

```
ticket in → intake → classify/prioritize/route/escalate → explain → structured output
```

Every step is a function. The pipeline orchestrates them sequentially. Swapping the LLM provider or input source does not change the modules.

---

## Module Map

| Module | Input | Output | Notes |
|---|---|---|---|
| **intake** | raw JSONL line | normalized `Ticket` object | validates required fields |
| **classify** | `Ticket` | LLM call → raw JSON | single call, returns all decisions |
| **validate** | raw JSON | `TriageOutput` | checks against schema |
| **eval** | `TriageOutput` + `expected_*` fields | accuracy metrics | priority / route / escalate |

> V1 combines classify + prioritize + route + escalate + explain into **one LLM call**. This is intentional: fewer round-trips, easier to debug. Decompose in V2 if needed.

---

## Data Contracts

### Ticket (input)
```json
{
  "ticket_id": "T-001",
  "product_area": "billing",
  "customer_tier": "pro",
  "subject": "Charged twice after upgrading plan",
  "description": "..."
}
```

### TriageOutput (output) — matches `triage-output-schema.json`
```json
{
  "ticket_id": "T-001",
  "priority": "high",
  "route": "billing",
  "escalate": false,
  "initial_response": "...",
  "reasoning_summary": "..."
}
```

---

## Providers

Two interchangeable providers behind the same interface:

```
callLLM(prompt: string) → Promise<string>
```

| Provider | When to use |
|---|---|
| `mock.js` | No API key / fast iteration / deterministic baseline |
| `llm.js` | `OPENAI_API_KEY` present, real LLM calls |

Active provider selected at startup via `--mock` flag or absence of env var.

---

## Routing Taxonomy

```
billing              → billing team
technical_support    → tier-1 engineering
account_support      → account ops
developer_support    → DevRel / SDK help
legal_ops            → compliance, DPA, GDPR
trust_safety         → ToS, abuse, content policy
security_ops         → credentials, breaches
incident_response    → active outages
onboarding           → setup, activation
customer_success     → renewal, health, upsell signals
```

---

## CLI Interface

```bash
# Run full pipeline (uses mock if no API key set)
node src/pipeline.js

# Limit to first N tickets
node src/pipeline.js --limit 10

# Force mock even with API key present
node src/pipeline.js --mock

# Run accuracy eval on a results file
node src/eval.js results/run_<timestamp>.jsonl
```

---

## Results Storage

Each run writes to `results/run_{ISO_TIMESTAMP}.jsonl` — one JSON line per ticket.

```jsonl
{"ticket_id":"T-001","priority":"high","route":"billing","escalate":false,"initial_response":"...","reasoning_summary":"..."}
```

---

## Eval Metrics (V1)

For each of `priority`, `route`, `escalate`:
- **Exact match accuracy** (vs `expected_*` fields in tickets_seed.jsonl)
- **Confusion pairs** for priority (e.g. predicted `medium`, expected `high`)

Target baseline to beat: **≥ 70% accuracy across all three dimensions** using mock provider.  
Stretch: **≥ 85%** with real LLM.

---

## What V2 Adds

- Real input sources (Zendesk / Intercom webhook)
- Knowledge retrieval (RAG over KB articles)
- Per-ticket confidence scores
- Human-in-the-loop corrections fed back as few-shot examples
- Separate classify step from explain step (latency optimization)
