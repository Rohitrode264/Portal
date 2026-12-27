import type { ReactNode } from 'react';

interface FormFieldProps {
  label: string;
  children: ReactNode;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
}

export function FormField({ label, children, error, hint, required, className = '' }: FormFieldProps) {
  return (
    <div className={['flex flex-col gap-1.5', className].join(' ')}>
      <label className="text-[13px] font-medium text-on-surface-variant px-0.5 select-none">
        {label}
        {required && <span className="text-error ml-0.5">*</span>}
      </label>
      {children}
      {error && (
        <p className="text-xs text-error font-medium px-0.5">{error}</p>
      )}
      {!error && hint && (
        <p className="text-xs text-on-surface-variant/80 px-0.5">{hint}</p>
      )}
    </div>
  );
}
