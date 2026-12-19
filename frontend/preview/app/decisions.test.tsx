import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from './dashboard';

const fillId = 'synthetic-eurusd-5m-fill-001';
const rejectionId = 'synthetic-eurusd-5m-rejection-001';

describe('synthetic signal decisions', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<SyntheticDashboard />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function row(id: string) {
    const button = container.querySelector<HTMLButtonElement>(`button[data-signal-id="${id}"]`);
    if (!button) throw new Error(`Missing row ${id}`);
    return button;
  }

  function filter(label: string) {
    const button = Array.from(container.querySelectorAll('button')).find(
      (item) => item.textContent?.trim().startsWith(label),
    );
    if (!button) throw new Error(`Missing filter ${label}`);
    act(() => button.click());
    return button;
  }

  function rowIds() {
    return Array.from(container.querySelectorAll<HTMLElement>('[data-signal-id]'), (el) => el.dataset.signalId);
  }

  function inspect(id: string) {
    const button = row(id);
    button.focus();
    act(() => button.click());
    const drawer = document.querySelector('[role="dialog"]');
    if (!drawer) throw new Error('Missing inspector');
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(drawer.getAttribute('aria-labelledby') ?? '');
    expect(title?.textContent).toBe('EUR/USD Signal Inspector');
    return drawer.textContent;
  }

  function close() {
    const button = document.querySelector<HTMLButtonElement>('[aria-label="Close signal inspector"]');
    if (!button) throw new Error('Missing inspector close button');
    act(() => button.click());
  }

  it('finds the 09:05 rejection under Rejected only and clears all prior fill evidence', () => {
    expect(inspect(fillId)).toContain('synthetic-fill-001');
    close();
    expect(filter('Rejected').textContent).toMatch(/Rejected\s*1/i);
    expect(rowIds()).toEqual([rejectionId]);
    expect(row(rejectionId).textContent).toMatch(/rejected/i);
    expect(row(rejectionId).textContent).not.toMatch(/filtered/i);
    const detail = inspect(rejectionId);
    expect(detail).toContain('Rejected');
    expect(detail).toContain('Quote evidence was unavailable at the decision time.');
    expect(detail).toContain('No simulated fill');
    expect(detail).not.toMatch(/1\.08520|synthetic-fill-001|09:00:01/);
    close();
    expect(filter('Filtered').textContent).toMatch(/Filtered\s*0/i);
    expect(rowIds()).toEqual([]);
    expect(container.textContent).toMatch(/no filtered signals/i);
    expect(filter('All').textContent).toMatch(/All\s*2/i);
    expect(rowIds()).toEqual([rejectionId, fillId]);
  });

  it('never infers an open or closed position from an entry fill', () => {
    for (const label of ['Open', 'Closed']) {
      const button = filter(label);
      expect(rowIds()).toEqual([]);
      expect(button.textContent).not.toMatch(/\d/);
      expect(container.textContent).toMatch(/position data unavailable/i);
    }
    expect(filter('Filled').textContent).toMatch(/Filled\s*1/i);
    expect(rowIds()).toEqual([fillId]);
    expect(row(fillId).textContent).toMatch(/simulated fill/i);
    expect(row(fillId).textContent).not.toMatch(/open|closed/i);
    const detail = inspect(fillId);
    expect(detail).toContain('1.08520');
    expect(detail).toContain('synthetic-fill-001');
    expect(detail).toContain('09:00:01');
    expect(detail).toMatch(/position.*unavailable/i);
    expect(detail).not.toMatch(/\b(open|closed)\b/i);
  });
});
