"""Regression contract for provable same-bar sweep/engagement ordering."""

from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "SND_RD_5M_V3_RELEASE.pine"


def _function_body(source: str, signature: str, next_signature: str) -> str:
    start = source.index(signature)
    end = source.index(next_signature, start)
    return source[start:end]


def test_same_bar_sweep_before_demand_engagement_can_be_proven_by_price_geometry() -> None:
    source = SCRIPT.read_text(encoding="utf-8")
    proof = _function_body(
        source,
        "sameBarSweepPrecedesEngagementByGeometry(RawZone zone) =>",
        "\nsetupHasAmbiguousLifecycleOrder(RawZone zone) =>",
    )

    assert "zone.liquiditySweptBar == zone.stateBar" in proof
    assert "zone.demand and open >= zone.liquidityExtreme" in proof
    assert "zone.liquidityExtreme > zone.top" in proof


def test_same_bar_sweep_before_supply_engagement_can_be_proven_by_price_geometry() -> None:
    source = SCRIPT.read_text(encoding="utf-8")
    proof = _function_body(
        source,
        "sameBarSweepPrecedesEngagementByGeometry(RawZone zone) =>",
        "\nsetupHasAmbiguousLifecycleOrder(RawZone zone) =>",
    )

    assert "not zone.demand and open <= zone.liquidityExtreme" in proof
    assert "zone.liquidityExtreme < zone.bottom" in proof


def test_same_bar_order_remains_ambiguous_without_geometric_proof() -> None:
    source = SCRIPT.read_text(encoding="utf-8")
    lifecycle = _function_body(
        source,
        "setupHasAmbiguousLifecycleOrder(RawZone zone) =>",
        "\nupdateSetupState(RawZone zone",
    )

    assert (
        "bool sameBarSweepOrdered = "
        "sameBarSweepPrecedesEngagementByGeometry(zone)" in lifecycle
    )
    assert "zone.liquiditySweptBar > zone.stateBar" in lifecycle
    assert (
        "zone.liquiditySweptBar == zone.stateBar and not sameBarSweepOrdered"
        in lifecycle
    )
    assert "ownBreakAndSweepAmbiguous or sweepAndEngagementAmbiguous" in lifecycle
