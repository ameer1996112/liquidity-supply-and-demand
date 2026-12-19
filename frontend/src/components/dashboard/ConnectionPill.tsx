import { cn } from '@/lib/utils';
import type { TradingMode } from '@/types/trading';

interface ConnectionPillProps {
  mode: TradingMode;
  source: 'Supabase' | 'Demo';
  className?: string;
}

/** Signal source and query mode. API health is shown separately in the aggregate bar. */
export function ConnectionPill({ source, mode, className }: ConnectionPillProps) {
  return (
    <span className={cn(
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5',
      source === 'Supabase' && mode === 'LIVE'
        ? 'border-[var(--to-long)]/25 bg-[var(--to-long)]/10 text-[var(--to-long)]'
        : 'border-[var(--to-warning)]/25 bg-[var(--to-warning)]/10 text-[var(--to-warning)]',
      'text-[10px] font-bold uppercase tracking-[0.1em]',
      className
    )}>
      {source} · {mode === 'DRY_RUN' ? 'Dry run' : mode} signals
    </span>
  );
}
