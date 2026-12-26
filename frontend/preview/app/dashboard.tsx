'use client';

import { useCallback, useRef, useState } from 'react';
import { CalendarDays, ChartCandlestick, ChevronDown, History, ListFilter, Route, Scale, X } from 'lucide-react';
import { SignalTable } from '@/components/dashboard/SignalTable';
import { decisionLabels, formatDecisionPrice, type SignalDecision } from '@/components/dashboard/signalDecision';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { sessionDate, syntheticExamples } from './fixtures';
import { PreviewChrome } from './chrome';
import { ZoneInspector } from './v3/inspector';
import { Evaluation } from './evaluation/dashboard';
import { TradeLifecycle } from './lifecycle/dashboard';
import { StrategyReplay } from './unified/dashboard';
import { ChallengeReplay } from './challenge/dashboard';

const dateLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(sessionDate));

const views = [
  { name: 'Signal examples', icon: ListFilter, component: SignalExamples },
  { name: 'V3 zone inspector', icon: ChartCandlestick, component: ZoneInspector },
  { name: 'Evaluation & Risk', icon: Scale, component: Evaluation },
  { name: 'Trade lifecycle', icon: Route, component: TradeLifecycle },
  { name: 'Strategy replay', icon: History, component: StrategyReplay },
  { name: 'Challenge replay', icon: CalendarDays, component: ChallengeReplay },
];

export function SyntheticDashboard() {
  const [selected, setSelected] = useState(views[0]);
  const View = selected.component;
  return (
    <PreviewChrome evaluation={View === Evaluation || View === TradeLifecycle || View === ChallengeReplay}>
      <div className='research-views' role='group' aria-label='Dashboard view'>
        {views.map(view => (
          <button type='button' key={view.name} aria-pressed={selected === view} onClick={() => setSelected(view)}>
            <view.icon aria-hidden='true' size={16} /><span>{view.name}</span>
          </button>
        ))}
      </div>
      <View />
    </PreviewChrome>
  );
}

function SignalExamples() {
  const [selected, setSelected] = useState<SignalDecision | null>(null);
  const rowFocus = useRef<HTMLButtonElement | null>(null);
  const inspect = useCallback((signal: SignalDecision, trigger: HTMLButtonElement) => {
    rowFocus.current = trigger;
    setSelected(signal);
  }, []);

  return (
    <>
      <div className='flex min-w-0 flex-col gap-3'>
        <section className='glow-card' aria-labelledby='latest-signals'>
          <div className='to-panel-header flex-wrap gap-2'>
            <div className='flex items-center gap-2'>
              <h2 id='latest-signals' className='panel-label'>Latest Signals</h2>
              <span className='rounded-full border border-[var(--to-border)] bg-[var(--to-surface-raised)] px-2 py-0.5 font-mono text-[11px] tabular-nums'>
                {syntheticExamples.length}
              </span>
            </div>
            <time dateTime={sessionDate} className='font-mono text-[11px] text-[var(--to-text-secondary)]'>{dateLabel} · UTC</time>
          </div>
          <div className='px-2 sm:px-3'>
            <SignalTable view='decisions' signals={syntheticExamples} onSelectSignal={inspect} />
          </div>
          <p className='px-3 py-3 text-xs text-[var(--to-text-secondary)]'>
            Select a signal to open the <strong className='font-medium text-[var(--to-text-primary)]'>Signal Inspector</strong>.
          </p>
        </section>
        <EvidenceLimits />
      </div>

      <Sheet open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent
          className='w-full gap-0 overflow-y-auto border-border bg-background p-0 sm:max-w-md'
          aria-modal='true'
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            rowFocus.current?.focus();
          }}
        >
          {selected && <DecisionInspector signal={selected} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function DecisionInspector({ signal }: { signal: SignalDecision }) {
  return (
    <>
      <div className='sticky top-0 z-10 flex shrink-0 items-start justify-between gap-3 bg-background p-4 sm:p-5'>
        <div>
          <SheetTitle>{signal.symbol} Signal Inspector</SheetTitle>
          <SheetDescription className='mt-1 text-xs text-[var(--to-text-secondary)]'>
            Synthetic · 5-minute · {dateLabel} UTC
          </SheetDescription>
        </div>
        <SheetClose
          aria-label='Close signal inspector'
          className='inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-card text-[var(--to-text-secondary)] hover:text-foreground'
        >
          <X aria-hidden='true' className='h-4 w-4' />
        </SheetClose>
      </div>
      <div className='glow-card mx-4 mb-4 shrink-0 space-y-3 p-4 sm:mx-5 sm:mb-5'>
        <div className='flex items-center justify-between gap-2'>
          <h3 className='font-semibold text-[var(--to-text-primary)]'>{decisionLabels[signal.outcome]}</h3>
          <span className='font-mono text-xs font-semibold uppercase text-[var(--to-text-secondary)]'>{signal.side}</span>
        </div>
        {signal.reason && <p className='text-sm leading-relaxed text-[var(--to-text-secondary)]'>{signal.reason}</p>}
        <dl className='decision-details'>
          <dt>Signal ID</dt>
          <dd>{signal.id}</dd>
          <dt>Signal time</dt>
          <dd><time dateTime={signal.created_at}>{signal.created_at.slice(11, 19)} UTC</time></dd>
          {signal.outcome === 'filled' ? (
            <>
              <dt>Fill price</dt>
              <dd>{formatDecisionPrice(signal)}</dd>
              <dt>Fill ID</dt>
              <dd>{signal.fill.id}</dd>
              <dt>Fill time</dt>
              <dd><time dateTime={signal.fill.at}>{signal.fill.at.slice(11, 19)} UTC</time></dd>
            </>
          ) : (
            <>
              <dt>Fill</dt>
              <dd>{signal.outcome === 'unavailable' ? 'Unavailable' : 'No simulated fill'}</dd>
            </>
          )}
          <dt>Position</dt>
          <dd>Unavailable</dd>
          <dt>Risk</dt>
          <dd>Unavailable</dd>
          <dt>AI evidence</dt>
          <dd>Unavailable</dd>
        </dl>
      </div>
    </>
  );
}

function EvidenceLimits() {
  return (
    <details className='glow-card group'>
      <summary className='flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 text-xs text-[var(--to-text-secondary)]'>
        <span className='flex-1'>Chart, positions and performance unavailable</span>
        <span className='font-medium text-[var(--to-text-primary)]'>Why?</span>
        <ChevronDown className='h-4 w-4 group-open:rotate-180' aria-hidden='true' />
      </summary>
      <div className='space-y-2 border-t border-[var(--to-border)] px-4 py-3 text-sm leading-relaxed text-[var(--to-text-secondary)]'>
        <p>These signals have no matching candles, strategy details, position snapshots or risk limits. The V3 zone inspector uses separate synthetic candles.</p>
        <p>Initial balance and current equity are unavailable. There are no exits, costs or equity history to establish realized or unrealized P&amp;L, maximum drawdown, completed trades, win rate or profit factor.</p>
      </div>
    </details>
  );
}
