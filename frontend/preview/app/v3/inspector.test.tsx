import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from '../dashboard';

describe('synthetic V3 inspection', () => {
  let container: HTMLDivElement;
  let root: Root;

  function click(name: string) {
    const button = [...container.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === name);
    if (!button) throw new Error(`Missing ${name}`);
    act(() => button.click());
  }

  function choose(value: string) {
    const select = container.querySelector('select')!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<SyntheticDashboard />));
    click('V3 zone inspector');
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders the selected prefix without leaking later candles, decisions or simulated fills', () => {
    const bars = () => container.querySelectorAll('svg [data-candle]').length;
    expect(bars()).toBe(13);
    expect(container.textContent).toContain('Long observation');
    expect(container.textContent).toContain('1.08460 – 1.08510');
    expect(container.textContent).toContain('FillUnavailable');
    expect(container.textContent).not.toMatch(/synthetic-fill|Simulated fill|1\.08520/);
    click('Previous candle');
    expect(bars()).toBe(12);
    expect(container.textContent).toContain('Awaiting first touch');
    expect(container.textContent).not.toMatch(/1\.08578|1\.08778|Long observation/);
    click('First candle');
    expect(bars()).toBe(1);
    expect(container.querySelector('svg [data-zone]')).toBeNull();
    expect(container.textContent).toContain('Awaiting confirmation');
    click('Next candle');
    expect(bars()).toBe(2);
    click('Next candle');
    expect(container.querySelector('svg [data-zone]')?.getAttribute('data-zone')).toBe('demand');
    click('Latest candle');
    expect(bars()).toBe(13);
    expect(container.textContent).toContain('Long observation');
  });

  it('resets evidence on case and view changes with no network connections or polling', () => {
    const connect = vi.fn(() => { throw new Error('Unexpected connection'); });
    for (const key of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource']) vi.stubGlobal(key, connect);
    const timer = vi.spyOn(globalThis, 'setInterval');
    choose('supply');
    expect(container.textContent).toContain('Short observation');
    expect(container.textContent).toContain('1.08522 – 1.08592');
    expect(container.textContent).toContain('1.08254');
    choose('early');
    expect(container.textContent).toContain('Touch rejected');
    expect(container.textContent).not.toMatch(/1\.08254|1\.08554|Short observation/);
    choose('geometry');
    expect(container.textContent).toContain('Geometry exception');
    expect(container.textContent).toContain('Conditional stopUnavailable');
    choose('both');
    expect(container.textContent).toContain('Exit order ambiguous');
    expect(container.textContent).toContain('Owner comparison blocked');
    click('Signal examples');
    expect(container.querySelectorAll('button[data-signal-id]')).toHaveLength(2);
    expect(container.querySelector('select')).toBeNull();
    expect(connect).not.toHaveBeenCalled();
    expect(timer).not.toHaveBeenCalled();
  });
});
