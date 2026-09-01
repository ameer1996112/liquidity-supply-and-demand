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
