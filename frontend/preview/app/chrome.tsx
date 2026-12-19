import type { ReactNode } from 'react';
import { Activity, LayoutDashboard } from 'lucide-react';
import { ShellFrame } from '@/components/layout/ShellFrame';
import { NAV_GROUPS } from '@/components/layout/navigation';

export function PreviewChrome({ children }: { children: ReactNode }) {
  return (
    <ShellFrame
      sidebar={
        <aside className='sidebar-glass fixed inset-y-0 left-0 z-40 hidden w-56 flex-col md:flex' aria-label='TradeOps sidebar'>
          <div className='flex h-12 shrink-0 items-center gap-2 border-b border-[var(--to-border)] px-3'>
            <div className='flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--to-warning)]/25 bg-[var(--to-warning)]/12'>
              <Activity className='h-4 w-4 text-[var(--to-warning)]' aria-hidden='true' />
            </div>
            <div className='flex flex-col leading-tight'>
              <span className='text-[13px] font-bold tracking-tight text-[var(--to-text-primary)]'>TradeOps</span>
              <span className='font-mono text-[9px] uppercase tracking-[0.2em] text-[var(--to-text-dim)]'>5M · Synthetic</span>
            </div>
          </div>
          <nav aria-label='Dashboard navigation' className='flex-1 space-y-3 overflow-y-auto px-2 py-3'>
            {NAV_GROUPS.map((group) => (
              <div key={group.id} className='space-y-1.5'>
                <div className='flex items-center gap-2 px-2.5 pb-0.5 pt-1 font-mono text-[9px] uppercase tracking-[0.2em] text-[var(--to-text-dim)]'>
                  <span className='h-px flex-1 bg-[var(--to-border)]' />{group.label}
                  <span className='h-px flex-1 bg-[var(--to-border)]' />
                </div>
                {group.items.map(({ label, icon: Icon, path }) => path === '/' ? (
                  <a key={path} href='/' aria-current='page' className='flex items-center gap-2.5 rounded-lg border-l-[3px] border-[var(--to-warning)]/70 bg-[var(--to-warning)]/10 py-1.5 pl-[7px] pr-2.5 text-[12px] font-medium text-[var(--to-warning)]'>
                    <Icon className='h-4 w-4 shrink-0' aria-hidden='true' />{label}
                  </a>
                ) : (
                  <div key={path} className='flex items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 text-[12px] text-[var(--to-text-dim)]'>
                    <Icon className='h-4 w-4 shrink-0' aria-hidden='true' />{label}
                  </div>
                ))}
              </div>
            ))}
          </nav>
        </aside>
      }
      mobileNav={
        <nav aria-label='Mobile dashboard navigation' className='fixed inset-x-0 bottom-0 z-40 flex justify-center border-t border-[var(--to-border)] bg-[var(--to-surface)] py-1.5 md:hidden'>
          <a href='/' aria-current='page' className='flex flex-col items-center gap-1 text-[10px] text-[var(--to-warning)]'>
            <LayoutDashboard className='h-4 w-4' aria-hidden='true' />Dashboard
          </a>
        </nav>
      }
      header={
        <header className='topbar-glass z-50 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-white/[0.04] bg-[#09090b]/80 px-3 backdrop-blur-xl md:gap-6 md:px-6'>
          <div className='flex min-w-0 items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/5 bg-gradient-to-br from-[#6366f1]/10 to-[#a855f7]/10 shadow-[0_0_15px_rgba(99,102,241,0.15)]'>
              <Activity className='h-5 w-5 text-indigo-400' aria-hidden='true' />
            </div>
            <div className='flex flex-col justify-center'>
              <span className='font-mono text-[9px] font-bold uppercase tracking-[0.25em] text-[var(--to-text-dim)]'>Overview</span>
              <h1 className='mt-0.5 text-[15px] font-extrabold leading-tight tracking-tight text-white'>Dashboard</h1>
            </div>
          </div>
          <span className='rounded-lg border border-[var(--to-warning)]/25 bg-[var(--to-warning)]/10 px-2 py-1 font-mono text-[10px] text-[var(--to-warning)]'>Synthetic · Read-only</span>
        </header>
      }
    >
      {children}
    </ShellFrame>
  );
}
