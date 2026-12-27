import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, action, className = '' }: PageHeaderProps) {
  return (
    <div className={['flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 sm:gap-4', className].join(' ')}>
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight leading-tight">
          {title}
        </h1>
        {description && (
          <p className="text-xs sm:text-sm text-on-surface-variant mt-1 leading-relaxed">{description}</p>
        )}
      </div>
      {action && (
        <div className="shrink-0 flex items-center gap-2 flex-wrap">
          {action}
        </div>
      )}
    </div>
  );
}
