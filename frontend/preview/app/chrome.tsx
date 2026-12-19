import type { ReactNode } from 'react';
import { Activity } from 'lucide-react';
import { ShellFrame } from '@/components/layout/ShellFrame';
import { DASHBOARD_ITEM } from '@/components/layout/navigation';
import { instrument } from './fixtures';
import { opening } from './evaluation/account';
import { money } from './evaluation/format';

const { icon: DashboardIcon, label, path } = DASHBOARD_ITEM;

function WorkspaceStatus() {
  return (
    <dl className='grid w-full grid-cols-4 gap-1 font-mono uppercase md:w-auto md:gap-3 lg:gap-6'>
      {[
        ['Connection', 'Local'],
        ['Source', 'Synthetic'],
        ['Access', 'Read-only'],
        ['Execution', 'Disabled'],
      ].map(([term, value]) => (
        <div key={term} className='space-y-0.5'>
          <dt className='text-[10px] tracking-wide text-[var(--to-text-secondary)]'>{term}</dt>
          <dd className='text-[11px] font-semibold tracking-wide text-[var(--to-warning)]'>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PreviewChrome({ children, evaluation }: { children: ReactNode; evaluation: boolean }) {
  return (
    <ShellFrame
      sidebar={
        <aside className='sidebar-glass fixed inset-y-0 left-0 z-40 hidden w-56 flex-col md:flex' aria-label='TradeOps sidebar'>
          <div className='flex h-16 shrink-0 items-center gap-2.5 border-b border-[var(--to-border)] px-4'>
            <div className='flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--to-warning)]/25 bg-[var(--to-warning)]/10'>
              <Activity className='h-4 w-4 text-[var(--to-warning)]' aria-hidden='true' />
            </div>
            <span className='text-base font-bold tracking-tight text-[var(--to-text-primary)]'>TradeOps</span>
          </div>
          <nav aria-label='Dashboard navigation' className='space-y-2 px-2 py-4'>
            <div className='flex items-center gap-2 px-2.5 font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--to-text-secondary)]'>
              <span className='h-px flex-1 bg-[var(--to-border)]' />Workspace
              <span className='h-px flex-1 bg-[var(--to-border)]' />
            </div>
            <a href={path} aria-current='page' className='flex min-h-10 items-center gap-2.5 rounded-lg border-l-[3px] border-[var(--to-warning)]/70 bg-[var(--to-warning)]/10 pl-3 text-[13px] font-medium text-[var(--to-warning)]'>
              <DashboardIcon className='h-4 w-4' aria-hidden='true' />{label}
            </a>
          </nav>
        </aside>
      }
      mobileNav={
        <nav aria-label='Mobile dashboard navigation' className='fixed inset-x-0 bottom-0 z-40 flex justify-center border-t border-[var(--to-border)] bg-[var(--to-surface)] py-1 md:hidden'>
          <a href={path} aria-current='page' className='flex min-h-11 flex-col items-center justify-center gap-1 px-4 text-[11px] text-[var(--to-warning)]'>
            <DashboardIcon className='h-4 w-4' aria-hidden='true' />{label}
          </a>
        </nav>
      }
      header={
        <header className='topbar-glass z-40 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--to-border)] px-3 py-3 sm:px-4 lg:px-6'>
          <div className='flex w-full items-center justify-between gap-3 md:w-auto'>
            <div>
              <p className='font-mono text-[10px] font-medium uppercase tracking-widest text-[var(--to-text-secondary)]'>
                <span className='md:hidden'>TradeOps · </span>Research
              </p>
              <h1 className='text-base font-bold leading-tight text-[var(--to-text-primary)]'>{label}</h1>
            </div>
            <div className='flex items-center gap-2 font-mono text-sm font-semibold md:border-l md:border-[var(--to-border)] md:pl-3'>
              {evaluation ? <><span className='text-xs text-[var(--to-text-secondary)]'>Start</span>{money(opening)}</> : instrument}
              <span className='rounded border border-[var(--to-border)] bg-[var(--to-surface-raised)] px-1.5 py-0.5 text-xs'>
                {evaluation ? 'USD' : '5M'}
              </span>
            </div>
          </div>
          <WorkspaceStatus />
        </header>
      }
    >
      {children}
    </ShellFrame>
  );
}
