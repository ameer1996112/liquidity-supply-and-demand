import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivePosition } from '@/hooks/usePositions';
import { OpenPositionsTable } from './OpenPositionsTable';
import { buildOpenPositionFallback } from './openPositionFallback';

const position: ActivePosition = {
  id: 1, account_name: 'Test', symbol: 'EURUSD', side: 'buy', entry: null,
  sl: null, tp: null, size: 1, broker_order_id: null, current_price: null,
  live_pnl: null, live_pnl_pct: null, hold_duration_seconds: 3600,
  created_at: '2025-01-15T09:00:00Z', zone_type: null, entry_model: null,
  rr_ratio: null, is_stale: false, broker_exists: true,
};

describe('dashboard position evidence', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    container.remove();
  });

  it('keeps negative signs, distinguishes zero from missing and preserves focus after sorting', () => {
    const positions = [
      position,
      { ...position, id: 2, symbol: 'GBPUSD', live_pnl: -12.5 },
      { ...position, id: 3, symbol: 'USDJPY', live_pnl: 0 },
    ];
    act(() => root.render(<OpenPositionsTable positions={positions} isLoading={false} />));
    const rows = () => Array.from(container.querySelectorAll('tbody tr')).slice(1);
    expect(rows()[0].textContent).toContain('$0.00');
    expect(rows()[1].textContent).toContain('-$12.50');
    expect(rows()[2].textContent).toContain('Unavailable');
    const sort = container.querySelector<HTMLButtonElement>('th button');
    expect(sort).toBeTruthy();
    sort?.focus();
    act(() => sort?.click());
    expect(document.activeElement).toBe(sort);
    expect(container.querySelector('th')?.getAttribute('aria-sort')).toBe('ascending');
    expect(rows()[0].textContent).toContain('EURUSD');
  });

  it('distinguishes an unavailable position query from a successful empty result', () => {
    act(() => root.render(<OpenPositionsTable positions={[]} isLoading={false} isError />));
    expect(container.textContent).toContain('Position data unavailable');
    expect(container.textContent).not.toMatch(/No open positions|\d/);
    act(() => root.render(<OpenPositionsTable positions={[]} isLoading={false} />));
    expect(container.textContent).toContain('No open positions');
  });

  it('does not present a fallback signal as a confirmed broker snapshot or invent size and P&L', () => {
    const fallback = buildOpenPositionFallback([{
      id: 'signal-A', symbol: 'EURUSD', created_at: position.created_at, status: 'open', side: 'buy',
    }]);
    expect(fallback[0]).toMatchObject({ id: 'signal-A', size: null, live_pnl: null });
    expect(fallback[0]).not.toHaveProperty('broker_exists');
    act(() => root.render(<OpenPositionsTable positions={fallback} isLoading={false} isFallback />));
    expect(container.textContent).toContain('Signal fallback');
    expect(container.textContent).toMatch(/unconfirmed/i);
    expect(container.textContent).not.toMatch(/0\.00L|\$0|1 open/i);
  });
});
