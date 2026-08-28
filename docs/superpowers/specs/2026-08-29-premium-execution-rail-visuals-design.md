# Premium Execution Rail Visuals Design

**Date:** 2026-08-29  
**Status:** Approved  
**Scope:** `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`

## Objective

Make the release indicator feel like a restrained institutional execution tool on a light TradingView chart. Redesign actionable paper-position markers and supply/demand zones without changing setup detection, entry arbitration, prices, risk calculations, exits, alerts, payloads, or webhook behavior.

## Approved Direction

Use an institutional-minimal **compact execution rail**. The chart should communicate direction, entry model, entry price, stop, target, and reward-to-risk at a glance while leaving candles unobscured. Detailed audit information remains available in tooltips.

## Visual Principles

- Prefer hierarchy and alignment over decorative elements.
- Use muted, desaturated colors that remain legible on light and dark chart themes.
- Keep all position elements spatially connected to the trigger candle.
- Show operational detail on demand in tooltips instead of permanently on the chart.
- Preserve a clear distinction between actionable trades and diagnostic observations.
- Never use visual changes to imply different execution behavior.

## Premium Palette

The implementation will centralize these colors in small Pine helpers or constants:

| Role | Color direction | Treatment |
|---|---|---|
| Entry/neutral | Graphite blue-grey (`#3F4D58`) | Solid rail, high-contrast text |
| Long/demand | Desaturated teal (`#467A75`) | Direction pin and actionable demand accent |
| Short/supply | Muted rust (`#A65F53`) | Direction pin and actionable supply accent |
| Stop | Muted red (`#B46A62`) | Thin dashed rail and compact tag |
| Target | Muted sage (`#5D8875`) | Thin dashed rail and compact tag |
| Inactive/tapped | Neutral grey (`#70767C`) | Increased transparency |

Exact Pine transparency values may be tuned for legibility, but should remain within these ranges:

- Fresh zone fill: 90–93% transparent.
- Actionable zone fill: 86–89% transparent, with a slightly stronger border.
- Tapped zone fill: 93–95% transparent.
- Normal borders: 55–70% transparent and one pixel wide.
- Completed position rails: 50–65% transparent.

## Position Layout

### Trigger anchor

A small `▲` or `▼` marker is anchored at the selected event bar and entry price. It uses the muted long or short accent and remains visually subordinate to the execution card.

### Execution rails

Entry, stop, and target rails share the same start and end bars. They begin at the trigger bar and extend eight bars to the right.

- Entry uses a solid one-pixel graphite rail.
- Stop uses a dashed one-pixel muted-red rail.
- Target uses a dashed one-pixel muted-sage rail.
- Rails do not extend indefinitely and do not create shaded risk/reward boxes.

### Entry card

The current detached direction and entry labels become one compact two-line card at the end of the entry rail:

```text
SELL · DIR_CLOSE
1.16474 · 2.0R
```

For long trades, `SELL` becomes `BUY`. The selected model comes from `attempt.core.selectedModel`. Reward-to-risk is calculated from the already-selected entry, stop, and target facts and is presentation-only. The card uses the direction accent as its background, white text, `size.tiny`, and a left-facing label style.

`PAPER` is removed from persistent chart text. Execution mode remains explicit in the entry tooltip.

### Endpoint tags

Compact `SL <price>` and `TP <price>` tags sit at the stop and target rail endpoints. Their background colors match the muted stop and target palette. Tags use white text and `size.tiny`.

### Same-bar entries

When more than one position selects the same trigger bar, the existing deterministic display number provides a lane. Labels shift horizontally by two bars per additional lane; prices and trigger anchors never move.

## Position Lifecycle

- Entry visuals are created as one atomic group. Partial groups are deleted immediately.
- Open positions use the normal premium palette.
- At a terminal exit, the position rails and entry card are subdued using increased transparency.
- A compact `TP`, `SL`, or `AMB` badge is attached to the observed exit bar and price.
- Position history remains bounded by the existing user input, with a hard maximum of 20 groups.
- Active position groups are never evicted. New visuals wait until a terminal group can be removed if Pine object capacity is exhausted.
- Pending, backfill, eviction, and capacity behavior remain unchanged except for the extra endpoint labels included in capacity accounting.

## Zone Styling

The existing `Premium visuals` input remains enabled by default and controls the redesigned appearance.

In premium mode:

- Fresh supply and demand zones use very light tinted fills and hairline borders.
- Actionable zones receive a modestly stronger direction-colored border and fill.
- Tapped zones fade to neutral grey.
- Invalidated zones remain hidden in Clean view and retain existing audit visibility in Raw audit.
- Redundant persistent price labels are not added.
- Zone state text follows the existing display-mode policy; the redesign does not expose additional debug text.

When premium mode is disabled, the existing legacy visual treatment remains available.

## Tooltips and Auditability

The entry marker and card share a tooltip containing:

- direction;
- position display number;
- paper-only execution mode;
- setup ID;
- selected entry model;
- trigger epoch;
- entry, stop, and target prices;
- calculated reward-to-risk.

Exit badges retain setup ID, exit reason, observed exit, thresholds, and exit epoch. No telemetry field is removed or renamed.

## Object Budget and Failure Handling

Each premium open-position group requires:

- three lines: entry, stop, and target;
- four labels: direction pin, entry card, stop tag, and target tag;
- one reserved future exit label.

Capacity checks must account for all labels before creation. Creation remains atomic: if any handle is unavailable, every newly created object for that group is deleted and the existing warning path is used. Terminal eviction remains oldest-first and must delete all handles owned by the group.

## Testing

Extend the static Pine visual tests to verify:

1. Premium and legacy branches are both present.
2. The entry card includes direction, selected model, price, and reward-to-risk.
3. `PAPER` is absent from persistent card text and present in the tooltip.
4. Entry, stop, and target rails share the trigger and endpoint bars.
5. Stop and target endpoint labels are stored and deleted with their group.
6. Capacity calculation reserves the complete atomic group plus its future exit label.
7. Same-bar display lanes remain deterministic.
8. Terminal exits dim the group and attach exactly one exit badge.
9. Existing entry candidate, arbitration, risk, exit, payload, and alert code is unchanged.
10. The Pine source continues to pass the repository's relevant static test suite.

## Acceptance Criteria

- The screenshot's detached `SHORT · PAPER`, `ENTRY`, `SL`, and `TP` presentation is replaced by one visually connected execution group in premium mode.
- The selected entry model is visible without opening a tooltip.
- Candles between entry and exit remain unobscured.
- Supply/demand zones are subordinate to price but actionable zones remain recognizable.
- Long and short visuals are equally legible on light and dark TradingView themes.
- Multiple same-bar positions do not overlap their cards.
- Completed trades remain readable but do not compete with active trades.
- No strategy, execution, risk, payload, alert, or webhook behavior changes.

## Out of Scope

- Changing TradingView chart background, candles, grid, watermark, or price scale.
- Adding shaded risk/reward rectangles.
- Changing entry models, setup qualification, position sizing, stop/target calculations, or exit rules.
- Modifying backend, frontend, broker, or notification behavior.
- Adding new automation inputs or webhook fields.
