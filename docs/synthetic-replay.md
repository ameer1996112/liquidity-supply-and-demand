# Synthetic strategy replay

Start the [local preview](../README.md#local-synthetic-dashboard-macos) and select **Strategy replay**. One candle cursor drives the V3 zone chart, the decision journal, a hypothetical EUR/USD long trade and the account limits. Everything is authored in [cases.ts](../frontend/preview/app/unified/cases.ts). There is no market data, strategy guard or broker.

## How the pieces connect

| Piece | Source |
| --- | --- |
| Zones, liquidity, sweep, touch, rejection, invalidation | [V3 reconstruction](v3-zone-inspection.md), unchanged |
| Balance, P&L, planned loss | [Trade lifecycle](synthetic-lifecycle.md) ledger |
| Daily and overall limits | [Evaluation and risk](synthetic-evaluation.md) calculation |
| Cursor, evidence checks, journal | [join.ts](../frontend/preview/app/unified/join.ts) |

- A step is a closed candle. Only candles up to it and events dated no later than its close are read.
- The view opens on the first closed candle on load, reload and run selection. Later evidence appears only by advancing.
- One versioned ID, such as `synthetic-eurusd-replay.v1.a`, is on every candle, quote and event of a run. Bump the version when authored evidence changes.
- V3 output is an observation. Decisions, quotes and fills are authored separately and labelled hypothetical. A candle or level contact never creates a fill or closes a position.
- An acceptance must match a V3 long observation already on record. A supply observation cannot be accepted because the ledger is long only.
- A fill must be later than its signal, name a quote of the same run and time, and match it: entry at the ask, exit and mark at the bid. The bid must lie inside the covering candle, and equal its close when stamped at the close.
- A refused event changes no ledger figure. Headroom is unavailable from then on.
- An open position is valued at a candle close only by a quote at that time. Without one, equity and headroom are unavailable and breach history is incomplete.
- A candle with another run's ID, a gap in time or inconsistent prices stops the replay before it.

## Acceptance run

Run A, 15 January 2025 UTC, 10,000 EUR, $2.50 commission per fill. Candle 13 is the last candle of the V3 demand case.

| Candle | Closes | Evidence | Balance | Floating | Equity | Daily room | Overall room |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 13 | 09:05 | Long observation 1.08578, buy accepted. Stop 1.08478, planned $10 + $5 = $15 | 50,000 | 0 | 50,000 | 1,000 | 2,000 |
| 14 | 09:10 | Entry 1.08578 at 09:05:01, bid 1.08528 at the close | 49,997.50 | −5 | 49,990 | 990 | 1,990 |
| 15 | 09:15 | Exit 1.08428 at 09:12:00 | 49,980 | 0 | 49,980 | 980 | 1,980 |

The $20 realized loss is $15 gross plus $5 commissions, $5 beyond plan.

## Runs

| Run | Evidence | Where it ends |
| --- | --- | --- |
| A | Complete trade | $49,980 equity |
| B | Early touch, then a fill claiming the rejected signal | Fill refused, no position |
| C | One candle spans stop and target, no exit fill | Exit order unknown, equity and room unavailable |
| D | Exit price differs from its quote | Exit refused, $49,997.50 confirmed balance, equity unavailable |
| E | Exit commission missing | Balance, result and room unavailable |
| F | Supply zone and short observation | Rejected, no fill |
| G | Zone invalidated, yet an acceptance and a fill are claimed | Both refused |
| H | Sweep and touch share a candle (geometry exception), yet an acceptance and a fill are claimed | Diagnostic close only, both refused, no position |

## Report (format version 2)

**Download report (JSON)** records what the selected candle knows. The same source and candle give the same bytes.

- `identity` lists the SHA-256 of the producer, V3 reconstruction and fixture files, and the Git blob of the Pine file. The owner source is unavailable, so it is `null`. After changing a named file, update [identity.ts](../frontend/preview/app/unified/identity.ts); the tests fail until it matches.
- `plannedTrade` gives the accepted size, entry, stop and costs before any fill. It is `null` without an accepted decision, and a term the ledger cannot use is `null`.
- No git revision is recorded and the report is not signed. Check a file with `shasum -a 256` against the digests it names.

## Limits

- One authored session and one V3 zone per run, through its first decision. The reconstruction keeps that zone's status after the decision, even when a later candle crosses its far edge.
- Long execution only, one entry and one full exit.
- Quotes exist only where authored. Crossings between recorded valuations cannot be ruled out.
- No Pine parity, profitability or live-readiness claim.

## Reproduce

From `frontend/`:

```sh
./node_modules/.bin/vitest run preview/app
./node_modules/.bin/tsc --project preview/tsconfig.json --noEmit --incremental false
sh preview/run.sh
```

Expected values in [join.test.ts](../frontend/preview/app/unified/join.test.ts) are written by hand.

The isolated **Synthetic dashboard** job runs the checks and desktop and mobile Chrome in a loopback-only network namespace. Match the head and base in the downloaded artifact's `revision.txt` and run `shasum -a 256 -c SHA256SUMS.txt` after extraction. Independent QA and owner approval apply to that exact head.

Reverting this change restores `d77407c57e585080ecfcd5bf5d331286e9782067`.
