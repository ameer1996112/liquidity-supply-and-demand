// Turns authored trades into six-hour account marks. Limits, UTC resets and
// breach history come from the evaluation ledger. Missing evidence stays null.
// A stated value that cannot be one is refused, and nothing from that slot on is
// valued because the account can no longer be reconciled.
import { cents, evaluate, firstSlot, interval, opening, type Frame, type Mark } from '../evaluation/account';
import { stamp } from '../evaluation/format';
import { price, size } from '../lifecycle/replay';
import type { ChallengeRun, Trade } from './cases';

const slotsPerDay = 4;

export type Day = Readonly<{
  at: number;
  start: number | null;
  end: number | null;
  dailyFloor: number | null;
  overallFloor: number | null;
  dailyRoom: number | null;
  overallRoom: number | null;
  state: string;
  status: Frame['status'];
  notes: readonly string[];
}>;

const add = (a: number | null, b: number | null) => a === null || b === null ? null : a + b;

/** Signed cents from the entry price to `to`. */
function gain(trade: Trade, to: number | null) {
  const from = price(trade.entry.price);
  const exit = price(to);
  const units = size(trade.units);
  if (from === null || exit === null || units === null) return null;
  return (trade.side === 'short' ? from - exit : exit - from) * units / 1000;
}

/** The first stated value at this slot that cannot be used, if any. */
function refused(trades: readonly Trade[], slot: number): string | null {
  const invalid = (value: number | null | undefined, check: (value: number) => number | null) =>
    value !== null && value !== undefined && check(value) === null;
  for (const { units, commission, entry, exit, quotes } of trades) {
    if (slot === entry.slot) {
      if (invalid(units, size)) return 'size';
      if (invalid(commission, value => cents(value, true))) return 'commission';
      if (invalid(entry.price, price)) return 'entry price';
    }
    if (slot === exit.slot && invalid(exit.price, price)) return 'exit price';
    if (slot >= entry.slot && slot < exit.slot && invalid(quotes[slot], price)) return 'quote';
  }
  return null;
}

function valuation(trades: readonly Trade[], slot: number) {
  let balance: number | null = opening;
  let floating: number | null = 0;
  let booked: number | null = 0;
  let unbooked: number | null = 0;
  for (const trade of trades) {
    if (slot < trade.entry.slot) continue;
    const commission = cents(trade.commission, true);
    const cost = commission === null ? null : -commission;
    balance = add(balance, cost);
    booked = add(booked, commission);
    if (slot < trade.exit.slot) {
      floating = add(floating, gain(trade, trade.quotes[slot] ?? null));
      unbooked = add(unbooked, commission);
    } else {
      balance = add(add(balance, cost), gain(trade, trade.exit.price));
      booked = add(booked, commission);
    }
  }
  return { balance, floating, booked, unbooked };
}

function dayState({ daily, overall, status }: Frame) {
  if (daily.firstBreach && overall.firstBreach) return 'Daily and overall breaches recorded';
  if (daily.firstBreach) return 'Daily breach recorded';
  if (overall.firstBreach) return 'Overall breach recorded';
  if (status === 'incomplete') return 'Insufficient evidence';
  return status === 'at-limit' ? 'At limit' : 'Within limits';
}

export function challenge({ days, trades }: ChallengeRun): Day[] {
  let refusal: { at: number; reason: string } | null = null;
  const marks = Array.from({ length: days * slotsPerDay }, (_, slot): Mark => {
    const at = firstSlot + interval * slot;
    const reason = refused(trades, slot);
    if (reason && !refusal) refusal = { at, reason: `Refused ${reason}` };
    const value = refusal
      ? { balance: null, floating: null, booked: null, unbooked: null }
      : valuation(trades, slot);
    return { at, reset: slot % slotsPerDay === 0, ...value };
  });
  const frames = evaluate(marks);
  // Assigned inside the callback above, which TypeScript cannot follow.
  const rejected = refusal as { at: number; reason: string } | null;

  return Array.from({ length: days }, (_, index): Day => {
    const start = frames[index * slotsPerDay];
    const end = frames[(index + 1) * slotsPerDay - 1];
    const { daily, overall, firstGap } = end;
    const note = (label: string, at: number) => `${label} at ${stamp(at)} UTC`;
    const notes: string[] = [];
    if (daily.firstBreach) notes.push(`First daily breach ${stamp(daily.firstBreach.at)} UTC`);
    if (overall.firstBreach) notes.push(`First overall breach ${stamp(overall.firstBreach.at)} UTC`);
    const refusedByNow = rejected && rejected.at <= end.at ? rejected : null;
    // The ledger sees a refusal as missing values, so report the refusal itself.
    if (firstGap && (!refusedByNow || firstGap.at < refusedByNow.at)) notes.push(note(firstGap.reason, firstGap.at));
    if (refusedByNow) notes.push(note(refusedByNow.reason, refusedByNow.at));
    return {
      at: start.at, start: start.equity, end: end.equity,
      dailyFloor: daily.floor, overallFloor: overall.floor,
      dailyRoom: daily.headroom, overallRoom: overall.headroom,
      state: dayState(end), status: end.status, notes,
    };
  });
}
