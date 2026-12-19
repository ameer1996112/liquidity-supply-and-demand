# Synthetic evaluation and risk

Start the [local preview](../README.md#local-synthetic-dashboard-macos) and select **Evaluation & Risk**. Each case is one hypothetical USD account with a $50,000 opening balance. Use the mark controls or select a row to inspect what was known then. This account has no link to the signal or V3 examples. The limits below are test assumptions. No firm rules, performance, or execution are represented.

## One rule set

- The first scheduled mark is 15 January 2025 at 00:00 UTC, flat with no costs. Each following slot is six hours later. Each case explicitly lists its slots, including gaps. A supplied timestamp must match its slot. Never sort, interpolate or carry an old valuation forward.
- All amounts are integer cents. No deposits or withdrawals. Realized P&L since opening is the current balance less $50,000. Booked costs are cumulative and already included in balance. Floating P&L is the signed valuation of open exposure at this mark. Deduct the current outstanding adverse cost once. Each mark is a snapshot, so successive cost estimates do not accumulate.
- **Equity** = balance + floating P&L − unbooked cost. A recorded zero is evidence. Missing, invalid or incomplete valuations and costs cannot establish equity.
- **Overall floor** = $50,000 − $2,000 = $48,000 throughout. **Daily floor** = the explicitly confirmed 00:00 UTC equity, including floating exposure and costs, less $1,000. The midnight mark belongs to the new day. Never substitute the prior close, the balance, or a later mark for a missing reset.
- **Consumed loss** = max(0, baseline − equity). **Signed headroom** = equity − floor. A gain can give more room than the nominal limit. Exactly zero is **at limit**. A single cent below either floor is a breach. No rounding, trailing floor, grace period or other rule variant applies.
- A known breach remains in the account history through recovery, resets and gaps. Keep the first observed mark for each rule. If evidence is incomplete, retain the warning even when a later mark is above both floors. A missing reset can leave overall headroom known while daily headroom is unknown. Marks alone cannot rule out crossings between observations. No pass verdict is available.

## Independent checks in dollars

These are fixed expectations for review. Each row uses the opening day unless it specifies a reset. Signed headroom is shown daily first.

| Observation | Balance | Floating | Unbooked | Equity | Daily room | Overall room |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Flat opening | 50,000 | 0 | 0 | 50,000 | +1,000 | +2,000 |
| Daily floor | 49,400 | −300 | 100 | 49,000 | 0 | +1,000 |
| One cent lower | 49,400 | −300.01 | 100 | 48,999.99 | −0.01 | +999.99 |
| The same $100 now booked | 49,300 | −300 | 0 | 49,000 | 0 | +1,000 |
| Positive realized P&L | 50,300 | −1,250 | 75 | 48,975 | −25 | +975 |
| Overall floor | 48,900 | −800 | 100 | 48,000 | −1,000 | 0 |
| Both breached | 48,900 | −800.01 | 100 | 47,999.99 | −1,000.01 | −0.01 |
| Recovery at reset | 49,500 | −300 | 100 | 49,100 | +1,000 | +1,100 |
| Later, same $49,100 day base | 49,200 | −350 | 50 | 48,800 | +700 | +800 |
| Reset with floating gain | 49,800 | +400 | 100 | 50,100 | +1,000 | +2,100 |
| Later, same $50,100 day base | 49,800 | −600 | 100 | 49,100 | 0 | +1,100 |

In the recovery case, the first daily breach is at 12:00 UTC and the first overall breach at 18:00 UTC on 15 January. By 06:00 UTC the next day, daily loss consumed is $300 and overall loss consumed is $1,200. Both past breaches remain visible.

## Reproduce

From `frontend/`, run `./node_modules/.bin/vitest run preview/app`. Compare the [fixed cases](../frontend/preview/app/evaluation/cases.ts) to the table and the [independent tests](../frontend/preview/app/evaluation/account.test.ts). Step back before each breach, advance through midnight, switch cases, and reload. Check that the evidence warning survives gaps and that no end-of-case result leaks into an earlier mark.

The isolated job checks the PR head, both TypeScript projects and builds, focused synthetic regressions, and desktop and mobile browser behavior. Match the head and base in the downloaded artifact's `revision.txt` and run `shasum -a 256 -c SHA256SUMS.txt` after extraction. Independent QA and owner approval apply to that exact head. Reverting this change restores `5b72a0b10a171bfc03f7770f73d425bba0315766`.
