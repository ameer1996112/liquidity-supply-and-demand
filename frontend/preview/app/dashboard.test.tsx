import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SyntheticDashboard } from './dashboard';

it('opens deterministic local fill and rejection evidence without fetching', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const fetch = vi.fn().mockRejectedValue(new Error('Unexpected network request'));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

  const row = (id: string): HTMLButtonElement => {
    const result = container.querySelector<HTMLButtonElement>(`button[data-signal-id="${id}"]`);
    if (!result) throw new Error(`Missing signal row: ${id}`);
    return result;
  };
  const dialog = () => document.querySelector('[role="dialog"]');
  try {
    act(() => root.render(<SyntheticDashboard />));
    expect(container.textContent).toContain('Synthetic EUR/USD · 5-minute');
    expect(container.querySelector('[aria-label="TradeOps sidebar"]')).toBeTruthy();
    expect(container.querySelector('header h1')?.textContent).toBe('Dashboard');
    expect(Array.from(container.querySelectorAll('main h2'), (heading) => heading.textContent))
      .toEqual(['Accounts', 'Trade Permissions', 'Open Positions', 'Latest Signals', 'Live Log']);
    expect(Array.from(container.querySelectorAll('nav a'), (link) => link.getAttribute('href')))
      .toEqual(['/', '/']);
    const filled = row('synthetic-eurusd-5m-fill-001');
    expect(filled.textContent).toContain('09:00 UTC');
    act(() => filled.click());
    expect(dialog()?.textContent).toContain('Simulated fill');
    expect(dialog()?.textContent).toContain('1.08520');
    expect(dialog()?.textContent).toContain('AI evidenceUnavailable');
    const close = dialog()?.querySelector<HTMLButtonElement>('button[aria-label="Close signal inspector"]');
    expect(close).toBeTruthy();
    act(() => close?.click());

    const rejected = row('synthetic-eurusd-5m-rejection-001');
    expect(rejected.textContent).toContain('09:05 UTC');
    act(() => rejected.click());
    expect(dialog()?.textContent).toContain('Quote evidence was unavailable');
    expect(dialog()?.textContent).toContain('No simulated fill');
    expect(dialog()?.textContent).not.toContain('1.08520');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    container.remove();
  }
});
