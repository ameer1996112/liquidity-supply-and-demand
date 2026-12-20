import type { LifecycleEvent } from './replay';

// Authored evidence, independent of the other preview examples.
const at = (hour: number, minute = 0, second = 0) => Date.UTC(2025, 0, 15, hour, minute, second);

const open = { kind: 'opening', id: 'synthetic-lifecycle-opening', at: at(0), balance: 5_000_000, reset: true } as const;
const rejected = {
  kind: 'decision', id: 'synthetic-lifecycle-rejected', at: at(8, 55), side: 'sell', outcome: 'rejected',
  reason: 'Quote evidence was unavailable at the decision time.',
} as const;
const accepted = {
  kind: 'decision', id: 'synthetic-lifecycle-accepted', at: at(9), side: 'buy', outcome: 'accepted',
  reason: 'Accepted by the fixture. No strategy or guard was evaluated.',
  plan: { entry: 108_520, stop: 108_270, units: 10_000 },
} as const;
const entry = {
  kind: 'entry', id: 'synthetic-lifecycle-entry', at: at(9, 0, 1), signalId: accepted.id,
  price: 108_520, units: 10_000, commission: 200,
} as const;
const mark = { kind: 'mark', id: 'synthetic-lifecycle-mark', at: at(9, 30), bid: 108_410, exitCost: 200 } as const;
const exit = {
  kind: 'exit', id: 'synthetic-lifecycle-exit', at: at(10, 15), entryId: entry.id,
  price: 108_260, units: 10_000, commission: 200,
} as const;

const trade = [open, rejected, accepted, entry, mark, exit] as const;

export const lifecycles = {
  complete: { name: 'Stopped beyond plan', events: trade },
  rejected: {
    name: 'Fill for rejected signal',
    events: [open, rejected, { ...entry, signalId: rejected.id }],
  },
  quote: { name: 'Missing quote', events: [open, rejected, accepted, entry, { ...mark, bid: null }, exit] },
  cost: { name: 'Missing exit cost', events: [open, rejected, accepted, entry, mark, { ...exit, commission: null }] },
} satisfies Record<string, { name: string; events: readonly LifecycleEvent[] }>;

export type LifecycleCase = keyof typeof lifecycles;
