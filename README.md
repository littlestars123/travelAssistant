# Travel Assistant Agent (LangGraph)

Python + LangGraph travel planning agent with **Claude Code-style context compression** and **short/long-term memory**. Inspired by `ai-travel-agent` multi-agent design, but optimized to cut token waste.

## What this project does

One-stop travel plan covering:

| Module | Description |
| --- | --- |
| Transport | High-speed rail / night train / flight / ferry / cruise multi-route options |
| Itinerary | Day-by-day timeline + hotels + budget |
| Weather | Climate-based temperature band, outfit, gear list |
| Culture | City history, legends, attraction stories, customs |

Multi-turn conversation supports **create / adjust / ask / chat** intents with efficient dispatch.

## Key improvements vs reference project

1. **Context compression (Claude Code style)**
   - Token budget per turn (`CONTEXT_TOKEN_BUDGET`)
   - Tiered context: system → long-term facts → session digest → working memory → recent turns
   - Auto history compression when message/token thresholds exceeded
   - Tool payloads compressed to fact-sheets before any LLM call
2. **Memory layers**
   - Short-term: session messages + digest
   - Working memory: active trip params/skeleton
   - Long-term: preferences / cities / facts extracted heuristically + recalled by relevance
   - Episodic: past trip summaries
3. **Efficient conversation modes**
   - `create`: full tool fan-out
   - `adjust`: only `changed_fields` specialists; local recompute when possible
   - `chat/ask`: light completion, no specialist tools
   - Plan cache for identical create params
4. **Deterministic data ownership**
   - LLM plans & expresses; tools own prices/routes/climate — no fabricated facts

## Architecture

```
frontend (Vue3) ──HTTP──> FastAPI
                           │
                     LangGraph pipeline
                           │
        load_context (memory + compress)
                           │
                      main_parse (plan)
                           │
              ┌────────────┴────────────┐
           chat/ask                   create/adjust
         light reply            execute selected tools
                                         │
                              fact-sheet + summarize
                                         │
                              reflect + persist memory
```

Project layout:

```
app/
  main.py              # FastAPI entry
  api/routes.py        # chat / sessions / memory / metrics
  agent/graph.py       # orchestration + LangGraph factory
  agent/agents/        # plan / summarize / local adjust
  memory/              # compressor + MemoryStore
  tools/               # transport/itinerary/weather/culture
  data/cities.json     # 30 cities dataset
frontend/              # Vue3 console UI
tests/                 # offline tests
```

## Quick start

Windows:

```powershell
cd B:\tools\travelAssistant
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8080
```

Open http://127.0.0.1:8080

Or:

```powershell
.\start.ps1
```

### LLM mode

Edit `.env`:

```
LLM_MODE=openai
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1   # or any OpenAI-compatible
MODEL_NAME=deepseek-chat
```

Or configure in the web settings panel (stored in browser localStorage for the session).

Without a key, the system runs in **demo/rule mode** — full features, deterministic tools.

## Data import (corpus / seed)

Reference-style configuration import (like ai-travel-agent corpus + seed):

```powershell
python -m app.seed
```

What it loads into `app/data/cities.json`:
- Full city attractions / climate / culture (from original dataset)
- Skeleton enrichment packs for 深圳/天津/苏州/郑州/沈阳/福州/济南/贵阳/合肥/海口
- Hotel catalog (16 cities, 3 tiers) + skeleton hotel packs
- Official-site registry labels

All 30 cities end up with **itinerary / weather / culture / hotels** data.

## Chat display, share & history

- Assistant replies include full sections: 交通方案 / 行程规划 / 酒店信息 / 天气穿搭 / 历史文化
- Message payload cards re-render structured plan in chat and after reopening history
- Share link: `POST /api/share` → `/share/{token}` public page (also `/share/{session_id}`)
- History: left panel sessions + `GET /api/sessions/{id}/messages` restores all messages with payloads

## API

- `GET /api/health`
- `GET /api/config`
- `GET /api/cities`
- `POST /api/chat` body: `{ "text", "session_id", "user_id", "llm_config", "force_replan" }`
- `GET /api/sessions`, `GET /api/sessions/{id}`, `GET /api/sessions/{id}/messages`
- `POST /api/share`, `GET /api/share/{token}`
- `GET /api/trips`, `GET /api/trips/{id}`
- `GET /api/memory/{session_id}`
- `POST /api/memory/compact`
- `GET /api/metrics`

## Tests

```powershell
python tests/test_agent.py
```

## Token optimization knobs

| Env | Default | Meaning |
|---|---|---|
| `CONTEXT_TOKEN_BUDGET` | 3500 | Max estimated tokens for an LLM call context |
| `RECENT_TURNS_KEEP` | 6 | Recent turns kept after compression |
| `HISTORY_COMPRESS_AT` | 12 | Compress when session messages exceed N |
| `MEMORY_RECALL_TOP_K` | 5 | Long-term facts injected per turn |
| `FACT_SHEET_MAX_CHARS` | 1800 | Tool fact-sheet hard cap |

## Notes

- Transport prices/times are model estimates (HSR 290km/h, flight 750km/h, etc.); ferry/cruise use curated routes.
- Weather uses monthly climate statistics; check live forecast before travel.
- Cities data covers 30 cities (20 full + 10 skeletons); unknown cities can be dynamically registered via LLM profiles.
