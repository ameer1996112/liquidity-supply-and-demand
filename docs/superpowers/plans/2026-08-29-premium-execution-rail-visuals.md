# Premium Execution Rail Visuals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the release indicator's detached paper-trade labels with an institutional-minimal execution rail and soften supply/demand zones without changing any trading or automation behavior.

**Architecture:** Keep the redesign inside the existing Pine release indicator and its static visual contract. Add presentation-only palette/text helpers, extend the existing `PositionVisual` aggregate so it owns every endpoint label, and preserve the current atomic creation, pending, retention, eviction, and exit lifecycle. Gate the new appearance behind the existing `premiumVisuals` input so the legacy treatment remains available.

**Tech Stack:** TradingView Pine Script v6, Python 3 static source-contract tests, pytest

---

## File Structure

- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`
  - Owns premium palette helpers, zone rendering, position rendering, object budgeting, tooltips, and exit-state styling.
- Modify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
  - Owns the static contract for visual text, handles, capacity, lifecycle, and alert immutability.
- Reference only: `docs/superpowers/specs/2026-08-29-premium-execution-rail-visuals-design.md`
  - Approved visual and behavioral requirements.

No backend, frontend, risk, execution, payload, or alert file is in scope.

### Task 1: Lock and implement the premium zone palette

**Files:**
- Modify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine:140-146,774-785`

- [ ] **Step 1: Write the failing zone-palette contract**

Append this focused test to `scripts/pinescript/tests/test_snd_position_visuals_static.py`:

```python
def test_premium_zones_use_muted_state_aware_palette() -> None:
    source = _source()
    palette = _body(source, "premiumDemandAccent() =>", "\nliquiditySafeDrawingBar(")

    assert "color.rgb(70, 122, 117)" in palette
    assert "color.rgb(166, 95, 83)" in palette
    assert "color.rgb(112, 118, 124)" in palette
    assert "zone.setupState == SETUP_ARMED ? 87" in palette
    assert "zone.state == STATE_TAPPED ? 94" in palette
    assert "color.new(premiumZoneAccent(zone), fillTransparency)" in palette
    assert "premiumVisuals ? premiumZoneColor(zone) : zoneBaseColor(zone)" in palette
    assert "displayMode == DISPLAY_SETUPS_ONLY and zone.setupState == SETUP_ARMED ? 2 : 1" in palette
```

- [ ] **Step 2: Run the test and confirm the contract is missing**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_premium_zones_use_muted_state_aware_palette -q
```

Expected: FAIL because `premiumDemandAccent()` does not exist.

- [ ] **Step 3: Add presentation-only zone palette helpers**

In `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`, replace the existing premium branches in `zoneColor()` and `zoneBorderColor()` with the following helper structure. Keep `zoneBaseColor()` unchanged for legacy mode:

```pine
premiumDemandAccent() =>
    color.rgb(70, 122, 117)

premiumSupplyAccent() =>
    color.rgb(166, 95, 83)

premiumNeutralAccent() =>
    color.rgb(112, 118, 124)

premiumZoneAccent(RawZone zone) =>
    zone.state == STATE_TAPPED or zone.setupState == SETUP_SHADOW_ONLY ? premiumNeutralAccent() : zone.demand ? premiumDemandAccent() : premiumSupplyAccent()

premiumZoneColor(RawZone zone) =>
    int fillTransparency = zone.state == STATE_TAPPED ? 94 : zone.setupState == SETUP_ARMED ? 87 : 92
    color.new(premiumZoneAccent(zone), fillTransparency)

premiumZoneBorderColor(RawZone zone) =>
    int borderTransparency = zone.setupState == SETUP_ARMED ? 42 : zone.state == STATE_TAPPED ? 76 : 62
    color.new(premiumZoneAccent(zone), borderTransparency)

zoneColor(RawZone zone) =>
    premiumVisuals ? premiumZoneColor(zone) : zoneBaseColor(zone)

zoneBorderColor(RawZone zone) =>
    premiumVisuals ? premiumZoneBorderColor(zone) : zone.demand ? color.teal : color.red

zoneBorderWidth(RawZone zone) =>
    displayMode == DISPLAY_SETUPS_ONLY and zone.setupState == SETUP_ARMED ? 2 : 1
```

Do not modify `zoneVisible()`, setup qualification, zone state transitions, or debug/audit visibility.

- [ ] **Step 4: Run the focused test**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_premium_zones_use_muted_state_aware_palette -q
```

Expected: PASS.

- [ ] **Step 5: Run the full visual contract**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py -q
```

Expected: all tests PASS.

- [ ] **Step 6: Commit the zone styling slice**

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
git commit -m "feat: add premium Pine zone palette"
```

### Task 2: Extend the position visual aggregate and object budget

**Files:**
- Modify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine:28-31,400-430,2990-3050`

- [ ] **Step 1: Write the failing aggregate and budget contract**

Append:

```python
def test_premium_position_group_owns_endpoint_labels_and_reserves_capacity() -> None:
    source = _source()
    visual_type = _body(source, "type PositionVisual", "\ntype EntryAttempt")
    deletion = _body(source, "deletePositionVisual(", "\npositionReservedExitLabels(")
    capacity = _body(source, "positionVisualEntryLabelCount() =>", "\npositionDisplayNumberForBar(")

    assert "label stopLabel" in visual_type
    assert "label targetLabel" in visual_type
    assert "label.delete(group.stopLabel)" in deletion
    assert "label.delete(group.targetLabel)" in deletion
    assert "premiumVisuals ? 4 : 2" in capacity
    assert "positionVisualEntryLabelCount() + 1" in capacity
    assert "POSITION_RESERVED_LABEL_SLOTS = POSITION_MAX_VISUAL_GROUPS * 5" in source
```

- [ ] **Step 2: Run the test and confirm the new handles are absent**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_premium_position_group_owns_endpoint_labels_and_reserves_capacity -q
```

Expected: FAIL because `stopLabel`, `targetLabel`, and `positionVisualEntryLabelCount()` are not defined.

- [ ] **Step 3: Extend `PositionVisual` and its deletion path**

Add the two label handles next to `entryLabel`:

```pine
    label entryPin
    label entryLabel
    label stopLabel
    label targetLabel
    label exitLabel
```

Extend `deletePositionVisual()` so all owned objects are deleted:

```pine
    if not na(group.stopLabel)
        label.delete(group.stopLabel)
    if not na(group.targetLabel)
        label.delete(group.targetLabel)
```

When committing a complete group, store the new handles with the existing handles:

```pine
                group.entryPin := entryPin
                group.entryLabel := entryLabel
                group.stopLabel := stopLabel
                group.targetLabel := targetLabel
                group.exitLabel := na
```

Set the same handles on the temporary rollback aggregate so failed creation cannot leak endpoint labels:

```pine
            partial.entryPin := entryPin
            partial.entryLabel := entryLabel
            partial.stopLabel := stopLabel
            partial.targetLabel := targetLabel
            deletePositionVisual(partial)
```

- [ ] **Step 4: Make capacity calculations depend on the visual mode**

Change the worst-case reservation and add a small helper:

```pine
const int POSITION_RESERVED_LABEL_SLOTS = POSITION_MAX_VISUAL_GROUPS * 5

positionVisualEntryLabelCount() =>
    premiumVisuals ? 4 : 2
```

Update `ensurePositionVisualCapacity()`:

```pine
ensurePositionVisualCapacity() =>
    int entryLabelCount = positionVisualEntryLabelCount()
    bool ready = array.size(positionVisuals) < positionHistoryLimit and visualLineSlotsAvailable(3) and visualLabelSlotsAvailable(entryLabelCount + 1, 0)
    int guard = 0
    while not ready and guard < POSITION_MAX_VISUAL_GROUPS
        bool evicted = evictOldestTerminalPositionVisual()
        if not evicted
            break
        guard += 1
        ready := array.size(positionVisuals) < positionHistoryLimit and visualLineSlotsAvailable(3) and visualLabelSlotsAvailable(entryLabelCount + 1, 0)
    ready
```

The `+ 1` reserves the future terminal exit label for the new active group. Existing active groups remain covered by `positionReservedExitLabels()`.

- [ ] **Step 5: Run the focused and full visual tests**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_premium_position_group_owns_endpoint_labels_and_reserves_capacity -q
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py -q
```

Expected: both commands PASS.

- [ ] **Step 6: Commit the aggregate and capacity slice**

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
git commit -m "feat: reserve atomic premium position visuals"
```

### Task 3: Render the compact execution rail and audit tooltip

**Files:**
- Modify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine:28,3060-3130`

- [ ] **Step 1: Replace the existing compact-entry assertions with the premium rail contract**

Update `test_entry_visual_is_compact_and_uses_immutable_plan_prices()` to retain its immutable-plan assertions and add these assertions:

```python
    assert "int rightBar = triggerBar + POSITION_LEVEL_BARS + lane * 2" in body
    assert 'attempt.core.demand ? "BUY" : "SELL"' in body
    assert '" · " + attempt.core.selectedModel' in body
    assert 'str.tostring(rewardRisk, "#.0") + "R"' in body
    assert "line.style_dashed" in body
    assert '"SL " + str.tostring(stopPrice, format.mintick)' in body
    assert '"TP " + str.tostring(targetPrice, format.mintick)' in body
    assert "group.stopLabel := stopLabel" in body
    assert "group.targetLabel := targetLabel" in body
    assert '"Execution: PAPER_ONLY"' in source
    assert '"PAPER"' not in _body(source, "string premiumCardText", "\npositionEntryTooltip(")
```

Also change the expected rail length constant:

```python
    assert "const int POSITION_LEVEL_BARS = 8" in source
```

- [ ] **Step 2: Run the focused test and confirm it fails**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_entry_visual_is_compact_and_uses_immutable_plan_prices -q
```

Expected: FAIL because the premium card, endpoint labels, dashed rails, and eight-bar span are absent.

- [ ] **Step 3: Add presentation helpers for colors, reward-to-risk, and card text**

Near the position visual helpers, add:

```pine
premiumEntryColor() =>
    color.rgb(63, 77, 88)

premiumLongColor() =>
    color.rgb(70, 122, 117)

premiumShortColor() =>
    color.rgb(166, 95, 83)

premiumStopColor() =>
    color.rgb(180, 106, 98)

premiumTargetColor() =>
    color.rgb(93, 136, 117)

positionRewardRisk(float entryPrice, float stopPrice, float targetPrice) =>
    float riskDistance = math.abs(entryPrice - stopPrice)
    float rewardDistance = math.abs(targetPrice - entryPrice)
    riskDistance > 0 ? rewardDistance / riskDistance : na

string premiumCardText(EntryAttempt attempt, float entryPrice, float rewardRisk) =>
    string side = attempt.core.demand ? "BUY" : "SELL"
    string ratio = na(rewardRisk) ? "—" : str.tostring(rewardRisk, "#.0") + "R"
    side + " · " + attempt.core.selectedModel + "\n" + str.tostring(entryPrice, format.mintick) + " · " + ratio
```

Change the constant to:

```pine
const int POSITION_LEVEL_BARS = 8
```

- [ ] **Step 4: Extend the tooltip without removing audit fields**

Update `positionEntryTooltip()` to accept `float rewardRisk` and include execution mode and ratio:

```pine
positionEntryTooltip(EntryAttempt attempt, int entryTicks, int stopTicks, int targetTicks, float rewardRisk) =>
    "Direction: " + (attempt.core.demand ? "LONG" : "SHORT") +
     "\nPosition: #" + str.tostring(attempt.core.visualDisplayNumber) +
     "\nExecution: PAPER_ONLY" +
     "\nSetup ID: " + attempt.core.setupId +
     "\nTrigger model: " + attempt.core.selectedModel +
     "\nTrigger epoch: " + str.tostring(attempt.core.selectedEventEpoch) +
     "\nE " + str.tostring(entryTicks * syminfo.mintick, format.mintick) +
     "\nSL " + str.tostring(stopTicks * syminfo.mintick, format.mintick) +
     "\nTP " + str.tostring(targetTicks * syminfo.mintick, format.mintick) +
     "\nR:R " + (na(rewardRisk) ? "—" : str.tostring(rewardRisk, "#.0"))
```

- [ ] **Step 5: Render premium and legacy variants from the same immutable facts**

At the start of `createPositionVisual()`, make the transient capacity request match the selected visual mode:

```pine
createPositionVisual(EntryAttempt attempt, bool commit) =>
    bool created = false
    int entryLabelCount = positionVisualEntryLabelCount()
    bool capacityReady = commit ? ensurePositionVisualCapacity() : visualLineSlotsAvailable(3) and visualLabelSlotsAvailable(entryLabelCount, 0)
```

Inside the `showActionableTradeMarkers and capacityReady` branch, replace the current layout and object creation with:

```pine
        int lane = math.max(attempt.core.visualDisplayNumber - 1, 0)
        int rightBar = triggerBar + POSITION_LEVEL_BARS + lane * 2
        float rewardRisk = positionRewardRisk(entryPrice, stopPrice, targetPrice)
        color directionColor = premiumVisuals ? (attempt.core.demand ? premiumLongColor() : premiumShortColor()) : attempt.core.demand ? color.new(color.teal, 8) : color.new(color.red, 8)
        color entryColor = premiumVisuals ? premiumEntryColor() : color.new(color.silver, 10)
        color stopColor = premiumVisuals ? premiumStopColor() : color.new(color.red, 5)
        color targetColor = premiumVisuals ? premiumTargetColor() : color.new(color.teal, 5)
        string compactText = premiumVisuals ? premiumCardText(attempt, entryPrice, rewardRisk) : (attempt.core.demand ? "LONG #" : "SHORT #") + str.tostring(attempt.core.visualDisplayNumber) + "\nE " + str.tostring(entryPrice, format.mintick)
        string tooltip = positionEntryTooltip(attempt, entryTicks, stopTicks, targetTicks, rewardRisk)
        line entryLine = line.new(triggerBar, entryPrice, rightBar, entryPrice, xloc = xloc.bar_index, extend = extend.none, color = entryColor, style = line.style_solid, width = 1)
        line stopLine = line.new(triggerBar, stopPrice, rightBar, stopPrice, xloc = xloc.bar_index, extend = extend.none, color = stopColor, style = premiumVisuals ? line.style_dashed : line.style_solid, width = 1)
        line targetLine = line.new(triggerBar, targetPrice, rightBar, targetPrice, xloc = xloc.bar_index, extend = extend.none, color = targetColor, style = premiumVisuals ? line.style_dashed : line.style_solid, width = 1)
        label entryPin = label.new(triggerBar, entryPrice, attempt.core.demand ? "▲" : "▼", xloc = xloc.bar_index, yloc = yloc.price, style = label.style_none, color = color.new(directionColor, 100), textcolor = directionColor, size = size.tiny)
        label entryLabel = label.new(rightBar, entryPrice, compactText, xloc = xloc.bar_index, yloc = yloc.price, style = label.style_label_left, color = directionColor, textcolor = color.white, size = size.tiny)
        label stopLabel = premiumVisuals ? label.new(rightBar, stopPrice, "SL " + str.tostring(stopPrice, format.mintick), xloc = xloc.bar_index, yloc = yloc.price, style = label.style_label_left, color = stopColor, textcolor = color.white, size = size.tiny) : na
        label targetLabel = premiumVisuals ? label.new(rightBar, targetPrice, "TP " + str.tostring(targetPrice, format.mintick), xloc = xloc.bar_index, yloc = yloc.price, style = label.style_label_left, color = targetColor, textcolor = color.white, size = size.tiny) : na
```

Set the shared tooltip and require the entire selected variant before commit:

```pine
        label.set_tooltip(entryPin, tooltip)
        label.set_tooltip(entryLabel, tooltip)
        if not na(stopLabel)
            label.set_tooltip(stopLabel, tooltip)
        if not na(targetLabel)
            label.set_tooltip(targetLabel, tooltip)
        bool endpointLabelsComplete = not premiumVisuals or not na(stopLabel) and not na(targetLabel)
        bool complete = not na(entryLine) and not na(stopLine) and not na(targetLine) and not na(entryPin) and not na(entryLabel) and endpointLabelsComplete
```

Store every handle in the committed aggregate:

```pine
                group.entryLine := entryLine
                group.stopLine := stopLine
                group.targetLine := targetLine
                group.entryPin := entryPin
                group.entryLabel := entryLabel
                group.stopLabel := stopLabel
                group.targetLabel := targetLabel
                group.exitLabel := na
```

Store every created handle before rollback:

```pine
            partial.entryLine := entryLine
            partial.stopLine := stopLine
            partial.targetLine := targetLine
            partial.entryPin := entryPin
            partial.entryLabel := entryLabel
            partial.stopLabel := stopLabel
            partial.targetLabel := targetLabel
            deletePositionVisual(partial)
```

- [ ] **Step 6: Run the focused and full visual tests**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_entry_visual_is_compact_and_uses_immutable_plan_prices -q
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py -q
```

Expected: both commands PASS.

- [ ] **Step 7: Commit the execution rail slice**

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
git commit -m "feat: render premium Pine execution rails"
```

### Task 4: Subdue terminal groups and preserve exact exit markers

**Files:**
- Modify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine:3130-3180`

- [ ] **Step 1: Write the failing terminal-state contract**

Append:

```python
def test_terminal_position_group_is_dimmed_once_before_exit_badge() -> None:
    source = _source()
    dimming = _body(source, "subdueTerminalPositionVisual(", "\nattachPositionExit(")
    exit_body = _body(source, "attachPositionExit(", "\nrenderPendingPositionVisuals(")

    assert "if premiumVisuals" in dimming
    assert "line.set_color(group.entryLine" in dimming
    assert "line.set_color(group.stopLine" in dimming
    assert "line.set_color(group.targetLine" in dimming
    assert "label.set_color(group.entryLabel" in dimming
    assert "label.set_color(group.stopLabel" in dimming
    assert "label.set_color(group.targetLabel" in dimming
    assert "subdueTerminalPositionVisual(group)" in exit_body
    assert "group.terminal := true" in exit_body
```

- [ ] **Step 2: Run the test and confirm the dimming helper is absent**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_terminal_position_group_is_dimmed_once_before_exit_badge -q
```

Expected: FAIL because `subdueTerminalPositionVisual()` does not exist.

- [ ] **Step 3: Add a premium-only terminal dimming helper**

Add immediately before `attachPositionExit()`:

```pine
subdueTerminalPositionVisual(PositionVisual group) =>
    if premiumVisuals
        color directionColor = group.demand ? premiumLongColor() : premiumShortColor()
        line.set_color(group.entryLine, color.new(premiumEntryColor(), 58))
        line.set_color(group.stopLine, color.new(premiumStopColor(), 62))
        line.set_color(group.targetLine, color.new(premiumTargetColor(), 62))
        label.set_textcolor(group.entryPin, color.new(directionColor, 58))
        label.set_color(group.entryLabel, color.new(directionColor, 58))
        if not na(group.stopLabel)
            label.set_color(group.stopLabel, color.new(premiumStopColor(), 62))
        if not na(group.targetLabel)
            label.set_color(group.targetLabel, color.new(premiumTargetColor(), 62))
    true
```

This helper changes presentation handles only; it must not modify entry, stop, target, exit, or terminal-selection facts.

- [ ] **Step 4: Invoke dimming only after the exit badge is attached**

In the successful branch of `attachPositionExit()`:

```pine
            if not na(group.exitLabel)
                label.set_tooltip(group.exitLabel, tooltip)
                subdueTerminalPositionVisual(group)
                group.terminal := true
                array.set(positionVisuals, visualIndex, group)
                attached := true
```

The existing early return when `group.exitLabel` already exists prevents repeated badge creation and repeated state transitions.

- [ ] **Step 5: Run the focused and full visual tests**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_terminal_position_group_is_dimmed_once_before_exit_badge -q
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py -q
```

Expected: both commands PASS.

- [ ] **Step 6: Commit the terminal-state slice**

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
git commit -m "feat: subdue completed Pine positions"
```

### Task 5: Run regression and scope verification

**Files:**
- Verify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`
- Verify: `scripts/pinescript/tests/test_snd_position_visuals_static.py`
- Reference: `docs/superpowers/specs/2026-08-29-premium-execution-rail-visuals-design.md`

- [ ] **Step 1: Run the complete focused Pine static suite**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py scripts/pinescript/tests/test_snd_release_neutral_candidate_static.py -q
```

Expected: all tests PASS.

- [ ] **Step 2: Run all static release-indicator tests that target this source**

Run:

```bash
rg -l "SND_RD_5M_V3_RELEASE\.pine" scripts/pinescript/tests -g '*.py' | sort
```

Pass the printed file list to pytest:

```bash
python3 -m pytest $(rg -l "SND_RD_5M_V3_RELEASE\.pine" scripts/pinescript/tests -g '*.py' | sort) -q
```

Expected: all collected tests PASS. If the shell reports an empty file list, stop because the static contract was not discovered.

- [ ] **Step 3: Verify immutable automation strings**

Run:

```bash
python3 -m pytest scripts/pinescript/tests/test_snd_position_visuals_static.py::test_alert_contract_text_remains_unchanged -q
```

Expected: PASS, including exactly three `alert(` calls and unchanged actionable entry/exit alertcondition text.

- [ ] **Step 4: Inspect the final diff for scope**

Run:

```bash
git diff --check
git diff --stat
git diff -- scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
```

Expected:

- `git diff --check` prints nothing.
- Only palette, zone-rendering, position-rendering, capacity, tooltip, exit-presentation, and static-test sections changed.
- Candidate detection, model arbitration, entry prices, stop/target facts, exit detection, payloads, `alert()`, and `alertcondition()` blocks are unchanged.

- [ ] **Step 5: Record TradingView validation as an explicit manual check**

Paste the final Pine source into TradingView's Pine Editor and confirm:

1. Pine v6 compilation succeeds with zero errors.
2. Premium visuals enabled: card shows `BUY/SELL · <model>`, entry, ratio, endpoint tags, and eight-bar rails.
3. Premium visuals disabled: legacy compact position rendering remains available.
4. A closed paper trade dims once and receives one exact-price exit badge.
5. Clean view shows pale fresh zones, stronger actionable zones, grey tapped zones, and no invalidated zones.
6. Raw audit retains invalidated-zone visibility and existing audit text.

Expected: all six checks pass. Capture a chart screenshot for the task handoff; do not change TradingView alerts during this visual validation.

- [ ] **Step 6: Commit any verification-only corrections**

If validation required corrections, repeat Steps 1–5 and then commit only the two scoped files:

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_position_visuals_static.py
git commit -m "fix: verify premium Pine execution visuals"
```

If no corrections were required, do not create an empty commit.
