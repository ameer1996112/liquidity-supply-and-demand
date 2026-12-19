import { describe, expect, it } from 'vitest';

import { resolveTopBarTodayPnl } from './topBarTodayPnl';

describe('resolveTopBarTodayPnl', () => {
  it('keeps unavailable dashboard results distinct from secondary daily figures', () => {
    const summary = {
      total_pnl_today: null, total_pnl_all_time: null, total_win_rate: null,
      total_active_positions: 0, total_trades_today: 1, total_trades_90d: 1, max_drawdown_pct: 0,
      accounts: [{
        id: 1, name: 'Example', account_type: 'personal' as const, run_mode: 'PAPER' as const,
        connection_status: 'unknown' as const, pnl_today: null, pnl_total: null,
        positions_count: 0, win_rate: null, trades_today: 1, trades_90d: 1,
      }],
    };
    const args = {
      mode: 'PAPER' as const, summary,
      activeTradingAccounts: [{ account_name: 'Example', daily_pnl: 25 }],
      stats: { paper_daily_pnl: 25, pnl_source: 'signal_records' as const },
      risk: { paper_daily_pnl: 25 },
    };
    for (const selectedAccountName of [null, 'Example']) {
      expect(resolveTopBarTodayPnl({ ...args, selectedAccountName })).toBeNull();
      const known = {
        ...summary, total_pnl_today: 0, accounts: [{ ...summary.accounts[0], pnl_today: 0 }],
      };
      expect(resolveTopBarTodayPnl({ ...args, selectedAccountName, summary: known })?.value).toBe(0);
    }
  });

  it('requires evidence for a zero dashboard total and keeps a documented break-even day', () => {
    const input = {
      mode: 'PAPER' as const,
      selectedAccountName: null,
      activeTradingAccounts: [],
      summary: {
        total_pnl_today: 0, total_pnl_all_time: 0, total_win_rate: 0, total_active_positions: 0,
        total_trades_today: 0, total_trades_90d: 2, max_drawdown_pct: 0, accounts: [],
      },
    };
    expect(resolveTopBarTodayPnl(input)).toBeNull();
    expect(resolveTopBarTodayPnl({
      ...input,
      summary: { ...input.summary, total_trades_today: 2 },
    })?.value).toBe(0);
    expect(resolveTopBarTodayPnl({
      ...input, summary: { ...input.summary, total_pnl_today: 25, total_trades_today: 1, total_trades_90d: undefined },
    })).toBeNull();
    expect(resolveTopBarTodayPnl({
      ...input, summary: { ...input.summary, total_pnl_today: 5, total_trades_today: 1, total_pnl_all_time: null },
    })?.value).toBe(5);
  });

  it('keeps paper, live and dry-run daily fallback evidence separate', () => {
    const source = {
      selectedAccountName: null,
      activeTradingAccounts: [],
      stats: { pnl_source: 'signal_records' as const, live_daily_pnl: 50, paper_pnl_24h: 43 },
      risk: { paper_daily_pnl: -12, live_daily_pnl: 60 },
    };
    expect(resolveTopBarTodayPnl({ ...source, mode: 'PAPER' })).toMatchObject({ value: -12, scope: 'PAPER' });
    expect(resolveTopBarTodayPnl({ ...source, mode: 'LIVE' })).toMatchObject({ value: 50, scope: 'LIVE' });
    expect(resolveTopBarTodayPnl({ ...source, mode: 'DRY_RUN' })).toBeNull();
    expect(resolveTopBarTodayPnl({ ...source, mode: 'PAPER', risk: undefined })).toBeNull();
  });

  it('does not report mock daily stats or a broker-only profile placeholder as performance', () => {
    expect(resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: null,
      activeTradingAccounts: [{ account_name: 'A', strategy_type: 'BROKER_PROFILE', daily_pnl: 0 }],
      stats: { paper_daily_pnl: 32.2 },
    })).toBeNull();
  });

  it('does not sum missing account data as zero or substitute a global value for an account', () => {
    expect(resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: null,
      activeTradingAccounts: [{ account_name: 'A', daily_pnl: 12 }, { account_name: 'B' }],
    })).toBeNull();
    expect(resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: 'A',
      activeTradingAccounts: [{ account_name: 'A' }],
      stats: { paper_daily_pnl: 15, pnl_source: 'signal_records' },
      risk: { paper_daily_pnl: -5 },
    })).toBeNull();
    expect(resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: 'A',
      activeTradingAccounts: [{ account_name: 'A', daily_pnl: 0 }],
    })?.value).toBe(0);
  });

  it('prefers dashboard summary total for global today pnl', () => {
    const value = resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: null,
      activeTradingAccounts: [
        { account_name: 'ACG-DEMO-2', daily_pnl: -144.9 },
        { account_name: 'ACG-DEMO-3', daily_pnl: 0 },
      ],
      summary: {
        total_pnl_today: -444.79,
        total_pnl_all_time: -4446.06,
        total_win_rate: 27.8,
        total_active_positions: 0,
        total_trades_today: 2,
        total_trades_90d: 18,
        max_drawdown_pct: 0,
        accounts: [],
      },
      stats: { paper_daily_pnl: -144.9, pnl_source: 'signal_records' },
      risk: { paper_daily_pnl: -144.9 },
    });

    expect(value?.value).toBe(-444.79);
    expect(value?.scope).toBe('Trading-enabled accounts');
  });

  it('prefers matching dashboard summary account pnl for selected account', () => {
    const value = resolveTopBarTodayPnl({
      mode: 'PAPER',
      selectedAccountName: 'ACG-DEMO-3',
      activeTradingAccounts: [
        { account_name: 'ACG-DEMO-2', daily_pnl: -144.9 },
        { account_name: 'ACG-DEMO-3', daily_pnl: 0 },
      ],
      summary: {
        total_pnl_today: -444.79,
        total_pnl_all_time: -4446.06,
        total_win_rate: 27.8,
        total_active_positions: 0,
        total_trades_today: 2,
        total_trades_90d: 18,
        max_drawdown_pct: 0,
        accounts: [
          {
            id: 4,
            name: 'ACG-DEMO-2',
            account_type: 'evaluation',
            run_mode: 'LIVE',
            connection_status: 'connected',
            pnl_today: -143.75,
            pnl_total: -4145.02,
            positions_count: 0,
            win_rate: 28.6,
            trades_today: 1,
            trades_90d: 7,
          },
          {
            id: 10,
            name: 'ACG-DEMO-3',
            account_type: 'evaluation',
            run_mode: 'LIVE',
            connection_status: 'connected',
            pnl_today: -301.04,
            pnl_total: -301.04,
            positions_count: 0,
            win_rate: 0,
            trades_today: 1,
            trades_90d: 11,
          },
        ],
      },
      stats: { paper_daily_pnl: -144.9, pnl_source: 'signal_records' },
      risk: { paper_daily_pnl: -144.9 },
    });

    expect(value?.value).toBe(-301.04);
    expect(value?.scope).toBe('ACG-DEMO-3');
  });
});
