import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className = '' }: EmptyStateProps) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center text-center',
        'py-14 px-6 bg-surface-container-lowest border border-outline-variant rounded-3xl',
        className,
      ].join(' ')}
    >
      <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center mb-3.5 text-on-surface-variant/65">
        {icon}
      </div>
      <p className="text-[15px] font-bold text-on-surface">{title}</p>
      {description && (
        <p className="text-xs sm:text-[13px] text-on-surface-variant mt-1.5 max-w-sm leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
