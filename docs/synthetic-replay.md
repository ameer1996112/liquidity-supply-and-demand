# Synthetic strategy replay

Start the [local preview](../README.md#local-synthetic-dashboard-macos) and select **Strategy replay**. One candle cursor drives the V3 zone chart, the decision journal, a hypothetical EUR/USD trade, long or short, and the account limits. Everything is authored in [cases.ts](../frontend/preview/app/unified/cases.ts). There is no market data, strategy guard or broker.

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
- An acceptance must match a V3 observation of the same direction already on record: a buy needs a long observation and a sell needs a short one. The accepted signal sets the trade's direction.
- A fill must be later than its signal, name a quote of the same run and time, and match it. A long enters at the ask and is marked and closed at the bid. A short enters at the bid and is marked and closed at the ask. One side never stands in for the other.
- A stated quote bid or ask must be a usable price: a whole number of 0.00001 above zero and at most 100. `NaN`, a fraction or infinity refuses the record it supports. A `null` quote side is missing evidence.
- A fill that states an unusable size, such as zero, a negative, a non-micro-lot or `NaN`, is refused, long or short. So is an unusable ask stated as a price: a long's entry, or a short's mark or exit. No commission is booked and no position opens or closes. A `null` size or price is missing evidence: the record is kept as incomplete.
- A quote cannot be crossed. Its bid must lie inside the covering candle, and equal its close when stamped at the close. A short's mark or exit also needs that bid, because nothing else ties its ask to a candle.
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

## Short run

Run I, same day, size and commissions, on the V3 supply case. Prices are the side the trade uses.

| Candle | Closes | Evidence | Balance | Floating | Equity | Daily room | Overall room |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 13 | 09:05 | Short observation 1.08454, sell accepted. Stop 1.08554, planned $10 + $5 = $15 | 50,000 | 0 | 50,000 | 1,000 | 2,000 |
| 14 | 09:10 | Sold at the bid 1.08454 at 09:05:01, ask 1.08354 at the close | 49,997.50 | +10 | 50,005 | 1,005 | 2,005 |
| 15 | 09:15 | Bought back at the ask 1.08604 at 09:12:00 | 49,980 | 0 | 49,980 | 980 | 1,980 |

The exit is $5 past the stop, so the $20 realized loss is $5 beyond plan.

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
| I | Complete short trade: favorable mark, then an exit past the stop | $49,980 equity |

Run F is a legacy fixture from before shorts were modelled, and its short signal stays rejected. Its reason now says so instead of denying short execution, so its ID is `synthetic-eurusd-replay.v2.f`. The other runs keep `v1`.

## Report (format version 3)

**Download report (JSON)** records what the selected candle knows. The same source and candle give the same bytes.

- `identity` lists the SHA-256 of the producer, V3 reconstruction and fixture files, and the Git blob of the Pine file. The owner source is unavailable, so it is `null`. After changing a named file, update [identity.ts](../frontend/preview/app/unified/identity.ts); the tests fail until it matches.
- `direction` is `long` or `short` once a signal is accepted, otherwise `null`.
- `quoteEvidence` gives the quote behind each accepted fill and mark: both sides and the side used (`pricedAt`). A short's `valuationQuote` has `ask` where a long's has `bid`.
- `plannedTrade` gives the accepted size, entry, stop and costs before any fill. It is `null` without an accepted decision, and a term the ledger cannot use is `null`.
- No git revision is recorded and the report is not signed. Check a file with `shasum -a 256` against the digests it names.

## Controlled cost comparison

The **Controlled cost comparison** panel sets the authored run (baseline) beside the same run with an extra hypothetical commission of $2.50 on each entry fill and each exit fill (adverse), at the selected candle. Both sides pass through the same join and ledger. Only commission fields differ, so V3 evidence, decisions, quotes, fills, size and planned loss are shared. The rest of the page stays the baseline.

- While a position is open, the adverse side also adds $2.50 to the exit commission still due. The exit fill replaces that estimate, so it is charged once.
- Only an accepted fill is charged. A rejected signal or refused fill costs nothing on either side.
- A missing or unusable commission is not raised, so it stays unavailable. A difference is unavailable if either side is.
- The ledger takes whole cents up to `Number.MAX_SAFE_INTEGER / 8`. A commission within $2.50 of that limit is usable as authored and unavailable once raised, so only the adverse side is incomplete.
- Planned loss keeps the accepted decision's costs. Realized loss appears only once the position is closed.

Runs A and I at candle 15, and at candle 14 where the sides of the two runs differ:

| Run, candle | Side | Commissions | Exit still due | Realized loss | Equity | Daily room | Overall room |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A, 14 | Baseline | $2.50 | $2.50 | Unavailable | $49,990 | $990 | $1,990 |
| A, 14 | Adverse | $5 | $5 | Unavailable | $49,985 | $985 | $1,985 |
| I, 14 | Baseline | $2.50 | $2.50 | Unavailable | $50,005 | $1,005 | $2,005 |
| I, 14 | Adverse | $5 | $5 | Unavailable | $50,000 | $1,000 | $2,000 |
| A and I, 15 | Baseline | $5 | $0 | $20 | $49,980 | $980 | $1,980 |
| A and I, 15 | Adverse | $10 | $0 | $25 | $49,975 | $975 | $1,975 |

Starting balance is $50,000, planned loss $15 and gross loss $15 on both sides at candle 15.

**Download comparison (JSON)** records both sides, their difference, the accepted fills and, separately for each side, whether breach history is complete, with its first gap and first refusal. It is a separate document (`tradeops.synthetic-cost-comparison`, format version 1) with its own source digests in `comparisonSources` in [identity.ts](../frontend/preview/app/unified/identity.ts). The replay report above is unchanged. Code is in [costs.ts](../frontend/preview/app/unified/costs.ts).

Only commission is varied. Spread, slippage, financing and swap are not.

## Limits

- One authored session and one V3 zone per run, through its first decision. The reconstruction keeps that zone's status after the decision, even when a later candle crosses its far edge.
- One direction per trade, one entry and one full exit. No hedging, partial fill or reversal.
- V3 level contacts read bid candles. A short exits at the ask, so the ask can reach its stop before a contact shows. No fill or close is inferred from either.
- Spreads are authored. No maximum spread is checked, and there is no financing or swap cost.
- The ledger on its own, with no quote, still records an unusable bid-side price as unavailable and does not refuse it. Strategy replay refuses it through its quote.
- The separate Trade lifecycle view and its cases remain long.
- Quotes exist only where authored. Crossings between recorded valuations cannot be ruled out.
- No Pine parity, profitability or live-readiness claim.

## Reproduce

From `frontend/`:

```sh
./node_modules/.bin/vitest run preview/app
./node_modules/.bin/tsc --project preview/tsconfig.json --noEmit --incremental false
sh preview/run.sh
```

Expected values in [join.test.ts](../frontend/preview/app/unified/join.test.ts) and [costs.test.ts](../frontend/preview/app/unified/costs.test.ts) are written by hand.

The isolated **Synthetic dashboard** job runs the checks and desktop and mobile Chrome in a loopback-only network namespace. Match the head and base in the downloaded artifact's `revision.txt` and run `shasum -a 256 -c SHA256SUMS.txt` after extraction. Independent QA and owner approval apply to that exact head.

Reverting the cost comparison restores `0205e20bc96a051e9110a03e4c85efba9f537040`.
