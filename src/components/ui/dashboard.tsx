import React, { type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/utils';
import { SurfaceCard, StatusBadge } from './base';

export function StatCard({
  title,
  value,
  icon: Icon,
}: {
  title: string;
  value: string;
  icon: React.ElementType;
}) {
  return (
    <div className="dashboard-metric">
      <dt className="dashboard-metric-label flex min-h-8 items-center justify-between gap-2 text-sm font-semibold">
        {title}
        <span className="dashboard-metric-icon grid size-8 shrink-0 place-items-center rounded-lg">
          <Icon size={16} aria-hidden="true" />
        </span>
      </dt>
      <dd className="dashboard-metric-value tabular-nums">{value}</dd>
    </div>
  );
}

export function ChartCard({
  title,
  icon: Icon,
  action,
  children,
  className,
}: {
  title: ReactNode;
  icon?: React.ElementType;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <SurfaceCard className={className} padding="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          {Icon && <Icon size={18} className="text-primary" />}
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </SurfaceCard>
  );
}

export function TimelineLog({
  logs,
  formatTime,
  emptyText = '暂无操作记录',
  className,
}: {
  logs?: Array<{ id?: number; action: string; detail?: string; createdAt: string }>;
  formatTime?: (value: string) => string;
  emptyText?: ReactNode;
  className?: string;
}) {
  const getVariant = (action = '') => {
    if (action.includes('删除')) return 'danger';
    if (action.includes('添加') || action.includes('新增')) return 'success';
    if (action.includes('更新') || action.includes('更改')) return 'primary';
    return 'muted';
  };

  if (!logs || logs.length === 0) {
    return (
      <div
        className={cn(
          'dashboard-muted flex min-h-24 items-center justify-center gap-2 text-center text-sm',
          className,
        )}
      >
        <Clock size={18} aria-hidden="true" />
        <p>{emptyText}</p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-0', className)}>
      {logs.map((log, index) => (
        <div key={log.id || index} className="flex gap-3">
          <div className="flex flex-col items-center pt-2">
            <span
              className={cn(
                'size-2.5 rounded-full',
                getVariant(log.action) === 'success'
                  ? 'bg-success'
                  : getVariant(log.action) === 'danger'
                    ? 'bg-danger'
                    : 'bg-primary',
              )}
            />
            {index < logs.length - 1 && (
              <span className="mt-2 h-full min-h-11 w-px bg-gray-200 dark:bg-gray-700" />
            )}
          </div>
          <div className="min-w-0 flex-1 pb-4">
            <div className="flex items-start justify-between gap-3">
              <StatusBadge variant={getVariant(log.action)}>{log.action}</StatusBadge>
              <span className="dashboard-muted shrink-0 text-[0.8125rem] tabular-nums">
                {formatTime ? formatTime(log.createdAt) : log.createdAt}
              </span>
            </div>
            <p className="dashboard-muted mt-2 line-clamp-2 text-sm leading-6">
              {log.detail || '无详细信息'}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
