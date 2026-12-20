// One hypothetical EUR/USD trade, long or short. Money is in integer USD cents,
// size in whole EUR, prices in integer 0.00001 USD per EUR. The accepted signal
// sets the direction: a long is valued and closed at the bid, a short at the
// ask, and the other side never stands in for it. Frame k depends only on
// events 0..k of one run: nothing is sorted, looked up ahead or carried into the
// past. A conflicting event leaves the ledger as confirmed and, with no way to
// reconcile it, leaves headroom and breach history unknown from then on.
import {
  cents, dailyLimit, loss, opening, overallLimit, type Breach, type Loss,
} from '../evaluation/account';

export type Plan = Readonly<{
  entry: number | null;
  stop: number | null;
  units: number | null;
  /** Expected commissions for both fills, in cents. */
  costs: number | null;
}>;

type Stamp = Readonly<{ runId: string; id: string; at: number }>;
export type Decision = Stamp & Readonly<{ kind: 'decision'; side: 'buy' | 'sell'; reason: string }> & (
  | Readonly<{ outcome: 'accepted'; plan: Plan }>
  | Readonly<{ outcome: 'rejected' }>
);
export type Direction = 'long' | 'short';
type FillEvidence = Readonly<{ price: number | null; units: number | null; commission: number | null }>;
export type Fill = Stamp & FillEvidence;

export type LifecycleEvent =
  | Decision
  | Stamp & Readonly<{ kind: 'opening'; balance: number | null; reset: boolean }>
  | Fill & Readonly<{ kind: 'entry'; signalId: string }>
  /** A long is marked at its `bid` and a short at its `ask`. */
  | Stamp & Readonly<{ kind: 'mark'; entryId: string; bid?: number | null; ask?: number | null; exitCost: number | null }>
  | Fill & Readonly<{ kind: 'exit'; entryId: string }>;

export type Run = Readonly<{ id: string; events: readonly LifecycleEvent[] }>;
/** The exit-side quote of a valuation: `bid` for a long, `ask` for a short. */
export type Quote = Readonly<{ markId: string; entryId: string; at: number; bid?: number | null; ask?: number | null }>;

type Note = Readonly<{ at: number; reason: string }>;

type State = Readonly<{
  seen: readonly string[];
  lastAt: number;
  /** Latest time on any event, refused ones included. */
  clock: number;
  opened: boolean;
  balance: number | null;
  booked: number | null;
  decisions: readonly Decision[];
  entry: (Fill & Readonly<{ signalId: string }>) | null;
  exit: Fill | null;
  day: number | null;
  dayBase: number | null;
  dayBreach: Breach | null;
  overallBreach: Breach | null;
  firstGap: Note | null;
  firstRefusal: Note | null;
}>;

export type Frame = Readonly<{
  runId: string;
  event: LifecycleEvent;
  refusal: string | null;
  issue: string | null;
  firstGap: Note | null;
  firstRefusal: Note | null;
  decisions: readonly Decision[];
  /** Set by the accepted signal behind the plan, so null until there is one. */
  direction: Direction | null;
  plan: Plan | null;
  plannedGross: number | null;
  plannedCosts: number | null;
  plannedLoss: number | null;
  quote: Quote | null;
  entry: State['entry'];
  exit: Fill | null;
  position: 'none' | 'open' | 'closed' | 'unknown';
  balance: number | null;
  equity: number | null;
  floating: number | null;
  booked: number | null;
  unbooked: number | null;
  realized: number | null;
  pricePnl: number | null;
  grossLoss: number | null;
  totalLoss: number | null;
  pastStop: number | null;
  beyondPlan: number | null;
  daily: Loss;
  overall: Loss;
}>;

const start: State = {
  seen: [], lastAt: -Infinity, clock: -Infinity, opened: false, balance: null, booked: null, decisions: [],
  entry: null, exit: null, day: null, dayBase: null, dayBreach: null, overallBreach: null,
  firstGap: null, firstRefusal: null,
};

const dayOf = (at: number) => Math.floor(at / 86_400_000);
const within = (value: number | null, max: number) =>
  value !== null && Number.isSafeInteger(value) && value > 0 && value <= max ? value : null;
export const price = (value: number | null) => within(value, 10_000_000);
// Micro lots keep every price difference × size in whole cents.
export const size = (value: number | null) => value !== null && value % 1000 === 0 ? within(value, 100_000_000) : null;

/** Signed cents for a position moving from one price to another. */
function move(from: number | null, to: number | null, units: number | null, direction: Direction) {
  if (from === null || to === null || units === null) return null;
  return (direction === 'short' ? from - to : to - from) * units / 1000;
}

const directionOf = (decision: Decision): Direction => decision.side === 'sell' ? 'short' : 'long';

/** The direction of the recorded signal that a fill or position belongs to. */
function signalled(state: State, signalId: string | undefined): Direction | null {
  const signal = state.decisions.find(decision => decision.id === signalId);
  return signal ? directionOf(signal) : null;
}

const exitSide = (mark: Extract<LifecycleEvent, { kind: 'mark' }>, direction: Direction) =>
  price((direction === 'short' ? mark.ask : mark.bid) ?? null);

function sum(...values: (number | null)[]) {
  return values.reduce<number | null>((total, value) => total === null || value === null ? null : total + value, 0);
}

function fill(event: Fill): Fill {
  return {
    runId: event.runId, id: event.id, at: event.at, price: price(event.price), units: size(event.units),
    commission: cents(event.commission, true),
  };
}

const complete = ({ price, units, commission }: Fill) => price !== null && units !== null && commission !== null;

// A stated value that cannot be one refuses the event. An absent value is
// missing evidence instead.
const invalidSize = (value: number | null) => value !== null && size(value) === null;
const invalidPrice = (value: number | null) => value !== null && price(value) === null;

/** Why an event cannot be applied to what is already known, if it cannot. */
function refuse(state: State, event: LifecycleEvent, runId: string): string | null {
  if (event.runId !== runId) return 'Event belongs to a different run';
  if (!Number.isSafeInteger(event.at) || event.at < state.lastAt) return 'Event is out of time order';
  if (state.seen.includes(event.id)) return 'Event ID was already recorded';
  if (event.kind === 'opening') {
    if (state.opened) return 'Account is already open';
    if (event.balance !== null && event.balance !== opening) return 'Opening balance conflicts with account terms';
    return null;
  }
  if (event.kind === 'decision') return null;
  if (!state.opened) return 'Account is not open';
  if (event.kind === 'entry') {
    const signal = state.decisions.find(decision => decision.id === event.signalId);
    if (!signal) return 'Fill has no earlier signal decision';
    if (signal.outcome !== 'accepted') return 'Fill claims a rejected signal';
    if (state.entry) return 'An entry fill is already recorded';
    if (invalidSize(event.units)) return 'Fill size is invalid';
    // A long buys to open, so its entry price is an ask.
    return directionOf(signal) === 'long' && invalidPrice(event.price) ? 'Ask price is invalid' : null;
  }
  if (!state.entry || state.exit) {
    return event.kind === 'mark' ? 'No open position to value' : 'No open position to close';
  }
  // A short is valued and bought back at the ask.
  const short = signalled(state, state.entry.signalId) === 'short';
  if (event.kind === 'mark') {
    if (event.entryId !== state.entry.id) return 'Mark does not match the open position';
    return short && invalidPrice(event.ask ?? null) ? 'Ask price is invalid' : null;
  }
  if (event.kind === 'exit') {
    if (event.entryId !== state.entry.id) return 'Exit fill does not match the open position';
    if (invalidSize(event.units)) return 'Fill size is invalid';
    if (short && invalidPrice(event.price)) return 'Ask price is invalid';
    const units = size(event.units);
    if (units !== null && state.entry.units !== null && units !== state.entry.units) {
      return 'Exit size does not match the open position';
    }
  }
  return null;
}

/** Ledger change for an accepted event, with any evidence it was missing. */
function apply(state: State, event: LifecycleEvent): { next: State; issue: string | null } {
  switch (event.kind) {
    case 'opening': {
      const balance = cents(event.balance);
      const reset = event.reset && event.at % 86_400_000 === 0 && balance !== null;
      return {
        next: {
          ...state, opened: true, balance, booked: 0,
          day: dayOf(event.at), dayBase: reset ? balance : null,
        },
        issue: balance === null ? 'Opening balance unavailable' : reset ? null : 'UTC reset unconfirmed',
      };
    }
    case 'decision':
      return { next: { ...state, decisions: [...state.decisions, event] }, issue: null };
    case 'entry': {
      const entry = { ...fill(event), signalId: event.signalId };
      const balance = sum(state.balance, entry.commission === null ? null : -entry.commission);
      return {
        next: { ...state, entry, balance, booked: sum(state.booked, entry.commission) },
        issue: complete(entry) ? null : 'Entry fill evidence incomplete',
      };
    }
    case 'exit': {
      const exit = fill(event);
      // A missing size on either side cannot establish what was closed.
      const units = state.entry!.units === exit.units ? exit.units : null;
      const pnl = move(state.entry!.price, exit.price, units, signalled(state, state.entry!.signalId)!);
      const balance = sum(state.balance, pnl, exit.commission === null ? null : -exit.commission);
      return {
        next: { ...state, exit, balance, booked: sum(state.booked, exit.commission) },
        issue: complete(exit) ? null : 'Exit fill evidence incomplete',
      };
    }
    case 'mark': {
      const direction = signalled(state, state.entry!.signalId)!;
      const floating = move(state.entry!.price, exitSide(event, direction), state.entry!.units, direction);
      return {
        next: state,
        issue: state.balance === null ? 'Balance unavailable'
          : floating === null ? 'Floating P&L unavailable'
          : cents(event.exitCost, true) === null ? 'Exit cost evidence incomplete' : null,
      };
    }
  }
}

/**
 * A further reason to refuse an event, from evidence the ledger cannot see.
 * `direction` is that of the recorded trade the event belongs to, if any.
 */
export type Verify = (event: LifecycleEvent, direction: Direction | null) => string | null;

function step(previous: State, event: LifecycleEvent, runId: string, verify?: Verify): { state: State; frame: Frame } {
  const signalId = event.kind === 'entry' ? event.signalId : previous.entry?.signalId;
  const refusal = refuse(previous, event, runId) ?? verify?.(event, signalled(previous, signalId)) ?? null;
  let state = previous;
  let issue: string | null = null;
  if (!refusal) {
    const applied = apply(previous, event);
    issue = applied.issue;
    state = { ...applied.next, seen: [...previous.seen, event.id], lastAt: event.at };
  }
  // Time only moves forward. Once any event is dated after the baseline's day,
  // that baseline is stale, whether or not the event could be applied.
  const clock = Number.isSafeInteger(event.at) ? Math.max(state.clock, event.at) : state.clock;
  const expired = state.dayBase !== null && dayOf(clock) !== state.day;
  const dayBase = expired ? null : state.dayBase;
  if (expired && !refusal) issue ??= 'UTC reset unconfirmed';
  state = { ...state, clock };

  const { entry, exit } = state;
  const position = !entry ? 'none' : !exit ? 'open'
    : entry.units !== null && entry.units === exit.units ? 'closed' : 'unknown';
  // A flat account has no exposure. An open one is valued only by a mark at this
  // step: the previous valuation is never carried forward.
  const flat = state.opened && (position === 'none' || position === 'closed');
  const mark = !refusal && event.kind === 'mark' ? event : null;
  const held = entry ? signalled(state, entry.signalId) : null;
  const floating = flat ? 0 : mark && entry && held ? move(entry.price, exitSide(mark, held), entry.units, held) : null;
  const unbooked = flat ? 0 : mark ? cents(mark.exitCost, true) : null;
  const equity = sum(state.balance, floating, unbooked === null ? null : -unbooked);

  // Disputed evidence cannot establish room or a new breach. Confirmed ones stay.
  const observed = refusal || state.firstRefusal ? null : equity;
  const daily = loss(dayBase, dailyLimit, observed, event.at, state.dayBreach);
  const overall = loss(opening, overallLimit, observed, event.at, state.overallBreach);
  const note = (reason: string | null) => reason ? { at: event.at, reason } : null;
  state = {
    ...state,
    dayBreach: daily.firstBreach,
    overallBreach: overall.firstBreach,
    firstGap: state.firstGap ?? note(refusal ?? issue ?? (expired ? 'UTC reset unconfirmed' : null)),
    firstRefusal: state.firstRefusal ?? note(refusal),
  };

  const accepted = state.decisions.findLast(decision => entry
    ? decision.id === entry.signalId : decision.outcome === 'accepted');
  const plan = accepted?.outcome === 'accepted' ? accepted.plan : null;
  const direction = accepted?.outcome === 'accepted' ? directionOf(accepted) : null;
  const planEntry = price(plan?.entry ?? null);
  const stop = price(plan?.stop ?? null);
  // A stop must lie on the losing side of the entry: below a long, above a short.
  const protective = direction !== null && planEntry !== null && stop !== null
    && (direction === 'short' ? stop > planEntry : stop < planEntry);
  const plannedGross = protective ? move(stop, planEntry, size(plan?.units ?? null), direction) : null;
  const plannedCosts = cents(plan?.costs ?? null, true);
  const plannedLoss = sum(plannedGross, plannedCosts);

  const realized = state.balance === null ? null : state.balance - opening;
  const closed = position === 'closed';
  const pricePnl = closed ? move(entry!.price, exit!.price, exit!.units, held!) : null;
  const slip = closed ? move(exit!.price, stop, exit!.units, held!) : null;
  const totalLoss = closed && realized !== null ? -realized : null;
  // The quote that values this step, never an earlier one.
  const quote = mark && entry && held ? {
    markId: mark.id, entryId: mark.entryId, at: mark.at,
    ...held === 'short' ? { ask: exitSide(mark, held) } : { bid: exitSide(mark, held) },
  } : null;

  return {
    state,
    frame: {
      runId, event, refusal, issue, firstGap: state.firstGap, firstRefusal: state.firstRefusal,
      decisions: state.decisions, direction, plan, plannedGross, plannedCosts, plannedLoss, quote, entry, exit, position,
      balance: state.balance, equity, floating, booked: state.booked, unbooked, realized, pricePnl,
      grossLoss: pricePnl === null ? null : -pricePnl, totalLoss,
      pastStop: slip === null ? null : Math.max(0, slip),
      beyondPlan: totalLoss === null || plannedLoss === null ? null : Math.max(0, totalLoss - plannedLoss),
      daily, overall,
    },
  };
}

export function replay({ id, events }: Run, verify?: Verify): Frame[] {
  let state = start;
  return events.map(event => {
    const result = step(state, event, id, verify);
    state = result.state;
    return result.frame;
  });
}
