# SND RD 5M V3 Rollback and Palette Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore the user-supplied SND RD 5M V3 Pine source and permanently protect its seven editable default color inputs from incompatible declaration changes.

**Architecture:** Treat the supplied attachment as the one-time rollback artifact, then add only a non-executable compatibility comment beside the existing `Colors` inputs. A focused Python static test locks the color input variables, defaults, labels, group, and order without freezing the rest of the Pine file, so future indicator versions remain possible.

**Tech Stack:** Pine Script v6, Python 3, pytest, static source assertions

---

### Task 1: Add the stable palette contract test

**Files:**
- Create: `scripts/pinescript/tests/test_snd_release_palette_static.py`
- Test: `scripts/pinescript/tests/test_snd_release_palette_static.py`

- [ ] **Step 1: Write the failing test**

```python
"""Regression contract for stable TradingView color-input identities."""

from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "SND_RD_5M_V3_RELEASE.pine"

EXPECTED_PALETTE = [
    'demandColor = input.color( color.new(color.rgb(63, 125, 115), 72), "Demand", group = "Colors")',
    'supplyColor = input.color( color.new(color.rgb(168, 95, 84), 76), "Supply", group = "Colors")',
    'tappedColor = input.color( color.new(color.gray, 82), "Tapped", group = "Colors")',
    'invalidatedColor = input.color( color.new(color.black, 88), "Invalidated", group = "Colors")',
    'liquidityPendingColor = input.color( color.new(color.rgb(65, 109, 120), 18), "Liquidity pending", group = "Colors")',
    'liquiditySweptColor = input.color( color.new(color.rgb(65, 109, 120), 55), "Liquidity swept", group = "Colors")',
    'liquiditySecondaryColor = input.color( color.new(color.rgb(65, 109, 120), 72), "Liquidity own extreme", group = "Colors")',
]


def test_palette_inputs_keep_compatible_identity_and_order() -> None:
    source = SCRIPT.read_text(encoding="utf-8")
    palette_lines = [line for line in source.splitlines() if line in EXPECTED_PALETTE]

    assert palette_lines == EXPECTED_PALETTE


def test_palette_compatibility_contract_is_documented() -> None:
    source = SCRIPT.read_text(encoding="utf-8")

    assert "PALETTE COMPATIBILITY CONTRACT" in source
    assert "Do not rename, reorder, or change the type of these seven inputs." in source
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `python3 -m pytest scripts/pinescript/tests/test_snd_release_palette_static.py -q`

Expected: FAIL because the current release lacks the exact rollback palette formatting and compatibility comment.

### Task 2: Restore the baseline and document compatibility

**Files:**
- Modify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine:1`
- Test: `scripts/pinescript/tests/test_snd_release_palette_static.py`

- [ ] **Step 1: Mechanically replace the release with the supplied rollback artifact**

Copy `/Users/ameeramer/.codex/attachments/75f95603-5576-4e7e-b594-c15dffc56e99/pasted-text.txt` over `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`, preserving the attachment content.

- [ ] **Step 2: Add the compatibility comment immediately above the color inputs**

```pinescript
// PALETTE COMPATIBILITY CONTRACT:
// Do not rename, reorder, or change the type of these seven inputs.
// Updating the same TradingView script preserves user-selected colors; new instances use these defaults.
```

- [ ] **Step 3: Run the focused test and verify GREEN**

Run: `python3 -m pytest scripts/pinescript/tests/test_snd_release_palette_static.py -q`

Expected: `2 passed`.

### Task 3: Verify rollback fidelity and regression safety

**Files:**
- Verify: `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine`
- Verify: `scripts/pinescript/tests/test_snd_release_palette_static.py`

- [ ] **Step 1: Compare normalized source with the attachment**

Strip carriage returns, the three added compatibility-comment lines, and the approved seven-line palette block from the restored source and normalized attachment, then compare the remaining source byte-for-byte.

Expected: no diff outside the approved palette block and compatibility comment.

- [ ] **Step 2: Run the complete Pine static suite**

Run: `python3 -m pytest scripts/pinescript/tests -q`

Expected: the palette test passes; report any pre-existing tests that intentionally describe code removed by the requested rollback rather than changing the rollback baseline.

- [ ] **Step 3: Review the scoped diff**

Run: `git diff -- scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_release_palette_static.py`

Expected: the Pine release is the supplied rollback plus the compatibility comment, and the only new test is the palette contract.

- [ ] **Step 4: Commit the implementation**

```bash
git add scripts/pinescript/SND_RD_5M_V3_RELEASE.pine scripts/pinescript/tests/test_snd_release_palette_static.py docs/superpowers/specs/2026-09-01-snd-v3-palette-persistence-design.md docs/superpowers/plans/2026-09-01-snd-v3-palette-persistence.md
git commit -m "fix: restore SND V3 palette defaults"
```
