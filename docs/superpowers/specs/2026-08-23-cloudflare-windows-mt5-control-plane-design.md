# Cloudflare Control Plane and Windows MT5 Execution Agent

**Date:** 2026-08-23  
**Status:** Approved design  
**Jira:** Not created because `JIRA_EMAIL` and `JIRA_API_TOKEN` are not configured in the repository environment.

## 1. Objective

Replace the Railway-hosted backend and MetaApi execution dependency with a professional, low-cost system that operates 24 hours per day while markets are open.

The target system uses Cloudflare for its public control plane and a dedicated Windows computer for direct MetaTrader 5 execution. The Windows computer remains online 24/5, but accepts no inbound internet connections. It initiates authenticated HTTPS requests to Cloudflare and connects locally to one or more MT5 terminal installations.

## 2. Goals

- Receive TradingView webhooks continuously without relying on the operator's computer.
- Remove Railway and MetaApi from the runtime architecture.
- Support multiple MT5 accounts without putting broker credentials in Cloudflare.
- Provide a professional dashboard, complete audit history, health monitoring, and explicit safety controls.
- Fail closed when any required state is stale, disconnected, or uncertain.
- Fit normal personal trading volume within Cloudflare's free allowances, while exposing usage so a paid upgrade is deliberate.
- Preserve the validated Pine Script webhook contract where practical.

## 3. Non-goals

- No live-money activation during the migration.
- No attempt to run the existing continuously running FastAPI/Redis Python worker unchanged inside Cloudflare Workers.
- No dependence on inbound port forwarding, remote desktop access, or a public HTTP server on the Windows machine.
- No high-frequency or tick-scalping execution guarantees. The design targets the existing five-minute strategy.
- No broker abstraction beyond direct MT5 in the first production release.

## 4. Chosen Architecture

The system is divided into a public cloud control plane and a private execution plane.

### 4.1 Cloudflare control plane

Cloudflare hosts:

- **Ingress Worker:** authenticates and validates TradingView payloads, applies rate limits, generates correlation identifiers, and performs idempotency checks.
- **Queue and policy consumer:** processes accepted alerts asynchronously, resolves account assignments and risk policy, and creates durable execution commands.
- **Control API Worker:** serves agent commands, heartbeats, results, dashboard data, settings, and kill-switch endpoints.
- **D1 database:** stores alerts, commands, executions, agent health, account metadata, settings, and audit events.
- **Dashboard Worker:** deploys the existing Next.js application using the Cloudflare OpenNext adapter.
- **Cloudflare Access:** protects operator dashboard and administrative routes.
- **Worker secrets:** hold the TradingView webhook secret, agent signing secret, and notification credentials.

Staging and production use separate Workers, Queues, D1 databases, secrets, and routes.

### 4.2 Windows execution plane

The Windows node runs:

- **Agent supervisor:** polls Cloudflare for commands assigned to the node, verifies signatures and freshness, dispatches commands, posts results, and emits health heartbeats.
- **One terminal worker process per MT5 installation/account:** isolates the single-terminal behavior of the MetaTrader5 Python integration and prevents one terminal failure from blocking other accounts.
- **Local SQLite command ledger:** records claimed and completed command identifiers so restarts cannot repeat an order.
- **Windows Credential Manager integration:** stores the Cloudflare agent secret and any local terminal credentials that cannot remain solely in the logged-in terminal profile.
- **Windows Service wrapper:** starts the supervisor automatically after boot, restarts it after failure, and writes rotating structured logs.

MT5 terminals remain logged in locally. Broker credentials never enter D1, Worker variables, logs, or the dashboard.

## 5. End-to-end Data Flow

1. Pine Script emits an actionable alert to the production or staging Cloudflare webhook URL.
2. The Ingress Worker authenticates the webhook secret using constant-time comparison.
3. The Worker parses and validates the entry or exit contract, rejects malformed or stale payloads, and computes an idempotency key.
4. In one logical acceptance operation, it records the alert in D1 and publishes its identifier to Cloudflare Queue.
5. The Queue consumer loads authoritative settings, account mappings, trading mode, and risk constraints.
6. Rejected alerts receive a durable reason and an audit event. Accepted alerts create one command per eligible account.
7. The Windows supervisor polls once every five seconds for all accounts assigned to that execution node. One node-level poll serves every local MT5 account.
8. The supervisor atomically claims available commands. Commands already claimed, expired, cancelled, or completed are not returned.
9. The terminal worker rechecks command age, mode, symbol mapping, MT5 connection, spread, risk, account state, and kill switches.
10. The worker executes or simulates the command and immediately reports the broker ticket, requested price, fill price, SL, TP, error code, and timing measurements.
11. Cloudflare records the result and exposes it to the dashboard and notification service.
12. Broker-side SL and TP are attached at order creation. Local trade management handles any configured breakeven or trailing rules without depending on Cloudflare round trips.

## 6. Command State Machine

Commands use the following terminal states:

- `pending`: ready for an eligible agent.
- `claimed`: atomically reserved by one agent with a short claim lease.
- `executing`: local validation passed and broker interaction began.
- `executed`: MT5 confirmed the order or modification.
- `simulated`: DRY_RUN validation completed without a broker order.
- `rejected`: a deterministic guard rejected the instruction.
- `failed`: broker or system error prevented completion.
- `expired`: command exceeded its configured maximum signal age.
- `cancelled`: an operator or kill switch cancelled the command before execution.

A claim lease may be recovered after timeout, but a command is reissued only when both Cloudflare and the agent ledger confirm that no broker order was created. Ambiguous broker outcomes require manual reconciliation and are never retried automatically.

## 7. Idempotency and Ordering

The ingress idempotency key is derived from stable alert fields such as strategy identifier, strategy version, symbol, action, side, zone identifier, and bar or signal time. D1 enforces uniqueness.

Every account command has its own immutable command identifier. The Windows ledger stores the identifier before broker interaction and the broker ticket after success. MT5 order comments include a shortened command identifier so reconciliation can locate orders after a crash.

Commands for the same account are processed serially unless a later design explicitly allows parallel non-conflicting actions. Exit and global-close commands receive higher priority than entries.

## 8. Authentication and Security

- TradingView authenticates through an unguessable webhook secret because TradingView cannot reliably attach arbitrary headers in all alert flows.
- The secret is a Cloudflare Worker secret and is never committed or returned by an API.
- The Windows node and Cloudflare share one per-node HMAC key stored in Cloudflare Secrets and Windows Credential Manager.
- Agent requests sign the method, path, body hash, timestamp, and nonce. The Worker rejects invalid, replayed, or expired signatures.
- Dashboard access and administrative endpoints require Cloudflare Access identity.
- Agent endpoints cannot change trading mode, risk settings, account assignments, or kill switches.
- Sensitive values are redacted from structured logs.
- CORS is limited to the dashboard origin; webhook and agent endpoints do not depend on browser CORS for security.
- No inbound firewall rule or router port forwarding is required for the Windows node.

## 9. Safety Model

### 9.1 Trading modes

- `DRY_RUN`: the complete pipeline operates, but the terminal worker only validates and simulates.
- `PAPER`: commands execute only on accounts explicitly classified as demo accounts.
- `LIVE`: commands execute on real accounts only after explicit operator activation and successful graduation checks.

Pine payload values cannot promote the authoritative system or account mode.

### 9.2 Fail-closed conditions

The agent rejects execution when any of these are true:

- Global, node, or account kill switch is active.
- Command or configuration is stale.
- Cloudflare signature or command contract is invalid.
- MT5 terminal or account connection is unavailable.
- Account identity does not match the assigned command.
- Current spread exceeds the configured maximum.
- Daily loss, drawdown, exposure, position count, session, symbol, or risk limits fail.
- Broker state is ambiguous after an attempted request.
- Local clock differs materially from trusted network time.

### 9.3 Position protection

Initial stop loss and take profit must be submitted with the entry whenever the broker permits it. If broker constraints require a second request, failure to attach protection immediately triggers emergency close logic and a critical incident. Local position management continues even if Cloudflare is temporarily unavailable.

## 10. Multi-account Model

The design supports multiple accounts from the beginning while activating one demo account first.

Each account has:

- A stable Cloudflare account identifier and a local terminal alias.
- Its own MT5 terminal path and isolated worker process.
- Independent trading mode, risk limits, symbol mappings, and kill switch.
- Independent command sequence and local ledger records.

The supervisor never sends one account's command to another terminal. Account number and server are verified against local configuration before each execution.

## 11. Dashboard

The existing Next.js dashboard is migrated to Cloudflare Workers with the OpenNext adapter and modified incrementally to use the Control API and D1-backed views.

The initial professional operations console includes:

- Overall status for ingress, Queue consumer, D1, Windows node, terminals, and accounts.
- Alert inbox with accepted, rejected, duplicate, stale, and malformed classifications.
- Execution queue with state, timestamps, attempts, rejection reasons, and broker results.
- Account balance, equity, drawdown, open positions, daily risk consumption, and mode.
- Global and per-account kill switches.
- Controlled mode transitions and risk configuration.
- Append-only audit timeline for alerts, policies, commands, operator actions, and results.
- Cloudflare usage counters and warning thresholds.

The dashboard may display operational state but cannot bypass backend authorization or execution guards.

## 12. Notifications

Notifications are generated from durable state transitions rather than directly from the webhook request. Initial channels are Discord or Telegram, selected during implementation.

Notification classes:

- Actionable entry and exit alerts.
- Executed, rejected, failed, expired, and ambiguous commands.
- Agent or terminal heartbeat loss.
- Kill-switch activation and mode changes.
- Daily loss and drawdown warnings.
- Cloudflare usage approaching configured thresholds.

Retries must not produce duplicate human notifications.

## 13. Data Model

The first D1 schema contains these bounded tables:

- `alerts`: normalized payload, receipt time, validation status, and idempotency key.
- `commands`: account-specific command, state, priority, claim lease, expiry, and policy snapshot.
- `executions`: broker request/result details and timing.
- `agents`: node identity, version, last heartbeat, status, and capabilities.
- `terminals`: non-secret MT5 terminal/account metadata and health.
- `accounts`: account alias, assignment, mode, limits, and enabled state.
- `settings`: versioned global safety configuration.
- `audit_events`: append-only operator and system events.
- `request_nonces`: short-retention replay protection for signed agent requests.

Indexes cover idempotency keys, command eligibility, account/state ordering, heartbeat freshness, and event time. Retention jobs compact or archive old payloads so free-tier usage remains predictable.

## 14. Reliability and Recovery

- Queue delivery is at-least-once; idempotency makes command creation effectively once-only.
- D1 is the durable source of truth for control-plane state.
- The Windows SQLite ledger is the source of truth for what the local node attempted.
- Reconciliation compares Cloudflare commands, the local ledger, and MT5 history after restart.
- Heartbeats identify `healthy`, `degraded`, `stale`, and `offline` states.
- A stale execution node blocks new commands but does not interfere with broker-side SL/TP.
- Deployments are versioned with staging and production isolation and documented rollback procedures.

## 15. Cost Controls

The expected personal trading volume is compatible with Cloudflare's current free allowances:

- Workers Free currently allows 100,000 requests per day.
- One node polling every five seconds uses approximately 17,280 requests per day, independent of the number of local accounts.
- Queues Free currently includes 10,000 operations per day.
- D1 Free currently includes 5 million rows read per day, 100,000 rows written per day, and 5 GB total storage.

The dashboard displays usage estimates and warns at 60%, 80%, and 95% of configured budgets. Poll frequency backs off when markets are closed or the system is disabled. No paid Cloudflare plan or add-on is enabled automatically. If usage later requires Workers Paid, the current base price is substantially smaller and more predictable than an always-running application host, but upgrading remains an explicit operator decision.

Official references:

- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/pricing/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/

## 16. Testing Strategy

### 16.1 Automated tests

- Webhook authentication, malformed JSON recovery, and contract validation.
- Entry and exit payload compatibility with Pine fixtures.
- Idempotency under concurrent duplicate requests.
- Queue retry behavior and deterministic policy decisions.
- Atomic command claiming and lease recovery.
- Agent request signing, nonce replay rejection, and clock-skew limits.
- Local ledger restart and duplicate-command prevention.
- Terminal account identity and symbol mapping.
- Risk, spread, stale-command, session, and kill-switch guards.
- Broker error mapping and ambiguous-result reconciliation.
- Dashboard authorization and administrative audit events.

### 16.2 Rollout stages

1. Local unit and contract tests.
2. Cloudflare staging with isolated bindings.
3. End-to-end DRY_RUN using real TradingView alerts.
4. Demo-account PAPER execution through one MT5 terminal.
5. Restart, network loss, Cloudflare outage, terminal crash, duplicate alert, and kill-switch drills.
6. One-account low-risk production canary after explicit approval.
7. Add remaining accounts individually after the canary acceptance window.

## 17. Acceptance Criteria

The migration is complete only when:

- Railway and MetaApi are absent from the production runtime path.
- TradingView receives a successful response from the Cloudflare webhook.
- Duplicate alerts never create duplicate commands or orders.
- The dashboard shows end-to-end alert and execution status with correlation identifiers.
- The Windows service restarts automatically and reconciles without duplicate execution.
- One demo account completes the full PAPER test matrix.
- Kill switches block new entries and are visible in the audit trail.
- MT5 orders are protected by broker-side SL and TP.
- Staging and production resources and secrets are isolated.
- Operational documentation covers installation, recovery, rollback, credential rotation, and account onboarding.
- No LIVE account is enabled without a separate explicit operator decision.

## 18. Delivery Order

1. Cloudflare ingress contract, D1 schema, Queue consumer, and tests.
2. Windows supervisor, one MT5 terminal worker, local ledger, and tests.
3. Signed agent protocol and end-to-end DRY_RUN.
4. Dashboard migration and operational controls.
5. Notifications and usage monitoring.
6. Demo PAPER rollout and failure drills.
7. Multi-account onboarding.
8. Optional LIVE canary after independent approval.

