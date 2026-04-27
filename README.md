# Support Triage Copilot

An ops intelligence engine that automates the first layer of B2B SaaS support triage: intake → classify → prioritize → route → escalate → explain.

Built as a proof-of-concept for a reusable decision-support pattern. Support operations is the initial wedge; the architecture is designed to transfer to any operational workflow that requires structured intake and routing decisions.

---

## What it does

Given a support ticket (product area, customer tier, subject, description), the system returns:

| Field | Description |
|---|---|
| `priority` | `low` / `medium` / `high` / `critical` |
| `route` | Which team handles it (`billing`, `incident_response`, `trust_safety`, etc.) |
| `escalate` | Boolean — does this need manager/specialist involvement? |
| `initial_response` | Draft first reply to the customer |
| `reasoning_summary` | Internal one-line explanation of the decisions |

---

## Results

Evaluated against 50 synthetic B2B SaaS tickets across 10 product areas and 4 customer tiers.

### Accuracy by provider and prompt version

| Provider | Prompt | Priority | Route | Escalate | **Overall** |
|---|---|---|---|---|---|
| Rule-based (mock) | baseline | 54.0% | 70.0% | 64.0% | **62.7%** |
| GPT-4o-mini | v1 | 64.0% | 74.0% | 72.0% | **70.0%** |
| GPT-4o-mini | **v2** | **70.0%** | **90.0%** | **72.0%** | **77.3%** |

### Key findings

- **Route accuracy improved from 74% → 90%** between prompt v1 and v2 by replacing a flat list of route options with an explicit ordered decision tree in the prompt.
- **Onboarding area reached 100%** across all three dimensions after correcting the routing taxonomy (`onboarding` product area → `customer_success` team, not `onboarding` queue).
- **Performance and security areas reached 80%+** priority accuracy in v2 vs 40-60% in v1.
- Remaining errors are concentrated in **ambiguous tier/severity combinations** (e.g., single-user auth failures where reasonable analysts disagree on `medium` vs `high`).

### Per-area breakdown (v2 prompt, GPT-4o-mini)

| Area | Priority | Route | Escalate |
|---|---|---|---|
| account | 33% | 100% | 83% |
| api | 67% | 100% | 67% |
| audio_generation | 83% | 67% | 100% |
| billing | 67% | 100% | 33% |
| compliance | 67% | 100% | 67% |
| developer_experience | 50% | 50% | 100% |
| integrations | 60% | 80% | 60% |
| **onboarding** | **100%** | **100%** | **100%** |
| **performance** | **100%** | **100%** | 80% |
| security | 80% | 80% | 60% |

---

## Architecture

```
ticket in
    │
    ▼
intake (normalize & validate)
    │
    ▼
classify — single LLM call with structured prompt
    │        returns: priority, route, escalate, response, reasoning
    ▼
validate (schema check)
    │
    ▼
results/run_<timestamp>.jsonl
    │
    ▼
eval (accuracy vs expected_* fields)
```

Two interchangeable providers behind the same interface:

| Provider | Usage |
|---|---|
| `mock.js` | Rule-based, no API key, deterministic baseline |
| `llm.js` | OpenAI-compatible API (tested with GitHub Models free tier) |

---

## Stack

- **Runtime:** Node.js 22
- **LLM API:** OpenAI SDK v4 — compatible with OpenAI and GitHub Models
- **Data:** 50 synthetic JSONL tickets (zero real customer data)
- **Eval:** Custom accuracy script, exact-match on `priority`, `route`, `escalate`

---

## Run it

**Prerequisites:** Node.js 18+

```bash
git clone https://github.com/KrisEnigma/support-triage-copilot
cd support-triage-copilot
npm install
```

**Run with rule-based mock (no API key needed):**
```bash
node src/pipeline.js --mock
node src/eval.js results/<run_file>.jsonl
```

**Run with GPT-4o-mini via GitHub Models (free):**
```bash
# Get a token at github.com/settings/tokens (no scopes needed)
export GITHUB_TOKEN=<your_token>
node src/pipeline.js
node src/eval.js results/<run_file>.jsonl
```

**Run with OpenAI directly:**
```bash
export OPENAI_API_KEY=sk-...
node src/pipeline.js --model gpt-4o
```

**Options:**
```
--mock          Force rule-based provider
--limit N       Process only first N tickets
--model <name>  Override model (default: gpt-4o-mini)
```

---

## Dataset

50 synthetic B2B SaaS support tickets in `data/synthetic/tickets_seed.jsonl`.

Each ticket has `expected_priority`, `expected_route`, and `expected_escalate` fields — human-labeled ground truth used for eval.

Product areas covered: `billing`, `api`, `account`, `compliance`, `audio_generation`, `developer_experience`, `security`, `performance`, `onboarding`, `integrations`.

Customer tiers: `starter`, `pro`, `business`, `enterprise`.

---

## What's next (V2)

- [ ] Few-shot examples in prompt (top N mismatches as in-context corrections)
- [ ] RAG over KB articles for `initial_response` grounding
- [ ] Webhook adapter for real ticket sources (Zendesk / Intercom)
- [ ] Per-ticket confidence scores
- [ ] Human correction loop feeding back into examples

---

## Why this exists

I built this to prove a pattern, not a product: **structured LLM-assisted decision-making on operational intake workflows**. Support triage is a high-signal domain because decisions are measurable, ground truth is available, and the stakes of mis-routing are real. The same intake → classify → route → escalate → explain pattern applies to any ops workflow where humans currently make judgment calls under time pressure.
