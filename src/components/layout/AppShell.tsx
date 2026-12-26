import React, { useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  CalendarRange,
  ClipboardList,
  Compass,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  ReceiptText,
  Settings,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import type { NavSection, Shop, UserRole } from '../../types/domain';
import type { AuthSession } from '../../lib/auth';
import { cn } from '../../lib/utils';

interface NavGroup {
  label: string;
  items: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'capi', label: 'CAPI Procurement', icon: Compass },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'festivals', label: 'Festivals & Seasons', icon: CalendarRange },
      { id: 'markets', label: 'Local Markets', icon: MapPin },
      { id: 'forecasting', label: 'AI Forecasting', icon: TrendingUp },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'inventory', label: 'Inventory', icon: Boxes },
      { id: 'suppliers', label: 'Suppliers', icon: Truck },
      { id: 'purchases', label: 'Purchase Orders', icon: ClipboardList },
      { id: 'billing', label: 'Billing & Invoices', icon: ReceiptText },
    ],
  },
  {
    label: 'Insights & System',
    items: [
      { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'settings', label: 'Shop & Release Audit', icon: Settings },
    ],
  },
];

const SECTION_LABELS: Record<NavSection, string> = {
  overview: 'Dashboard',
  festivals: 'Festivals & Seasons',
  markets: 'Local Markets',
  capi: 'CAPI Procurement',
  forecasting: 'AI Forecasting',
  inventory: 'Inventory',
  suppliers: 'Suppliers',
  purchases: 'Purchase Orders',
  billing: 'Billing & Invoices',
  reports: 'Reports & Export',
  notifications: 'Notifications',
  settings: 'Shop & Release Audit',
};

export function AppShell({
  activeSection,
  onSelectSection,
  shops,
  activeShop,
  onSelectShop,
  activeRole,
  onSelectRole,
  unreadCount,
  currentUser,
  persistence,
  onSignOut,
  children,
}: {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  shops: Shop[];
  activeShop: Shop;
  onSelectShop: (shopId: string) => void;
  activeRole: UserRole;
  onSelectRole: (role: UserRole) => void;
  unreadCount: number;
  currentUser: AuthSession;
  persistence: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (id: NavSection) => {
    onSelectSection(id);
    setMobileMenuOpen(false);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-[248px]">
      {/* Brand mark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
        <button
          onClick={() => handleNav('overview')}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          SmartStock 2.0
        </button>
        <button
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto clean-scroll px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                const showUnread = item.id === 'notifications' && unreadCount > 0;
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => handleNav(item.id)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-2 min-h-[38px] rounded-md text-sm transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0f5c52]',
                        active
                          ? 'bg-[#eaf3f1] text-[#0f5c52] font-medium'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      )}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {showUnread && (
                        <span className="text-[11px] font-mono font-semibold text-red-700 tabular-nums shrink-0">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom signed-in user & sign out */}
      <div className="px-4 py-3.5 border-t border-slate-200 bg-slate-50/70 shrink-0 space-y-2.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {currentUser.name}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {currentUser.email} · {activeRole}
          </p>
          <p role="status" className="text-xs text-teal-800 mt-1">{persistence}</p>
        </div>
        <button
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F7F8]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen no-print">
        {SidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-900/40 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          {SidebarContent}
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar — clean single row */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                {activeShop.code}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 truncate">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Shop Isolation Switcher */}
            <label className="sr-only" htmlFor="shop-switcher">
              Active Shop
            </label>
            <select
              id="shop-switcher"
              value={activeShop.id}
              disabled={currentUser.assignedShopId !== 'all'}
              onChange={(e) => onSelectShop(e.target.value)}
              className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md px-2.5 py-1.5 min-h-[34px] focus:outline-none focus:border-[#0f5c52] cursor-pointer max-w-[175px] disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>

            {/* Role View Switcher (Owners can preview other roles) */}
            {currentUser.role === 'owner' && (
              <>
                <label className="sr-only" htmlFor="role-switcher">
                  Active Role
                </label>
                <select
                  id="role-switcher"
                  value={activeRole}
                  onChange={(e) => onSelectRole(e.target.value as UserRole)}
                  className="hidden sm:block text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 min-h-[34px] focus:outline-none focus:border-[#0f5c52] cursor-pointer"
                >
                  <option value="owner">Role: Owner</option>
                  <option value="manager">Role: Manager</option>
                  <option value="cashier">Role: Cashier</option>
                </select>
              </>
            )}

            <button
              onClick={() => onSelectSection('billing')}
              className="hidden md:inline-flex items-center px-3.5 py-1.5 min-h-[34px] text-xs font-medium text-white bg-[#0f5c52] rounded-md hover:bg-[#0b4a42] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Bill
            </button>
          </div>
        </header>

        {/* Scrollable main canvas */}
        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
