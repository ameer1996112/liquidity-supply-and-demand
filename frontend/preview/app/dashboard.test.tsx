import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SyntheticDashboard } from './dashboard';

it('opens deterministic local fill and rejection evidence without fetching', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const fetch = vi.fn().mockRejectedValue(new Error('Unexpected network request'));
  const connect = vi.fn(() => { throw new Error('Unexpected connection'); });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('WebSocket', connect);
  vi.stubGlobal('EventSource', connect);
  vi.stubGlobal('XMLHttpRequest', connect);
  const polling = vi.spyOn(globalThis, 'setInterval');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

  const row = (id: string): HTMLButtonElement => {
    const result = container.querySelector<HTMLButtonElement>(`button[data-signal-id="${id}"]`);
    if (!result) throw new Error(`Missing signal row: ${id}`);
    return result;
  };
  const dialog = () => document.querySelector('[role="dialog"]');
  try {
    act(() => root.render(<SyntheticDashboard />));
    expect(container.querySelector('header')?.textContent).toContain('EUR/USD');
    expect(container.querySelector('[aria-label="TradeOps sidebar"]')).toBeTruthy();
    expect(container.querySelector('header h1')?.textContent).toBe('Dashboard');
    expect(Array.from(container.querySelectorAll('header dl > div'), (item) => item.textContent))
      .toEqual(['ConnectionLocal', 'SourceSynthetic', 'AccessRead-only', 'ExecutionDisabled']);
    expect(Array.from(container.querySelectorAll('main h2'), (heading) => heading.textContent))
      .toEqual(['Latest Signals']);
    expect(container.textContent).not.toMatch(/\blive\b|\bpaper\b|accounts|trade permissions|alert setup|notifications|settings|broker/i);
    expect(container.textContent).toContain('Chart, positions and performance unavailable');
    expect(container.textContent).not.toMatch(/\$|\b0\.00\b|\b0%/);
    expect(Array.from(container.querySelectorAll('nav a'), (link) => link.getAttribute('href')))
      .toEqual(['/', '/']);
    const filled = row('synthetic-eurusd-5m-fill-001');
    expect(filled.textContent).toContain('09:00 UTC');
    act(() => filled.click());
    expect(dialog()?.textContent).toContain('Simulated fill');
    expect(dialog()?.textContent).toContain('1.08520');
    expect(dialog()?.textContent).toContain('USD per EUR');
    expect(dialog()?.textContent).toContain('09:00:01 UTC');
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
    expect(connect).not.toHaveBeenCalled();
    expect(polling).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    polling.mockRestore();
    vi.unstubAllGlobals();
    container.remove();
  }
});
