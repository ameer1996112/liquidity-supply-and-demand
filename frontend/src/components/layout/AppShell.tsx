'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { MobileNav } from './MobileNav';
import { CommandPalette } from './CommandPalette';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import { AICopilot } from '@/components/copilot/AICopilot';
import { LiveMarketPanel } from '@/components/market/LiveMarketPanel';
import { useSidebar } from '@/providers/SidebarProvider';
import { useShellActions } from '@/providers/ShellActionsProvider';
import { cn } from '@/lib/utils';
import { ShellFrame, CONTENT_MAX_W } from './ShellFrame';
import { useConnectionHealth } from '@/hooks/useConnectionHealth';
import { WifiOff } from 'lucide-react';

/** Routes that bypass the shell and render fullscreen (no sidebar/topbar). */
const FULLSCREEN_ROUTES = ['/terminal'] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isCollapsed } = useSidebar();
  const pathname = usePathname();
  const { status } = useConnectionHealth();
  const isOffline = status === 'offline';
  const {
    copilotOpen,
    marketOpen,
    closeCopilot,
    toggleCopilot,
    toggleMarket,
    closeMarket,
  } = useShellActions();

  // ⌘/ to toggle AI Copilot — keyboard shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        toggleCopilot();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggleCopilot]);

  if (FULLSCREEN_ROUTES.some((r) => pathname.startsWith(r))) {
    return <>{children}</>;
  }

  return (
    <>
      <CommandPalette />
      <KeyboardShortcutsModal />
      <AICopilot open={copilotOpen} onClose={closeCopilot} />
      <LiveMarketPanel open={marketOpen} onClose={closeMarket} />
      <ShellFrame
        sidebar={<Sidebar />}
        mobileNav={<MobileNav />}
        header={<TopBar />}
        isCollapsed={isCollapsed}
        contentKey={pathname}
        banner={isOffline && (
          <div className='border-b border-[var(--to-border)] bg-[var(--to-surface)] px-3 py-1.5 text-[11px] text-[var(--to-text-secondary)]'>
            <div
              className={cn(
                'mx-auto flex w-full items-center justify-between gap-2',
                CONTENT_MAX_W
              )}
            >
              <div className='flex items-center gap-2'>
                <WifiOff className='h-3 w-3 text-[var(--to-short)]' />
                <span className='font-semibold'>
                  Offline / API unreachable
                </span>
                <span className='hidden text-[10px] text-[var(--to-text-dim)] sm:inline'>
                  Using last known data. Automatic retries will continue in
                  the background.
                </span>
              </div>
              <span
                className='hidden font-mono text-[10px] tabular-nums text-[var(--to-text-dim)] sm:inline'
                suppressHydrationWarning
              >
                {new Date().toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                })}
              </span>
            </div>
          </div>
        )}
      >
        {children}
      </ShellFrame>
    </>
  );
}
