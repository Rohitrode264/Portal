import type { ReactNode } from 'react';

type BadgeVariant = 'default' | 'blue' | 'green' | 'red' | 'amber' | 'purple' | 'indigo' | 'teal';
type BadgeSize = 'sm' | 'md';

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  size?: BadgeSize;
  dot?: boolean;
  className?: string;
}

const variantStyles: Record<BadgeVariant, string> = {
  default: 'bg-surface-container text-on-surface-variant',
  blue:    'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200',
  green:   'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  red:     'bg-error-container text-on-error-container',
  amber:   'bg-warning-container text-on-warning-container',
  purple:  'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-200',
  indigo:  'bg-primary-container text-on-primary-container',
  teal:    'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-200',
};

const dotColors: Record<BadgeVariant, string> = {
  default: 'bg-on-surface-variant/60',
  blue:    'bg-blue-500 dark:bg-blue-300',
  green:   'bg-emerald-500 dark:bg-emerald-300',
  red:     'bg-error',
  amber:   'bg-warning',
  purple:  'bg-purple-500 dark:bg-purple-300',
  indigo:  'bg-primary',
  teal:    'bg-teal-500 dark:bg-teal-300',
};

const sizeStyles: Record<BadgeSize, string> = {
  sm: 'px-2.5 py-0.5 text-[11px] gap-1.5',
  md: 'px-3 py-1 text-xs gap-1.5',
};

export function Badge({
  children,
  variant = 'default',
  size = 'sm',
  dot = false,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center font-semibold rounded-full whitespace-nowrap',
        variantStyles[variant],
        sizeStyles[size],
        className,
      ].join(' ')}
    >
      {dot && (
        <span
          className={[
            'shrink-0 rounded-full',
            size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2',
            dotColors[variant],
          ].join(' ')}
        />
      )}
      {children}
    </span>
  );
}
