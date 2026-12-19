'use client';

import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { SignalTable } from '@/components/dashboard/SignalTable';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import type { TradingSignal } from '@/types/trading';
import { syntheticExamples } from './fixtures';

const signals = syntheticExamples.map(({ signal }) => signal);

export function SyntheticDashboard() {
  const [selected, setSelected] = useState<TradingSignal | null>(null);
  const rowFocus = useRef<HTMLElement | null>(null);
  const evidence = syntheticExamples.find(({ signal }) => signal.id === selected?.id)?.evidence;

  return (
    <main className='mx-auto flex min-h-dvh w-full max-w-screen-2xl flex-col gap-3 p-3'>
      <header className='glow-card p-3'>
        <h1 className='st-font-display text-xl font-semibold'>TradeOps Dashboard</h1>
        <p className='mt-1 text-sm text-[var(--to-text-secondary)]'>Synthetic EUR/USD · 5-minute</p>
        <p className='text-xs text-[var(--to-text-dim)]'>Local, read-only examples · 15 January 2025 UTC</p>
      </header>

      <section className='glow-card flex min-h-[320px] min-w-0 flex-col overflow-hidden' aria-labelledby='latest-signals'>
        <div className='to-panel-header'>
          <div className='flex items-center gap-2'>
            <h2 id='latest-signals' className='panel-label'>Latest Signals</h2>
            <span className='rounded-full border border-[var(--to-border)] bg-[var(--to-surface-raised)] px-2 py-0.5 font-mono text-[9px] tabular-nums text-[var(--to-text-dim)]'>
              {signals.length}
            </span>
          </div>
          <span className='font-mono text-xs text-[var(--to-text-secondary)]'>Synthetic</span>
        </div>
        <div className='flex min-h-0 flex-1 flex-col p-1.5'>
          <SignalTable
            signals={signals}
            timeDisplay='utc'
            onSelectSignal={(signal) => {
              rowFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              setSelected(signal);
            }}
          />
        </div>
      </section>

      <Sheet open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent
          className='w-full overflow-y-auto border-border bg-background p-5 sm:max-w-xl'
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            rowFocus.current?.focus();
          }}
        >
          <div className='flex items-start justify-between gap-3'>
            <div>
              <SheetTitle>EUR/USD Signal Inspector</SheetTitle>
              <SheetDescription>Synthetic evidence · 5-minute</SheetDescription>
            </div>
            <SheetClose
              aria-label='Close signal inspector'
              className='inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground'
            >
              <X aria-hidden='true' className='h-4 w-4' />
            </SheetClose>
          </div>
          <div className='space-y-3 rounded-md border border-border bg-card p-4'>
            <p className='break-all font-mono text-xs text-muted-foreground'>{selected?.id}</p>
            <h3 className='font-semibold'>
              {evidence?.outcome === 'filled' ? 'Simulated fill' : evidence?.outcome === 'rejected' ? 'Rejected' : 'Evidence unavailable'}
            </h3>
            {evidence && <p className='text-sm text-muted-foreground'>{evidence.reason}</p>}
            <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm'>
              <dt className='text-muted-foreground'>Signal time</dt>
              <dd>{selected?.created_at}</dd>
              <dt className='text-muted-foreground'>Fill</dt>
              <dd>
                {evidence?.outcome === 'filled' ? (
                  <span className='font-mono'>
                    {evidence.fill.price.toFixed(5)} · {evidence.fill.id}<br />{evidence.fill.at}
                  </span>
                ) : evidence?.outcome === 'rejected' ? 'No simulated fill' : 'Unavailable'}
              </dd>
              <dt className='text-muted-foreground'>AI evidence</dt>
              <dd>Unavailable</dd>
            </dl>
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
}
