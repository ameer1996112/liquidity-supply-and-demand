"""Synthetic checks for the dashboard's P&L and open-position reporting."""

import asyncio
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from src import api_dashboard as dashboard


NOW = datetime(2025, 1, 15, 12, tzinfo=timezone.utc)
TODAY = NOW.isoformat()
YESTERDAY = (NOW - timedelta(days=1)).isoformat()
Report = Callable[..., dashboard.DashboardSummary]


def signal(**fields: object) -> dict:
    return {
        "broker_profile_id": 1,
        "status": "closed",
        "created_at": TODAY,
        "closed_at": TODAY,
        **fields,
    }


def profile(pid: int) -> dict:
    return {"id": pid, "name": f"Example {pid}", "is_active": True, "selected_for_trading": True}


@pytest.fixture
def profile_query() -> Mock:
    query = Mock()
    query.eq.return_value = query
    return query


@pytest.fixture
def history() -> Mock:
    query = Mock()
    query.gte.return_value = query
    query.lte.return_value = query
    query.in_.return_value = query
    return query


@pytest.fixture
def positions() -> Mock:
    query = Mock()
    query.in_.return_value = query
    query.execute.return_value = SimpleNamespace(data=[], count=0)
    return query


@pytest.fixture
def dashboard_db(monkeypatch: pytest.MonkeyPatch) -> Mock:
    client = Mock()
    monkeypatch.setattr(dashboard, "_get_supabase", lambda: client)
    return client


@pytest.fixture
def report(
    monkeypatch: pytest.MonkeyPatch, dashboard_db: Mock, profile_query: Mock, history: Mock, positions: Mock,
) -> Report:
    """Run the real summary handler against synthetic query results only."""
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(dashboard, "datetime", clock)

    def run(
        rows: list[dict] | Exception,
        *,
        accounts: int = 1,
        count: int | None = None,
        now: datetime = NOW,
    ) -> dashboard.DashboardSummary:
        clock.now.return_value = now
        profiles = [profile(i) for i in range(1, accounts + 1)]
        history.execute.side_effect = None
        if isinstance(rows, Exception):
            history.execute.side_effect = rows
        else:
            history.execute.return_value = SimpleNamespace(data=rows, count=len(rows) if count is None else count)
        profile_query.execute.return_value = SimpleNamespace(data=profiles, count=len(profiles))
        dashboard_db.table.return_value.select.side_effect = [profile_query, history, positions]
        return asyncio.run(dashboard.get_dashboard_summary())

    return run


def test_discovery_requests_an_exact_enabled_profile_count(
    report: Report, dashboard_db: Mock, profile_query: Mock,
) -> None:
    report([])
    dashboard_db.table.assert_any_call("broker_profiles")
    assert dashboard_db.table.return_value.select.call_args_list[0].kwargs.get("count") == "exact"
    profile_query.eq.assert_any_call("is_active", True)
    profile_query.eq.assert_any_call("selected_for_trading", True)


def test_truncated_discovery_cannot_report_a_subset_as_the_portfolio(
    report: Report, profile_query: Mock, history: Mock, positions: Mock,
) -> None:
    # Only the omitted second account has an open position.
    profile_query.execute.side_effect = [
        SimpleNamespace(data=[profile(1)], count=2),
        SimpleNamespace(data=[profile(1), profile(2)], count=2),
    ]
    partial = report([signal(pnl_usd=25)])
    assert partial.total_active_positions is None
    assert partial.total_pnl_today is partial.total_pnl_all_time is partial.total_win_rate is None
    assert partial.total_trades_today is partial.total_trades_90d is None
    assert partial.accounts == []
    history.execute.assert_not_called()
    positions.execute.assert_not_called()

    positions.execute.return_value = SimpleNamespace(data=[{"broker_profile_id": 2}], count=1)
    complete = report([signal(pnl_usd=25)])
    assert [account.positions_count for account in complete.accounts] == [0, 1]
    assert complete.total_active_positions == 1
    assert (complete.total_pnl_today, complete.total_pnl_all_time, complete.total_win_rate) == (25, 25, 100)


@pytest.mark.parametrize(
    "response",
    [
        pytest.param(SimpleNamespace(data=[profile(1)], count=None), id="missing-count"),
        pytest.param(SimpleNamespace(data=[profile(1)], count=0), id="wrong-count"),
        pytest.param(SimpleNamespace(data=[profile(1), profile(1)], count=2), id="duplicate-id"),
        pytest.param(SimpleNamespace(data=[profile(1), {**profile(2), "id": None}], count=2), id="missing-id"),
        pytest.param(SimpleNamespace(data=[{**profile(1), "id": True}], count=1), id="invalid-id"),
        pytest.param(SimpleNamespace(data=None, count=0), id="missing-data"),
        pytest.param(RuntimeError("profile read unavailable"), id="failed"),
    ],
)
def test_unverified_discovery_withholds_counts_and_pnl(
    report: Report, profile_query: Mock, dashboard_db: Mock, response: SimpleNamespace | Exception,
) -> None:
    profile_query.execute.side_effect = [response]
    summary = report([signal(pnl_usd=0)])
    assert summary.accounts == []
    assert summary.total_active_positions is summary.total_trades_today is summary.total_trades_90d is None
    assert summary.total_pnl_today is summary.total_pnl_all_time is summary.total_win_rate is None
    dashboard_db.table.assert_called_once_with("broker_profiles")


def test_history_is_bounded_by_creation_time_and_enabled_profiles(report: Report, history: Mock) -> None:
    report([], accounts=2)
    history.gte.assert_called_once_with("created_at", (NOW - timedelta(days=90)).isoformat())
    history.lte.assert_called_once_with("created_at", NOW.isoformat())
    history.in_.assert_any_call("status", ["closed", "CLOSED", "executed", "EXECUTED"])
    history.in_.assert_any_call("broker_profile_id", [1, 2])


@pytest.mark.parametrize(
    ("row", "expected"),
    [
        ({"pnl_usd": 0, "pnl": 25}, 0),
        ({"pnl_usd": 0.0, "pnl": -30}, 0),
        ({"pnl_usd": 12.25, "pnl": -50}, 12.25),
        ({"pnl_usd": -4.75, "pnl": 50}, -4.75),
        ({"pnl": 15}, 15),
        ({"pnl_usd": None, "pnl": -8}, -8),
        ({"pnl_usd": None, "pnl": 0}, 0),
        ({"pnl_usd": None, "pnl": None}, None),
        ({}, None),
    ],
)
def test_signal_pnl_uses_legacy_only_when_usd_is_absent(row: dict, expected: float | None) -> None:
    assert dashboard._signal_pnl(row) == expected


def test_break_even_cannot_become_a_legacy_win(report: Report) -> None:
    summary = report([signal(pnl_usd=0, pnl=25)])
    account = summary.accounts[0]
    assert (summary.total_pnl_today, summary.total_pnl_all_time, summary.total_win_rate) == (0, 0, 0)
    assert (account.pnl_today, account.pnl_total, account.win_rate) == (0, 0, 0)
    assert account.trades_today == summary.total_trades_today == 1


@pytest.mark.parametrize(
    ("fields", "pnl", "rate"),
    [
        ({"pnl_usd": None, "pnl": 25}, 25, 100),
        ({"pnl_usd": 12, "pnl": -25}, 12, 100),
        ({"pnl_usd": -5, "pnl": 25}, -5, 0),
        ({"pnl": 0}, 0, 0),
    ],
)
def test_reported_value_and_win_rate_reach_both_scopes(
    report: Report, fields: dict, pnl: int, rate: int,
) -> None:
    summary = report([signal(**fields)])
    account = summary.accounts[0]
    assert (summary.total_pnl_today, summary.total_pnl_all_time, summary.total_win_rate) == (pnl, pnl, rate)
    assert (account.pnl_today, account.pnl_total, account.win_rate) == (pnl, pnl, rate)


def test_mixed_accounts_use_their_own_daily_and_weighted_90_day_results(report: Report) -> None:
    summary = report([
        signal(pnl_usd=0, pnl=25),
        signal(pnl_usd=-7.25, pnl=50),
        signal(created_at=YESTERDAY, closed_at=YESTERDAY, pnl_usd=None, pnl=12.50),
        signal(broker_profile_id=2, status="EXECUTED", pnl_usd=4, pnl=-9),
        signal(broker_profile_id=99, pnl_usd=1000),
    ], accounts=2)
    first, second = summary.accounts
    assert (first.pnl_today, first.pnl_total, first.win_rate) == (-7.25, 5.25, 33.3)
    assert (second.pnl_today, second.pnl_total, second.win_rate) == (4, 4, 100)
    assert (summary.total_pnl_today, summary.total_pnl_all_time) == (-3.25, 9.25)
    assert summary.total_win_rate == 50
    assert summary.total_trades_today == 3
    assert summary.total_trades_90d == 4


@pytest.mark.parametrize("rows", [[], [signal()], [signal(pnl_usd=None, pnl=None)], RuntimeError("offline")])
def test_unavailable_evidence_is_neither_zero_nor_a_loss(report: Report, rows: list[dict] | Exception) -> None:
    summary = report(rows)
    account = summary.accounts[0]
    assert (account.pnl_today, account.pnl_total, account.win_rate) == (None, None, None)
    assert (summary.total_pnl_today, summary.total_pnl_all_time, summary.total_win_rate) == (None, None, None)


def test_incomplete_period_does_not_mask_other_accounts_or_complete_days(report: Report) -> None:
    summary = report([
        signal(pnl_usd=5),
        signal(created_at=YESTERDAY, closed_at=YESTERDAY, broker_profile_id=2),
    ], accounts=2)
    assert summary.total_pnl_today == 5
    assert summary.total_pnl_all_time is None
    assert summary.total_win_rate is None
    assert summary.accounts[0].win_rate == 100
    assert summary.accounts[1].pnl_total is None


def test_zero_outside_today_still_has_a_90_day_sample(report: Report) -> None:
    summary = report([signal(created_at=YESTERDAY, closed_at=YESTERDAY, pnl_usd=0)])
    assert summary.total_pnl_today is None
    assert summary.total_trades_today == 0
    assert summary.total_trades_90d == 1
    assert (summary.total_pnl_all_time, summary.total_win_rate) == (0, 0)


def test_daily_window_uses_utc_close_or_creation_and_preserves_a_net_zero(report: Report) -> None:
    summary = report([
        signal(created_at=YESTERDAY, closed_at="2025-01-14T23:00:00-01:00", pnl_usd=10),
        signal(created_at=YESTERDAY, closed_at="2025-01-15T00:01:00+02:00", pnl_usd=5),
        signal(closed_at=None, pnl=-10),
    ])
    assert (summary.total_trades_today, summary.total_pnl_today) == (2, 0)
    assert (summary.total_pnl_all_time, summary.total_win_rate) == (5, 66.7)


def test_missing_trade_result_invalidates_only_the_affected_scopes(report: Report) -> None:
    summary = report([signal(pnl_usd=2), signal(broker_profile_id=2)], accounts=2)
    assert summary.accounts[0].pnl_today == 2
    assert summary.accounts[1].pnl_today is None
    assert summary.total_trades_today == 2
    assert summary.total_pnl_today is None
    assert summary.total_win_rate is None


def test_failed_history_query_cannot_establish_zero_trades(report: Report) -> None:
    failed = report(RuntimeError("offline"))
    assert failed.total_trades_today is failed.total_trades_90d is None
    empty = report([])
    assert empty.total_trades_today == empty.total_trades_90d == 0


@pytest.mark.parametrize("invalid", [False, "", "not a number", float("nan"), float("inf")])
def test_invalid_usd_does_not_resurrect_a_legacy_win(invalid: object) -> None:
    assert dashboard._signal_pnl({"pnl_usd": invalid, "pnl": 25}) is None


def test_daily_window_accepts_fractional_seconds_and_utc_z_suffix(report: Report) -> None:
    summary = report([
        signal(closed_at="2025-01-15T00:00:00.00001Z", pnl_usd=-2),
        signal(closed_at="2025-01-15T01:59:59.9+02:00", created_at=YESTERDAY, pnl_usd=3),
    ])
    assert (summary.total_trades_today, summary.total_pnl_today) == (1, -2)
    assert summary.total_pnl_all_time == 1


def test_unknown_close_date_cannot_be_assigned_to_today(report: Report) -> None:
    summary = report([signal(closed_at="invalid", pnl_usd=5)])
    assert summary.total_trades_today is summary.total_pnl_today is None
    assert summary.total_pnl_all_time == 5


def test_truncated_history_is_not_a_complete_result(report: Report) -> None:
    summary = report([signal(pnl_usd=5)], count=2)
    assert summary.total_trades_90d is summary.total_trades_today is None
    assert summary.total_pnl_today is summary.total_pnl_all_time is summary.total_win_rate is None
    assert summary.accounts[0].pnl_total is None


def test_no_enabled_accounts_returns_no_performance(report: Report, dashboard_db: Mock) -> None:
    summary = report([], accounts=0)
    assert summary.accounts == []
    assert summary.total_pnl_today is summary.total_pnl_all_time is summary.total_win_rate is None
    assert summary.total_active_positions is None
    dashboard_db.table.assert_called_once_with("broker_profiles")


@pytest.mark.parametrize(
    "close",
    ["2025-01-15T12:00:01Z", "2025-01-15T14:00:01+02:00", "2025-01-15T07:00:01-05:00"],
)
def test_future_close_enters_both_scopes_only_at_the_close_instant(report: Report, close: str) -> None:
    row = signal(created_at="2025-01-15T09:00:00Z", closed_at=close, pnl_usd=25)
    early = report([row])
    account = early.accounts[0]
    assert (early.total_pnl_today, early.total_pnl_all_time, early.total_win_rate) == (None, None, None)
    assert (account.pnl_today, account.pnl_total, account.win_rate) == (None, None, None)
    assert (early.total_trades_today, early.total_trades_90d) == (0, 0)
    assert (account.trades_today, account.trades_90d) == (0, 0)

    for seconds in (1, 2):
        eligible = report([row], now=NOW + timedelta(seconds=seconds))
        account = eligible.accounts[0]
        assert (eligible.total_pnl_today, eligible.total_pnl_all_time, eligible.total_win_rate) == (25, 25, 100)
        assert (account.pnl_today, account.pnl_total, account.win_rate) == (25, 25, 100)
        assert (eligible.total_trades_today, eligible.total_trades_90d) == (1, 1)
        assert (account.trades_today, account.trades_90d) == (1, 1)


def test_future_rows_do_not_change_known_results_or_supply_missing_evidence(report: Report) -> None:
    summary = report([
        signal(pnl_usd=0, pnl=25),
        signal(closed_at="2025-01-15T12:00:00.000001Z", pnl_usd=25),
        signal(broker_profile_id=2, created_at=YESTERDAY, closed_at=YESTERDAY, pnl_usd=-5),
        signal(broker_profile_id=2, closed_at="2025-01-16T00:00:00Z"),
    ], accounts=2)
    first, second = summary.accounts
    assert (first.pnl_today, first.pnl_total, first.win_rate) == (0, 0, 0)
    assert (second.pnl_today, second.pnl_total, second.win_rate) == (None, -5, 0)
    assert (summary.total_pnl_today, summary.total_pnl_all_time, summary.total_win_rate) == (0, -5, 0)
    assert (summary.total_trades_today, summary.total_trades_90d) == (1, 2)


def test_failed_position_read_does_not_report_zero_or_hide_pnl(report: Report, positions: Mock) -> None:
    positions.execute.side_effect = RuntimeError("positions unavailable")
    summary = report([signal(pnl_usd=0)], accounts=2)
    assert summary.total_active_positions is None
    assert all(account.positions_count is None for account in summary.accounts)
    assert summary.total_pnl_today == summary.total_pnl_all_time == summary.total_win_rate == 0


@pytest.mark.parametrize(
    ("rows", "count"),
    [
        (None, 0),
        ([], None),
        ([], 1),
        ([{"broker_profile_id": 1}], 2),
        ([{}], 1),
        ([{"broker_profile_id": 99}], 1),
    ],
)
def test_incomplete_position_read_never_establishes_exposure(
    report: Report, positions: Mock, rows: list[dict] | None, count: int | None,
) -> None:
    positions.execute.return_value = SimpleNamespace(data=rows, count=count)
    summary = report([], accounts=2)
    assert summary.total_active_positions is None
    assert all(account.positions_count is None for account in summary.accounts)


def test_complete_empty_position_read_supports_zero_even_when_history_fails(report: Report) -> None:
    summary = report(RuntimeError("history unavailable"), accounts=2)
    assert summary.total_active_positions == 0
    assert [account.positions_count for account in summary.accounts] == [0, 0]
    assert summary.total_pnl_all_time is None


def test_complete_positions_are_counted_per_enabled_profile(
    report: Report, dashboard_db: Mock, positions: Mock,
) -> None:
    positions.execute.return_value = SimpleNamespace(
        data=[{"broker_profile_id": 1}, {"broker_profile_id": 1}, {"broker_profile_id": 2}],
        count=3,
    )
    summary = report([], accounts=3)
    dashboard_db.table.return_value.select.assert_any_call("broker_profile_id", count="exact")
    positions.in_.assert_any_call("broker_profile_id", [1, 2, 3])
    positions.in_.assert_any_call("status", ["active", "ACTIVE", "open", "OPEN"])
    assert summary.total_active_positions == 3
    assert [account.positions_count for account in summary.accounts] == [2, 1, 0]
