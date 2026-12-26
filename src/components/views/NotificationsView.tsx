import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AppNotification, NavSection, Shop } from '../../types/domain';
import { formatDateTime } from '../../lib/utils';
import { Button, EmptyState, PageIntro, StatusText, Surface } from '../ui/Primitives';

export function NotificationsView({
  shop,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onRefreshScan,
  onNavigate,
}: {
  shop: Shop;
  notifications: AppNotification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRefreshScan: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const shopNotifs = useMemo(
    () =>
      notifications
        .filter((n) => n.shopId === shop.id)
        .filter((n) => filter === 'all' || !n.read)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [notifications, shop.id, filter]
  );

  const unreadCount = notifications.filter((n) => n.shopId === shop.id && !n.read).length;

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`${shop.name} · ${unreadCount} unread alert(s)`}
        title="Notifications Center"
        subtitle="Persistent shop-isolated alerts for low stock, festival prep windows, open partial deliveries, and stale market observations."
        actions={
          <>
            <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
              <button
                onClick={() => setFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  filter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setFilter('unread')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  filter === 'unread' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Unread
              </button>
            </div>
            <Button variant="secondary" size="sm" onClick={onRefreshScan}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Alerts
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={unreadCount === 0}
              onClick={onMarkAllRead}
            >
              Mark All Read
            </Button>
          </>
        }
      />

      <Surface className="overflow-hidden">
        {shopNotifs.length === 0 ? (
          <EmptyState
            title={filter === 'unread' ? 'All caught up' : 'No notifications'}
            description="Click Refresh Alerts to re-scan current stock levels, festival deadlines, and open POs."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {shopNotifs.map((n) => (
              <div
                key={n.id}
                className={`px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                  n.read ? 'bg-white' : 'bg-[#eaf3f1]/45'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <StatusText
                      tone={
                        n.severity === 'critical'
                          ? 'danger'
                          : n.severity === 'warning'
                            ? 'warning'
                            : 'brand'
                      }
                    >
                      {n.severity === 'critical'
                        ? 'Action needed'
                        : n.severity === 'warning'
                          ? 'Warning'
                          : 'Info'}
                    </StatusText>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">
                      {n.category.replace('_', ' ')}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-400 font-mono">
                      {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  <p
                    className={`text-sm mt-1 ${
                      n.read ? 'font-medium text-slate-800' : 'font-semibold text-slate-900'
                    }`}
                  >
                    {n.title}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {n.message}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {n.targetSection && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onMarkRead(n.id);
                        onNavigate(n.targetSection!);
                      }}
                    >
                      Open
                    </Button>
                  )}
                  {!n.read && (
                    <button
                      onClick={() => onMarkRead(n.id)}
                      className="text-xs font-medium text-[#0f5c52] hover:underline px-2 py-1 cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Surface>
    </div>
  );
}
