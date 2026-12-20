import type { LifecycleEvent, Run } from './replay';

// Authored evidence, independent of the other preview examples. Names and run
// IDs stay neutral so that no label gives away a later step.
const at = (hour: number, minute = 0, second = 0) => Date.UTC(2025, 0, 15, hour, minute, second);

type Unrun<T> = T extends unknown ? Omit<T, 'runId'> : never;

const open = { kind: 'opening', id: 'synthetic-lifecycle-opening', at: at(0), balance: 5_000_000, reset: true } as const;
const rejected = {
  kind: 'decision', id: 'synthetic-lifecycle-rejected', at: at(8, 55), side: 'sell', outcome: 'rejected',
  reason: 'Quote evidence was unavailable at the decision time.',
} as const;
const accepted = {
  kind: 'decision', id: 'synthetic-lifecycle-accepted', at: at(9), side: 'buy', outcome: 'accepted',
  reason: 'Accepted by the fixture. No strategy or guard was evaluated.',
  plan: { entry: 108_520, stop: 108_320, units: 10_000, costs: 500 },
} as const;
const entry = {
  kind: 'entry', id: 'synthetic-lifecycle-entry', at: at(9, 0, 1), signalId: accepted.id,
  price: 108_520, units: 10_000, commission: 250,
} as const;
const mark = {
  kind: 'mark', id: 'synthetic-lifecycle-mark', at: at(9, 30), entryId: entry.id, bid: 108_420, exitCost: 250,
} as const;
const exit = {
  kind: 'exit', id: 'synthetic-lifecycle-exit', at: at(10, 15), entryId: entry.id,
  price: 108_270, units: 10_000, commission: 250,
} as const;

function run(name: string, id: string, events: readonly Unrun<LifecycleEvent>[]): Run & { name: string } {
  return { name, id, events: events.map(event => ({ ...event, runId: id }) as LifecycleEvent) };
}

export const lifecycles = {
  a: run('Run A', 'synthetic-eurusd-lifecycle.v2.a', [open, rejected, accepted, entry, mark, exit]),
  // Claims a fill for the rejected signal.
  b: run('Run B', 'synthetic-eurusd-lifecycle.v2.b', [open, rejected, { ...entry, signalId: rejected.id }]),
  // The mark has no quote.
  c: run('Run C', 'synthetic-eurusd-lifecycle.v2.c', [open, rejected, accepted, entry, { ...mark, bid: null }, exit]),
  // The exit has no commission.
  d: run('Run D', 'synthetic-eurusd-lifecycle.v2.d', [open, rejected, accepted, entry, mark, { ...exit, commission: null }]),
};

export type LifecycleCase = keyof typeof lifecycles;
