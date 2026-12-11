import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export function JobCardSkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true" aria-label="Đang tải việc làm">
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 animate-pulse"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-5 w-3/4 bg-slate-200 rounded" />
              <div className="h-3.5 w-1/2 bg-slate-100 rounded" />
            </div>
            <div className="h-6 w-24 bg-slate-100 rounded" />
          </div>
          <div className="h-6 w-48 bg-slate-100 rounded-md" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-full bg-slate-100 rounded" />
            <div className="h-3.5 w-5/6 bg-slate-100 rounded" />
          </div>
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <div className="h-4 w-28 bg-slate-100 rounded" />
            <div className="h-8 w-24 bg-slate-200 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableRowSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }, (_, idx) => (
        <div
          key={idx}
          className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-2 flex-1">
            <div className="h-4 w-2/3 bg-slate-200 rounded" />
            <div className="h-3 w-1/2 bg-slate-100 rounded" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-7 w-24 bg-slate-100 rounded-md" />
            <div className="h-8 w-20 bg-slate-200 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailPageSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse" aria-busy="true">
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="h-7 w-3/4 bg-slate-200 rounded" />
        <div className="h-4 w-1/2 bg-slate-100 rounded" />
        <div className="space-y-2 pt-4 border-t border-slate-100">
          <div className="h-4 w-full bg-slate-100 rounded" />
          <div className="h-4 w-full bg-slate-100 rounded" />
          <div className="h-4 w-2/3 bg-slate-100 rounded" />
        </div>
      </div>
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="h-5 w-2/3 bg-slate-200 rounded" />
        <div className="h-16 w-full bg-slate-100 rounded-lg" />
        <div className="h-11 w-full bg-slate-200 rounded-lg" />
      </div>
    </div>
  );
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}: EmptyStateProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center flex flex-col items-center justify-center space-y-4">
      <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400">
        {icon ?? <Inbox className="w-6 h-6" />}
      </div>
      <div className="space-y-1.5 max-w-md">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-sm text-slate-500 leading-relaxed">{description}</p>
      </div>
      {(actionLabel || secondaryActionLabel) && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors min-h-[44px]"
            >
              {actionLabel}
            </button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[44px]"
            >
              {secondaryActionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
