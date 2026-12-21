# Agent entry point

## Before tools or files

State the MODULE_MAP module, the names of 1–3 files to read and the expected evidence in each. If unsure, read only `.planning/codebase/MODULE_MAP.md` first and then state the plan. No exploratory file dumps, full-repo scans, root `find`, `ls` or `grep -r`.

Required tools within scope: `Read` with limit and offset (never over 200 lines blind), `Glob` by name, `Grep` with `files_with_matches` before `content`, `Agent` with subagent type `Explore` for unfamiliar areas, context7 `resolve-library-id` then `get-library-docs` for library docs. Respect the active task’s permissions.

Open only relevant `.planning/codebase/` guides. Use MODULE_MAP.md for paths, ARCHITECTURE.md for flows, CONVENTIONS.md for rules, CONCERNS.md for bugs, INTEGRATIONS.md for config references, STACK.md for dependencies and TESTING.md for tests.

## Work by task

- Check current branch, PR and ownership before work. Reuse an existing task and its acceptance criteria. A status check needs only current evidence. No optional skill by default.
- For a defect reproduce one failing case. Load targeted diagnosis only if unclear. For an approved change test the smallest observable behavior and one counterexample. Consult TDD guidance on demand. Avoid full planning or product research per fix.
- Check required jobs against the current revision. A skipped, missing or stale job stays unverified. Report local checks separately. Recheck each new head. Read the relevant failure excerpt first. Hand off the revision, evidence, blocker and next action in the existing task. This grants no new permissions.

## 🎫 Jira Auto-Ticket (MANDATORY)

For any non-trivial task (bug fix, feature, refactor):

### Before touching code — Create ticket (recommended)
```bash
# Reads Jira creds from the repo `.env` (no need to export JIRA_* manually)
node scripts/jira/jira-sync.js --no-branch "<title>"
```

### Alternate — Create ticket via curl (requires exported env vars)
```bash
set -a; source .env; set +a  # export JIRA_* from .env into your shell
curl -s -u "$JIRA_EMAIL:$JIRA_API_TOKEN" \
  -X POST "https://ameer1996112.atlassian.net/rest/api/3/issue" \
  -H "Content-Type: application/json" \
  -d '{"fields":{"project":{"key":"DEV"},"summary":"<title>","issuetype":{"id":"10003"},"description":{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"text","text":"<description>"}]}]}}}'
```

### After completing work — Close ticket
```bash
curl -s -X POST "http://localhost:8000/api/tickets/$TICKET_ID/ai-update" \
  -H "Content-Type: application/json" \
  -d '{"new_status":"done","summary_of_work":"<what changed>","agent":"antigravity"}'
```

### Skip ticket when
- Answering a question with no code changes
- Single-line typo fix
- User says "no ticket"

---

## Stack and local commands

FastAPI webhooks → Redis queue → Python worker (guardrails, MetaApi). Next.js dashboard uses Supabase realtime. For authorized local runs only: run `source ./venv/bin/activate`, set `PYTHONPATH=.` outside `start.sh`, and start Redis with `redis-server --daemonize yes`. Restart the backend after environment changes (`get_settings()` is cached).

## Run
```bash
# API
source ./venv/bin/activate && PYTHONPATH=. python3 -m uvicorn src.api:app --host 0.0.0.0 --port 8000
# Worker
source ./venv/bin/activate && PYTHONPATH=. python3 -m src.worker
# Frontend
cd frontend && npm run dev
# Full stack
./start.sh fullstack
```

## Lint / Test
```bash
ruff check src/ config/ tests/          # 98 pre-existing warnings — ignore
PYTHONPATH=. pytest tests/ -v           # 11 tests, all pass
cd frontend && npx vitest run           # 1 pre-existing failure in tradingMetrics.test.ts — ignore
cd frontend && npm run build
```

---

## Rules

- **Never change trading logic/strategies** unless explicitly asked — live system
- **Always async/await** for all I/O
- **Always type hints** on new functions
- **Always `get_settings()`** — never `os.environ` directly
- **Respect DDD layers** — logic in `/services`, not in `api.py`
- **Check `settings.paper_trading`** before any trade execution code
- **Branch format**: `feature/DEV-XX-description`
- **Commit format**: `DEV-XX: description`
- No changes to trading paths in `src/logic.py` or `src/worker.py` unless explicitly requested.
- No new top-level directories without explicit approval.
