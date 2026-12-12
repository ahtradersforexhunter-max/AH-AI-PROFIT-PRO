import React from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Calculator,
  CalendarClock,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Gauge,
  LayoutDashboard,
  ListTree,
  MessageSquare,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';

export type SidebarTabId =
  | 'dashboard'
  | 'marketwatch'
  | 'marketdata'
  | 'sentiment'
  | 'charts'
  | 'backtesting'
  | 'paper'
  | 'assistant'
  | 'analysis'
  | 'signals'
  | 'vip'
  | 'calculator'
  | 'calendar'
  | 'journal'
  | 'indicators'
  | 'chartsettings'
  | 'notifications'
  | 'settings'
  | 'admin';

interface SidebarItem {
  id: SidebarTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface TerminalSidebarProps {
  activeTab: SidebarTabId;
  expanded: boolean;
  mobileOpen: boolean;
  unreadNotifications: number;
  activeSignalsCount: number;
  paperPositionsCount?: number;
  isAdmin: boolean;
  onSelectTab: (tab: SidebarTabId) => void;
  onToggleExpand: () => void;
  onCloseMobile: () => void;
}

export default function TerminalSidebar({
  activeTab,
  expanded,
  mobileOpen,
  unreadNotifications,
  activeSignalsCount,
  paperPositionsCount = 0,
  isAdmin,
  onSelectTab,
  onToggleExpand,
  onCloseMobile,
}: TerminalSidebarProps) {
  const items: SidebarItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'marketwatch', label: 'Market Watch', icon: ListTree },
    { id: 'marketdata', label: 'MARKET DATA', icon: Database },
    { id: 'sentiment', label: 'SENTIMENT ANALYSIS', icon: Gauge },
    { id: 'charts', label: 'Live Charts', icon: CandlestickChart },
    { id: 'backtesting', label: 'BACKTESTING', icon: BarChart3 },
    { id: 'paper', label: 'PAPER TRADING', icon: Wallet, badge: paperPositionsCount || undefined },
    { id: 'assistant', label: 'AI Assistant', icon: Bot },
    { id: 'analysis', label: 'AI Analysis', icon: Sparkles },
    { id: 'signals', label: 'Trading Signals', icon: Activity, badge: activeSignalsCount || undefined },
    { id: 'vip', label: 'VIP Trades', icon: MessageSquare },
    { id: 'calculator', label: 'Risk Calculator', icon: Calculator },
    { id: 'calendar', label: 'Economic Calendar', icon: CalendarClock },
    { id: 'journal', label: 'Trading Journal', icon: BookOpen },
    { id: 'indicators', label: 'Indicators', icon: SlidersHorizontal },
    { id: 'chartsettings', label: 'Chart Settings', icon: Wrench },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications || undefined },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'admin', label: isAdmin ? 'Admin Console' : 'Admin Access', icon: ShieldCheck },
  ];

  const handleClick = (id: SidebarTabId) => {
    onSelectTab(id);
    onCloseMobile();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
        />
      )}

      {/* Desktop Fixed Sidebar + Mobile Slide-out Drawer */}
      <aside
        className={`fixed top-12 bottom-0 left-0 z-50 bg-[#0D0D0D] border-r border-[#302719] flex flex-col transition-all duration-200 select-none ${
          expanded ? 'w-52' : 'w-14'
        } ${mobileOpen ? 'translate-x-0 w-56' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Top brand/collapse toggle */}
        <div className="h-9 px-2.5 border-b border-[#302719] flex items-center justify-between shrink-0">
          {(expanded || mobileOpen) && (
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#A6A6A6] truncate">
              <Cpu className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span className="truncate font-semibold text-[#F5D76E]">AH TERMINAL</span>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className="hidden lg:flex w-7 h-7 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] items-center justify-center cursor-pointer mx-auto"
          >
            {expanded ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="lg:hidden w-7 h-7 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] flex items-center justify-center cursor-pointer ml-auto"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto py-1.5 px-1.5 space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showLabel = expanded || mobileOpen;
            return (
              <button
                key={item.id}
                type="button"
                title={!showLabel ? item.label : undefined}
                onClick={() => handleClick(item.id)}
                className={`group relative w-full h-8 rounded flex items-center transition-colors cursor-pointer ${
                  showLabel ? 'px-2.5 gap-2.5 justify-start' : 'justify-center px-0'
                } ${
                  isActive
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'text-[#A6A6A6] hover:bg-[#1A1710] hover:text-[#F5D76E]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {showLabel && (
                  <span className="text-[12px] font-medium truncate flex-1 text-left">
                    {item.label}
                  </span>
                )}
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`${
                      showLabel
                        ? 'px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold'
                        : 'absolute top-1 right-1 w-2 h-2 rounded-full'
                    } ${
                      isActive
                        ? 'bg-[#050505]/20 text-[#050505]'
                        : 'bg-[#D4AF37] text-[#050505]'
                    }`}
                  >
                    {showLabel ? item.badge : ''}
                  </span>
                )}

                {/* Hover Tooltip in collapsed desktop mode */}
                {!showLabel && (
                  <span className="pointer-events-none hidden lg:group-hover:block fixed left-16 z-50 px-2.5 py-1 rounded border border-[#302719] bg-[#111111] text-[11px] font-medium text-[#F5D76E] whitespace-nowrap shadow-lg">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
