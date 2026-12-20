# Synthetic trade lifecycle

Start the [local preview](../README.md#local-synthetic-dashboard-macos) and select **Trade lifecycle**. It follows one hypothetical EUR/USD long trade on a $50,000 USD account from signal decisions to loss headroom. The evidence is authored in [cases.ts](../frontend/preview/app/lifecycle/cases.ts). It is independent of the signal, V3 and account-mark examples. No strategy, guard, broker or market data is involved.

## Assumptions

- Long only, one entry and one full exit. Size is 10,000 EUR, so 0.00010 is worth $1.00.
- Money is integer cents. Prices are integer 0.00001 USD per EUR. Size is whole micro lots.
- **Planned total** = planned gross loss + planned costs. Gross is (reference entry − stop) × size = $20. Costs are $5, the expected commissions.
- **Realized total** = $50,000 − balance after the exit = realized gross loss + booked commissions.
- Commissions of $2.50 are booked at each fill. **Outstanding cost** is the exit commission still due at a mark.
- **Equity** = balance + floating P&L − outstanding cost. **Realized P&L** = balance − $50,000, net of booked costs.
- The daily floor is $1,000 below confirmed 00:00 UTC equity. The overall floor is $48,000. These are the same hypothetical limits as [evaluation and risk](synthetic-evaluation.md), computed by the same function.

## Independent checks in dollars

15 January 2025, UTC. Entry reference and fill 1.08520, stop 1.08320, exit-side bid 1.08420, exit fill 1.08270.

| Step | Time | Balance | Floating | Outstanding | Equity | Daily room | Overall room |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Account opening | 00:00:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Sell rejected | 08:55:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Buy accepted, $25 planned | 09:00:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Entry fill, $2.50 commission | 09:00:01 | 49,997.50 | Unavailable | Unavailable | Unavailable | Unavailable | Unavailable |
| Mark at bid 1.08420 | 09:30:00 | 49,997.50 | −10 | 2.50 | 49,985 | +985 | +1,985 |
| Exit fill, $2.50 commission | 10:15:00 | 49,970 | 0 | 0 | 49,970 | +970 | +1,970 |

| Loss | Gross | Costs | Total |
| --- | ---: | ---: | ---: |
| Planned | 20 | 5 | 25 |
| Realized | 25 | 5 | 30 |

The realized loss exceeds the plan by $5, all of it from the exit filling 5 pips past the stop.

## Evidence rules

- Each step is computed from that event and the ones before it. Later events are never read, sorted or interpolated. The page shows no total step count.
- Every event carries its run's versioned ID, such as `synthetic-eurusd-lifecycle.v2.a`. An event from another run or version is refused. Bump the version when authored evidence changes.
- A fill needs an earlier accepted decision. The entry names its signal. The mark and the exit name the entry fill.
- A conflicting event is one that is refused: another run, a rejected or unknown signal, a repeated ID, an earlier time, a second opening or entry, or a mark or exit that does not match the open position. It changes no decision, fill, position, balance or booked cost.
- There is no reconciliation event. From a conflict onward, daily and overall headroom stay **Unavailable** and breach-history completeness stays **Unknown**. No new breach is confirmed from disputed evidence. A breach confirmed earlier is kept.
- A mark's quote is shown only on its own step. An open position has equity only there. An earlier valuation is never carried forward.
- Any event dated after the baseline's UTC day expires the daily baseline, refused or not. An event dated back cannot restore it.
- A missing fill price, size, commission, planned cost or quote leaves the figures that depend on it unavailable. A missing value is never zero.
- Marks alone cannot rule out crossings between observations.

## Runs

The page labels runs neutrally so that a name does not give away a later step.

| Run | Evidence | Where it ends |
| --- | --- | --- |
| A | Complete trade | $49,970 equity, $5 beyond plan |
| B | A fill claims the rejected signal | Refused, $50,000 equity, headroom unavailable |
| C | The mark has no quote | $49,970 equity, breach history unknown |
| D | The exit has no commission | Balance, equity and headroom unavailable |

## Reproduce

From `frontend/`, run `./node_modules/.bin/vitest run preview/app`. Compare the [replay tests](../frontend/preview/app/lifecycle/replay.test.ts) with the table above.

The isolated job runs the checks and desktop and mobile Chrome in a loopback-only network namespace. Match the head and base in the downloaded artifact's `revision.txt` and run `shasum -a 256 -c SHA256SUMS.txt` after extraction. Independent QA and owner approval apply to that exact head. Reverting this change restores `43adf160baef289c915d7baff39f1a3af2f9c0cd`.
