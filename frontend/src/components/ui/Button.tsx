import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success' | 'blue';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:brightness-110 border border-transparent shadow-xs',
  secondary: 'bg-secondary-container text-on-secondary-container hover:brightness-95 border border-transparent',
  outline: 'bg-surface-container-lowest text-on-surface border border-outline-variant hover:bg-surface-container hover:border-outline/60',
  ghost: 'bg-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface border border-transparent',
  danger: 'bg-error text-on-error hover:brightness-110 border border-transparent shadow-xs',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 border border-transparent shadow-xs',
  blue: 'bg-primary text-on-primary hover:brightness-110 border border-transparent shadow-xs',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-4 text-xs gap-1.5 rounded-full',
  md: 'min-h-[42px] px-5 text-[13.5px] gap-2 rounded-full',
  lg: 'min-h-[48px] px-6 text-sm gap-2 rounded-full',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  isLoading,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || isLoading;

  return (
    <button
      disabled={isDisabled}
      className={[
        'relative inline-flex items-center justify-center font-semibold',
        'transition-all duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.97]',
        'select-none whitespace-nowrap shrink-0',
        variantStyles[variant],
        sizeStyles[size],
        isDisabled ? 'opacity-50 cursor-not-allowed pointer-events-none' : 'cursor-pointer',
        className,
      ].join(' ')}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="animate-spin shrink-0" size={15} />
      ) : leftIcon ? (
        <span className="shrink-0 flex items-center">{leftIcon}</span>
      ) : null}
      {children}
      {!isLoading && rightIcon && (
        <span className="shrink-0 flex items-center">{rightIcon}</span>
      )}
    </button>
  );
}
