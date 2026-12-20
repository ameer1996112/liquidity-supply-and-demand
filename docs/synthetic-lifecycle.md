# Synthetic trade lifecycle

Start the [local preview](../README.md#local-synthetic-dashboard-macos) and select **Trade lifecycle**. It follows one hypothetical EUR/USD long trade on a $50,000 USD account from signal decisions to loss headroom. The evidence is authored in [cases.ts](../frontend/preview/app/lifecycle/cases.ts). It is independent of the signal, V3 and account-mark examples. No strategy, guard, broker or market data is involved.

## Assumptions

- Long only, one entry and one full exit. Size is 10,000 EUR, so 0.00010 is worth $1.00.
- Money is integer cents. Prices are integer 0.00001 USD per EUR. Size is whole micro lots.
- **Planned loss** = (reference entry − stop) × size. It excludes commissions and slippage.
- Commissions are booked at each fill. **Outstanding cost** is the exit commission still due at a mark.
- **Equity** = balance + floating P&L − outstanding cost. **Realized P&L** = balance − $50,000, net of booked costs.
- The daily floor is $1,000 below confirmed 00:00 UTC equity. The overall floor is $48,000. These are the same hypothetical limits as [evaluation and risk](synthetic-evaluation.md), computed by the same function.

## Independent checks in dollars

15 January 2025, UTC. Entry reference and fill 1.08520, stop 1.08270, exit-side quote 1.08410, exit fill 1.08260.

| Step | Time | Balance | Floating | Outstanding | Equity | Daily room | Overall room |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Account opening | 00:00:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Sell rejected | 08:55:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Buy accepted, $25 planned | 09:00:00 | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Entry fill, $2 commission | 09:00:01 | 49,998 | Unavailable | Unavailable | Unavailable | Unavailable | Unavailable |
| Floating mark | 09:30:00 | 49,998 | −11 | 2 | 49,985 | +985 | +1,985 |
| Exit fill, $2 commission | 10:15:00 | 49,970 | 0 | 0 | 49,970 | +970 | +1,970 |

The final realized loss is $30: a $26 price loss and $4 of commissions. It exceeds the $25 plan by $5: $1 of exit past the stop and $4 of commissions.

## Evidence rules

- Each step is computed from that event and the ones before it. Later events are never read, sorted or interpolated.
- A fill needs an earlier accepted decision. A fill for a rejected or unknown signal is refused. So are repeated, out-of-order and mismatched events. A refused event changes no fill, position or balance, and the warning stays.
- An open position has equity only at a step with its own quote and cost. An earlier valuation is never carried forward.
- A missing fill price, size or commission leaves the figures that depend on it unavailable. A missing value is never zero.
- A known breach stays in the history. Marks alone cannot rule out crossings between observations.

The other cases show a fill claimed for a rejected signal, a missing exit-side quote and a missing exit commission.

## Reproduce

From `frontend/`, run `./node_modules/.bin/vitest run preview/app`. Compare the [replay tests](../frontend/preview/app/lifecycle/replay.test.ts) with the table above.

The isolated job runs the checks and desktop and mobile Chrome in a loopback-only network namespace. Match the head and base in the downloaded artifact's `revision.txt` and run `shasum -a 256 -c SHA256SUMS.txt` after extraction. Independent QA and owner approval apply to that exact head. Reverting this change restores `43adf160baef289c915d7baff39f1a3af2f9c0cd`.
