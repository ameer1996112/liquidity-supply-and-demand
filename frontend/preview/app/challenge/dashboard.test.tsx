import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from '../dashboard';

describe('Challenge replay view', () => {
  let view: HTMLDivElement;
  let root: Root;
  const connect = vi.fn(() => { throw new Error('Unexpected connection'); });

  const choose = (value: string) => act(() => {
    const select = view.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const rows = () => Array.from(view.querySelectorAll('[aria-label="Challenge days"] tbody tr'),
    row => Array.from(row.children, cell => cell.textContent));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    for (const key of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource']) vi.stubGlobal(key, connect);
    view = document.createElement('div');
    document.body.append(view);
    root = createRoot(view);
    act(() => root.render(<SyntheticDashboard />));
    const tab = [...view.querySelectorAll('button')].find(item => item.textContent === 'Challenge replay');
    if (!tab) throw new Error('Missing Challenge replay');
    act(() => tab.click());
  });

  afterEach(() => {
    act(() => root.unmount());
    view.remove();
    vi.unstubAllGlobals();
  });

  it('shows each UTC day of the selected run', () => {
    expect(view.querySelector('header')?.textContent).toContain('$50,000.00');
    expect(Array.from(view.querySelectorAll('thead th'), cell => cell.textContent))
      .toEqual(['UTC day', 'Start equity', 'End equity', 'Daily room', 'Overall room', 'State']);
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toEqual(['15 Jan 2025', '$50,000.00', '$50,293.00', '+$1,293.00', '+$2,293.00', 'Within limits']);
    choose('overall');
    expect(rows()).toHaveLength(4);
    expect(rows()[2]).toEqual([
      '17 Jan 2025', '$48,386.00', '$47,929.00', '+$543.00', '−$71.00',
      'Overall breach recordedFirst overall breach 17 Jan 12:00 UTC',
    ]);
    expect(connect).not.toHaveBeenCalled();
  });

  it('shows Unavailable for refused evidence, never a number', () => {
    choose('refused');
    expect(rows()[2].slice(1, 5)).toEqual(['Unavailable', 'Unavailable', 'Unavailable', 'Unavailable']);
    expect(rows()[2][5]).toBe('Insufficient evidenceRefused exit price at 16 Jan 12:00 UTC');
  });
});
