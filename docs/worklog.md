# Worklog

## 2026-12-21 — DEV-S9 controlled cost comparison

Strategy Replay now shows the selected candle beside the same run with $2.50 more commission per entry and exit fill, and downloads that comparison as a separate JSON document. The ledger, join, report, fixtures and V3 rules are unchanged. Rules and limits are in `docs/synthetic-replay.md`. Dependencies, integrations and execution paths are unchanged.

## 2026-12-20 — DEV-S8 unusable asks and long fill sizes

Synthetic Strategy Replay now refuses an explicitly unusable ask price, and an unusable fill size in either direction, before the ledger changes. Missing values remain missing evidence. Every candle of Runs A–I reports the same results as before apart from the producer source digests. Rules and limits are in `docs/synthetic-replay.md`. Pine, dependencies, integrations and execution paths are unchanged.

## 2026-12-19 — DEV-S1 TradeOps workspace audit and cleanup

Continued the existing preview from #100. Reviewed both dashboard entry points, Next routes and rewrites, static and dynamic imports, tests, worker startup and adapter selection. Paths under `components/`, `hooks/` and `lib/` refer to `frontend/src/`. The frontend import graph has 18 local modules reachable from the preview and no unresolved dynamic imports. Absence from that graph alone does not establish safe deletion.

| Decision | Component and finding | Action, regression risk and rollback |
| --- | --- | --- |
| KEEP | `ShellFrame`, `navigation.ts`, `SignalTable`, `ui/sheet` and bundled fonts provide the existing terminal layout and interactions. | Share the Dashboard item, table and drawer primitives. Check mobile overflow and keyboard focus. Revert the preview presentation together if these regress. |
| REFACTOR | `preview/app/fixtures.ts` duplicated status and outcome. The trading table treated an execution as an open position. | Use one typed decision per example. Preserve legacy status semantics with separate tests. Revert the preview and table changes together if classifications diverge. |
| REFACTOR | `preview/app/chrome.tsx` and `dashboard.tsx` showed inactive destinations, operational panels and a wide trading grid. | Put decisions first, keep only Dashboard and explain missing evidence in one disclosure. Verify filters and drawers on narrow screens. The preview commit can be reverted independently. |
| REFACTOR | `Sidebar`, `ConnectionPill` and `AccountStrip` confused health and execution. `AggregateBar` and `TopBar` mixed periods, lost a minus sign or displayed missing data as zero. | Separate API health, signal source and execution mode. Label daily and trailing 90-day figures by scope, guard empty results and retain explicit zeroes with evidence. Revert the dashboard presentation commit if existing account reporting regresses. |
| REFACTOR | `TopBar` and `app/page.tsx` had unused imports, an inert Global button, unused account and signal queries and a second health query. | Share `useConnectionHealth`, show the report scope and drop unused subscriptions. Retain the hooks, reconciliation and safety controls. Recheck cache refresh on the original dashboard before release. Restore the subscribers if required. |
| REFACTOR | `OpenPositionsTable` lost negative signs and conflated missing, failed and zero results. `openPositionFallback.ts` claimed broker confirmation. | Keep production eligibility, identify fallback signals as unconfirmed and retain missing size and P&L. Test sort focus, errors and signs. Roll back the mapper and its table as a pair. |
| REFACTOR | `AlertItem` and position sort headers triggered four render-time component errors. The optional unused-code scan found 47 items, including imports, a duplicate side badge and an unused icon map. | Use stable components. Remove only demonstrated unused bindings and rendering code. Check builds and tests for import effects. The cleanup commit is reversible separately. |
| ISOLATE | `AppShell`, `SignalInspector`, `useTradingSignals`, `usePositions` and `useTradePermissionsDashboard` load providers, polls, AI details and remote state. `lib/supabase.ts` supplies demo records and a fixed balance fallback. `lib/config.ts` and `lib/api.ts` duplicate URL selection. | Keep the separate preview route, local fixtures and restrictive connection policy. No API URL or Supabase configuration is needed. A shared provider could reintroduce requests. Stop the preview and revert an offending import. |
| ISOLATE | `start.sh`, `config/settings.py`, `src/api.py`, `src/worker.py` and `background_sync_worker.py` rely on Redis, Supabase or broker services. `src/adapters/execution/router.py` can select MetaAPI before paper mode. | Launch only the local frontend. No worker, credentials, AWS or hosted infrastructure is needed. Leave Compose, Railway, Nixpacks and execution paths intact. Stop the preview if any service request appears. |
| REMOVE_CANDIDATE | `components/terminal/` simulates random candles, margin and positions on timers. No terminal page was found, but `AppShell` retains a route special case. | Leave isolated pending owner review of alternate entry points. Removing the module could break a separate terminal. Restore the component group together if later removed. |
| REMOVE_CANDIDATE | No app route reached `AccountSummaryStrip`, `ActiveTradesPanel` / `ActiveTradeRow`, `BestSetupCard`, `ExecutionQualityWidget`, `LivePnlTicker`, `MiniEquityChart`, `PineConfigStatus`, `PortfolioRiskWidget`, `PropFirmWidget` or `SessionRing`. `RecentSignalsPanel` remains under test. | Retain the alternative panels and tests. Check downstream consumers before removal. No literal imports of `@tanstack/react-table` or `lightweight-charts` appeared in the scoped graph. Keep dependencies unchanged pending a separate review and reversible change. |
| REFACTOR | `src/api_dashboard.py` treated zero USD as missing and unknown results as zero. | Count break-even outcomes as samples with no win. The legacy `total_pnl_all_time` field covers closed and executed signals created in the trailing 90 days. Within that set, use UTC close day or creation day for daily results. Withhold incomplete periods, including truncated reads. The original UI requires the new sample counts. Revert the reporting API and consumers together. |
| REQUIRES_OWNER_DECISION | `account_orchestrator.py` has profile placeholders. The preview lacks position, candle, cost and equity history. | Keep these figures out of research results. Review source evidence before adding charts or P&L. |
| REFACTOR | `HealthScoreGauge` and `ChallengeMetrics` overwrote the configured consistency limit with zero. At 20% consistency, a 50% limit, zero drawdown, zero profit and trading allowed, the score now matches the helper at 100 and the gauge displays 50%. | Pass the limit through both components. Keep the scoring formula, zone thresholds and defaults for zero or omitted limits. Revert the two bindings together if needed. |
| KEEP | Four unused arguments in the risk API stubs in `lib/api.ts` remain for separate review. | Preserve the current signatures. |
| REFACTOR | The dashboard counted future closes and could report zero positions for a partial set of accounts. | Compare close times to one UTC snapshot. Withhold totals until discovery covers every enabled profile. Then verify position counts independently of P&L. Revert the discovery check separately from the position and timestamp fixes. |
| REFACTOR | Initial main had nine test failures in `OptimizerRunsWorkspace` and `RiskRulesPanel` plus eight TypeScript errors in frontend tests. | Mock unavailable permissions and an explicit test origin, check the default proxy separately, and match existing normalized statuses and result shapes. The dedicated test and type commit can be reverted independently. |

HIGH review remains required. Use the README launch and test commands. Check both signal IDs, rejection after fill, position filters, reloads and network isolation on desktop and mobile. Keep the draft unmerged until independent QA and exact-head owner approval. If rollback is needed after integration, revert the affected commits in reverse order.

## 2026-05-08 - RD Concepts Research Data Lake Implementation

**Problem:** The trading bot needed an offline evidence layer for RD Concepts pair, setup, session, and rule research before PineScript tuning.

**Solution:**
- Added the isolated `scripts/rd_concepts_pipeline/` utility package
- Added Discord channel discovery, scraping, parsing, rule extraction, knowledge-base aggregation, and Streamlit browsing
- Wrote fixture-driven tests under `tests/rd_concepts_pipeline/`
- Kept generated Discord archives under ignored `data/rd_concepts/`

## 2026-05-08 — RD Concepts Research Data Lake Design

**Problem:** The bot can execute the existing strategy, but the missing layer is evidence for which RD Concepts pairs, setups, sessions, and strategy rules should be trusted before tuning PineScript and prop-firm execution permissions.

**Solution:**
- Wrote `docs/superpowers/specs/2026-05-08-rd-concepts-data-lake-design.md`
- Scoped the work as an offline Discord research data lake under `scripts/rd_concepts_pipeline/`
- Chose `data/rd_concepts/` for raw archives, image downloads, processed signals, rules, concept maps, and dashboard-ready summaries
- Deferred live execution changes and PineScript tuning until the dataset is clean and reviewable

- [src/api_positions.py, src/services/live_positions_aggregator.py, frontend/src/app/page.tsx] Live dashboard positions were tied to a single broker adapter and silently degraded to signal fallback in multi-account mode [added multi-account live aggregation across MetaAPI and cTrader for `/positions/active` and `/positions/account`, plus a pure fallback mapper that preserves `signal.size` when degraded fallback is used]

- [scripts/pinescript/strategies/SND_Strategy.pine] Silver pairs were still eligible for accuracy zones even though gold already bypassed them [excluded `is_silver` from `should_use_accuracy_zones` so `XAGUSD` behaves like `XAUUSD` in plotted zones and webhook payloads]

- [src/api.py] Silent health/AI-mode/websocket cleanup failures and unguarded queue enqueue reduced ingress observability and resilience [added explicit warning/error logging, deduped CORS origins, and return 503 when webhook queueing fails]
- [tests/test_api_webhook_ingress.py] Ingress outage fallback and AI-mode fallback logging had no direct regression coverage [added focused FastAPI tests for queue enqueue failure and settings-based AI-mode fallback]

## 2026-04-16 — Multi-Strategy Bot Design

**Problem:** The trading system still assumes one globally active strategy in key places, but the product direction is to run multiple fully mechanical strategies through one bot while keeping alerts, risk, notifications, analytics, and UI attributable per strategy.

**Solution:**
- Wrote `docs/superpowers/specs/2026-04-16-multi-strategy-bot-design.md`
- Defined a strategy-first architecture where every Pine alert must include `strategy_id` and `strategy_version`
- Specified hard rejection for unknown or inactive strategies
- Defined strategy-aware execution, risk, optimizer, notifications, and page behavior
- Chose one shared webhook channel with strategy identity in the payload, instead of backend inference

**Direction:** One primary live strategy first, additional strategies paper or shadow-only until proven.

## 2026-04-12 — Swap Guard (Rollover Protection)

**Problem:** Trades held through broker rollover (00:00 Israel time) were losing due to
spread spikes of 5-10x normal. TradingView signals were also arriving during the window.

**Solution:**
- `SwapGuard` in `src/core/guard_rails/swap_guard.py` — rejects all incoming signals
  during a configurable blackout window (default: 15min before + 15min after rollover)
- `SwapScheduler` in same file — closes all open positions 15min before rollover,
  retries 3x on failure, alerts Discord/Telegram if all retries fail
- Config: `enable_swap_guard`, `swap_time`, `swap_timezone`, `swap_close_before_min`, `swap_block_after_min`
- Wired into `src/worker.py` periodic tick and registered in `guard_registry.py`

**Default:** 00:00 Asia/Jerusalem ±15min, all instruments, all positions closed.
