import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const CONTENT_MAX_W = 'max-w-[1800px] 2xl:max-w-[2000px]';

interface ShellFrameProps {
  sidebar: ReactNode;
  mobileNav?: ReactNode;
  header: ReactNode;
  banner?: ReactNode;
  isCollapsed?: boolean;
  contentKey?: string;
  children: ReactNode;
}

export function ShellFrame({ sidebar, mobileNav, header, banner, isCollapsed, contentKey, children }: ShellFrameProps) {
  return (
    <div className='relative min-h-screen bg-background'>
      {sidebar}
      {mobileNav}
      <div className={cn(
        'relative flex h-screen flex-col transition-[margin-left] duration-200 ease-out',
        isCollapsed ? 'md:ml-14' : 'md:ml-56',
      )}>
        {header}
        {banner}
        <main className='flex-1 overflow-y-auto p-3 sm:p-4 pb-20 md:pb-3'>
          <div key={contentKey} className={cn('mx-auto min-h-full w-full animate-fade-in-up', CONTENT_MAX_W)}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
