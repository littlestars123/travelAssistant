# Travel Assistant · DESIGN.md

## 1. Style Anchor

**Product genre:** A premium travel-planning agent console — closer to a calm logistics dashboard (Airbnb itinerary + Linear-style agent traces) than a chat toy.

**Style anchor:** Soft-modern product UI — warm paper canvas, dark ink, one teal accent. Feels like a travel journal crossed with an agent observability panel.

## 2. Palette

| Token | Hex | Use |
|---|---|---|
| bg | `#F6F1E8` | page canvas (warm paper) |
| surface | `#FFFDF8` | cards / chat bubbles |
| ink | `#1C1917` | primary text |
| muted | `#78716C` | secondary text |
| accent | `#0F766E` | CTA / active agent / brand |
| accent-soft | `#CCFBF1` | agent stage pills |
| warn | `#B45309` | fallback / rule mode |
| border | `#E7E0D4` | hairlines |
| night | `#292524` | dark panels / code |

## 3. Typography

- **Latin + UI:** `Inter`, system-ui fallback
- **CJK:** `"PingFang SC", "Microsoft YaHei", "Noto Sans SC"`
- **Display:** 28–36px / 600 — hero title, big numbers
- **Body:** 14–15px / 400 — chat & cards
- **Caption:** 12px / 400 — badges, token counters
- **Mono:** `ui-monospace, Consolas` — token usage, tool args

Scale contrast: large display numbers for budget/days/tokens; compact dense cards for itinerary timeline.

## 4. Layout System

- Desktop: 3-column agent console
  - Left (240px): sessions + memory panel
  - Center (flex): chat + composer
  - Right (360px): structured plan cards (transport / itinerary / weather / culture) + agent trace
- Mobile: single column; plan becomes bottom sheet tabs
- Spacing rhythm: 4 / 8 / 12 / 16 / 24 / 32
- Max density: 3–4 itinerary entries per card row; never more than 1 competing CTA
- Cards: `radius=12`, 1px border, no heavy shadows

## 5. Slide / Page Manifest (product surfaces)

1. **Hero chat** — natural language + form composer
2. **Agent trace** — PLAN → TOOLS → SYNTHESIZE stages, token cost per stage
3. **Plan cards** — transport routes, day timeline, weather outfit, culture stories
4. **Memory panel** — short-term session facts + long-term user memories + compress log
5. **Settings** — LLM base URL / key / model, demo vs live mode

## 6. Signature Moments

1. **Token meter** that visibly drops after context compression (agent cost transparency).
2. **Agent fan-out** visualization: changed-fields only dispatches the specialists that matter.

## 7. Engineering Spec (this deliverable)

### Stack
- Backend: Python 3.11+, FastAPI, LangGraph, SQLite, httpx, pydantic
- Frontend: static Vue 3 (bundled locally) + custom CSS
- LLM: OpenAI-compatible chat completions; demo/rule mode offline fallback

### Architecture principles (fixing reference project gaps)
1. **LLM does not invent data** — tools own facts; LLM plans + expresses.
2. **Context compression (Claude Code style)**
   - Token budget per request
   - History tiers: system → long-term memory facts → session digest → working memory → recent turns
   - Auto-compress when estimated tokens exceed budget
   - Tool results compressed to fact-sheets before any LLM call
3. **Memory layers**
   - Short-term: session messages + last intent/params/plan skeleton
   - Working memory: active trip compact state
   - Long-term: user preferences / past cities / extracted facts (persisted SQLite)
   - Episodic: past trip summaries
   - Recall: keyword/BM25-like scoring, inject only top-k relevant memories
4. **Efficient conversation modes**
   - `create`: full multi-agent fan-out
   - `adjust`: only changed_fields specialists + local recompute
   - `chat/ask`: light completion with memory context only (no specialists)
   - plan cache for identical create params
5. **Observability**: token usage, stages, compress events, tool calls

### Feature coverage
- Transport multi-mode routes (train/night/flight/ferry/cruise)
- Day-by-day itinerary + budget
- Weather + outfit bands + gear
- Culture stories
- Multi-turn adjust (date/days/budget/transport/food/attraction)
- Dynamic out-of-library cities (LLM profile + skeleton fallback)
- Sessions, memory panel, token metrics
- Settings / demo mode

### Image needs
None required for v1 product UI — interface is type/shape driven. No image generation.

## 7b. API surface
- `GET /api/health`
- `GET /api/config` (no secrets)
- `GET /api/cities`
- `POST /api/chat` — main agent turn
- `GET /api/sessions` / `GET /api/sessions/{id}`
- `GET /api/memory/{session_id}`
- `GET /api/metrics`
- `POST /api/memory/compact` — force compress
