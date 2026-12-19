"""Dashboard Summary API — aggregates multi-account PnL, positions, and stats."""

import json
import logging
import math
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, TypeAdapter, ValidationError

from src.adapters.supabase_api import get_api_supabase as _get_supabase

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])
PROJECT_ROOT = Path(__file__).resolve().parents[1]
OPTIMIZATION_RESULTS_DIR = PROJECT_ROOT / "scripts" / "optimization_results"
_TIMESTAMP = TypeAdapter(datetime)


# ── Helpers ────────────────────────────────────────────────────────────────────

def _derive_account_type(profile: dict) -> str:
    """Derive account_type string from evaluation_mode + evaluation_phase.
    Mirrors _infer_account_type() in api_broker_profiles.py."""
    if not profile.get("evaluation_mode"):
        return "personal"
    phase = profile.get("evaluation_phase", "phase1")
    if phase == "funded":
        return "funded"
    return "evaluation"


def _signal_pnl(s: dict) -> float | None:
    """Prefer reported USD, including zero. Only absent USD permits a legacy value."""
    value = s.get("pnl_usd")
    if value is None:
        value = s.get("pnl")
    if value is None or isinstance(value, bool):
        return None
    try:
        amount = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return amount if math.isfinite(amount) else None


def _reporting_time(signal: dict) -> datetime | None:
    timestamp = signal.get("closed_at") or signal.get("created_at")
    if not isinstance(timestamp, str):
        return None
    try:
        instant = _TIMESTAMP.validate_python(timestamp)
    except ValidationError:
        return None
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    return instant.astimezone(timezone.utc)


class _SignalMetrics(BaseModel):
    pnl_today: float | None = None
    pnl_total: float | None = None
    win_rate: float | None = None
    trades_today: int | None = None
    trades_90d: int | None = None


def _complete_pnl(values: list[float | None]) -> float | None:
    """Do not present an empty or partial sum as a complete period's result."""
    if not values or None in values:
        return None
    return round(math.fsum(value for value in values if value is not None), 2)


def _signal_metrics(signals: list[dict] | None, now: datetime) -> _SignalMetrics:
    if signals is None:
        return _SignalMetrics()

    today = now.date()
    values: list[float | None] = []
    daily: list[float | None] | None = []
    for signal in signals:
        reported_at = _reporting_time(signal)
        # A signal created inside the window can still close after this snapshot.
        if reported_at is not None and reported_at > now:
            continue
        value = _signal_pnl(signal)
        values.append(value)
        if reported_at is None:
            daily = None  # The creation window is known, but the reporting day is not.
        elif daily is not None and reported_at.date() == today:
            daily.append(value)

    total = _complete_pnl(values)
    wins = sum(value is not None and value > 0 for value in values)
    return _SignalMetrics(
        pnl_today=_complete_pnl(daily) if daily is not None else None,
        pnl_total=total,
        win_rate=round(wins / len(values) * 100, 1) if total is not None else None,
        trades_today=len(daily) if daily is not None else None,
        trades_90d=len(values),
    )


class AccountSummaryItem(_SignalMetrics):
    id: int
    name: str
    account_type: str
    run_mode: str
    connection_status: str
    positions_count: int | None


class DashboardSummary(BaseModel):
    total_pnl_today: float | None
    total_pnl_all_time: float | None  # Legacy wire name for the trailing 90 days.
    total_win_rate: float | None
    total_active_positions: int | None
    total_trades_today: int | None
    total_trades_90d: int | None
    max_drawdown_pct: float
    accounts: list[AccountSummaryItem]


def _read_json(path: Path, default: dict[str, Any]) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return default
    return payload if isinstance(payload, dict) else default


@router.get("/summary", response_model=DashboardSummary)
async def get_dashboard_summary() -> DashboardSummary:
    from src.adapters.supabase_api import is_supabase_connection_error, reset_api_supabase
    sb = _get_supabase()

    profiles: list[dict] = []
    active_profile_ids: set[int] = set()
    signals: list[dict] | None = None
    position_counts: Counter[int] | None = None

    # 1. Fetch trading-enabled broker profiles only
    try:
        profiles_resp = (
            sb.table("broker_profiles")
            .select("id, name, evaluation_mode, evaluation_phase, run_mode, connection_status", count="exact")
            .eq("is_active", True)
            .eq("selected_for_trading", True)
            .execute()
        )
        # Complete signal reads for a subset cannot establish portfolio totals.
        rows = profiles_resp.data
        profile_ids = {row["id"] for row in (rows or []) if type(row.get("id")) is int}
        if isinstance(rows, list) and profiles_resp.count == len(rows) == len(profile_ids):
            profiles = rows
            active_profile_ids = profile_ids
        else:
            logger.warning("dashboard/summary: incomplete broker profile discovery")
    except Exception as exc:
        if is_supabase_connection_error(exc):
            reset_api_supabase()
        logger.warning("dashboard/summary: failed to fetch broker profiles: %s", exc)

    # 2. Fetch closed signals for PnL stats (last 90 days)
    now = datetime.now(timezone.utc)
    since = (now - timedelta(days=90)).isoformat()
    if active_profile_ids:
        try:
            signals_resp = (
                sb.table("trading_signals")
                .select("broker_profile_id, status, pnl, pnl_usd, created_at, closed_at", count="exact")
                .in_("broker_profile_id", sorted(active_profile_ids))
                .in_("status", ["closed", "CLOSED", "executed", "EXECUTED"])
                .gte("created_at", since)
                .lte("created_at", now.isoformat())
                .execute()
            )
            # A row limit can truncate an otherwise successful query.
            if signals_resp.data is not None and signals_resp.count == len(signals_resp.data):
                signals = [
                    signal for signal in signals_resp.data
                    if signal.get("broker_profile_id") in active_profile_ids
                ]
            else:
                logger.warning("dashboard/summary: incomplete signal history")
        except Exception as exc:
            if is_supabase_connection_error(exc):
                reset_api_supabase()
            logger.warning("dashboard/summary: failed to fetch signals: %s", exc)

    # 3. Fetch open positions count
    if active_profile_ids:
        try:
            open_resp = (
                sb.table("trading_signals")
                .select("broker_profile_id", count="exact")
                .in_("broker_profile_id", sorted(active_profile_ids))
                .in_("status", ["active", "ACTIVE", "open", "OPEN"])
                .execute()
            )
            # Only a complete, scoped read can establish zero open positions.
            rows = open_resp.data
            if (
                isinstance(rows, list)
                and open_resp.count == len(rows)
                and all(row.get("broker_profile_id") in active_profile_ids for row in rows)
            ):
                position_counts = Counter(row["broker_profile_id"] for row in rows)
            else:
                logger.warning("dashboard/summary: incomplete open positions")
        except Exception as exc:
            if is_supabase_connection_error(exc):
                reset_api_supabase()
            logger.warning("dashboard/summary: failed to fetch open positions: %s", exc)

    account_items = []

    for profile in profiles:
        pid = profile["id"]
        acct_signals = None if signals is None else [s for s in signals if s.get("broker_profile_id") == pid]

        account_items.append(AccountSummaryItem(
            id=pid,
            name=profile["name"],
            account_type=_derive_account_type(profile),
            run_mode=profile.get("run_mode", "PAPER"),
            connection_status=profile.get("connection_status", "unknown"),
            positions_count=position_counts[pid] if position_counts is not None else None,
            **_signal_metrics(acct_signals, now).model_dump(),
        ))

    # Recompute from the underlying rows, never from rounded account amounts or rates.
    totals = _signal_metrics(signals, now)

    # Max drawdown — best-effort from daily_stats (Table unimplemented)
    max_drawdown_pct = 0.0

    return DashboardSummary(
        total_pnl_today=totals.pnl_today,
        total_pnl_all_time=totals.pnl_total,
        total_win_rate=totals.win_rate,
        total_active_positions=position_counts.total() if position_counts is not None else None,
        total_trades_today=totals.trades_today,
        total_trades_90d=totals.trades_90d,
        max_drawdown_pct=max_drawdown_pct,
        accounts=account_items,
    )


@router.get("/trade-permissions")
async def get_trade_permissions_dashboard() -> dict[str, Any]:
    daily = _read_json(
        OPTIMIZATION_RESULTS_DIR / "daily_trade_permissions.json",
        {"global_decision": "NO_TRADE", "permissions": {}, "blocked": {}, "watch_only": {}},
    )
    approved = _read_json(
        OPTIMIZATION_RESULTS_DIR / "approved_candidates.json",
        {"candidates": {}},
    )
    summary = _read_json(
        OPTIMIZATION_RESULTS_DIR / "pipeline_summary.json",
        {},
    )
    candidates = approved.get("candidates") if isinstance(approved.get("candidates"), dict) else {}
    return {
        "global_decision": daily.get("global_decision", "NO_TRADE"),
        "allowed_today": daily.get("permissions", {}),
        "blocked_today": daily.get("blocked", {}),
        "watch_only": daily.get("watch_only", {}),
        "no_trade_reasons": daily.get("reasons", summary.get("no_trade_reasons", [])),
        "research_approved_candidates": candidates,
        "expiring_candidates": summary.get("expiring_candidates", []),
        "recent_rejects": summary.get("recent_rejects", []),
        "issue_detector": summary.get("issue_detector", {"status": "not_available"}),
        "execution_health": summary.get("execution_health", {"status": "not_available"}),
        "account_risk_buffer": summary.get("account_risk_buffer", {"status": "not_available"}),
    }
