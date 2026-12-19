import type { ComponentType } from 'react';
import { LayoutDashboard, BarChart3, BookOpen, Settings, Gauge, Users, Timer, SlidersHorizontal, Bell, Trophy, PlaySquare } from 'lucide-react';

type NavItem = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  path: string;
};

type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export const DASHBOARD_ITEM = { label: 'Dashboard', icon: LayoutDashboard, path: '/' } as const;

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [DASHBOARD_ITEM],
  },
  {
    id: 'trading',
    label: 'Trading',
    items: [
      { label: 'Accounts', icon: Users, path: '/accounts' },
      { label: 'Exec Quality', icon: Timer, path: '/execution-quality' },
    ],
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    items: [
      { label: 'Risk & Rules', icon: Gauge, path: '/risk' },
      { label: 'Alerts', icon: Bell, path: '/alerts' },
      { label: 'Prop Firm', icon: Trophy, path: '/prop-firm' },
    ],
  },
  {
    id: 'analytics',
    label: 'Analytics',
    items: [
      { label: 'Analytics', icon: BarChart3, path: '/analytics' },
    ],
  },
  {
    id: 'automation',
    label: 'Automation',
    items: [
      { label: 'Alert Setup', icon: Bell, path: '/alert-setup' },
      { label: 'Optimizer', icon: PlaySquare, path: '/optimizer' },
    ],
  },
  {
    id: 'strategy',
    label: 'Strategy',
    items: [
      { label: 'Strategies', icon: SlidersHorizontal, path: '/strategies' },
    ],
  },
  {
    id: 'ops',
    label: 'Ops',
    items: [
      { label: 'Journal', icon: BookOpen, path: '/journal' },
      { label: 'Notifications', icon: Bell, path: '/notifications' },
      { label: 'Settings', icon: Settings, path: '/settings' },
    ],
  },
] as const;
