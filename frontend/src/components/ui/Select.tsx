import { forwardRef } from 'react';
import type { SelectHTMLAttributes } from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, className = '', id, children, ...props }, ref) => {
    const selectId = id || label?.toLowerCase().replace(/\s+/g, '-');

    return (
      <div className="w-full flex flex-col gap-1.5">
        {label && (
          <label htmlFor={selectId} className="text-[13px] font-medium text-on-surface-variant px-0.5 select-none">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={[
            'form-select',
            error ? 'error' : '',
            className,
          ].join(' ')}
          {...props}
        >
          {children}
        </select>
        {error && <p className="text-xs text-error font-medium px-0.5">{error}</p>}
        {!error && hint && <p className="text-xs text-on-surface-variant/80 px-0.5">{hint}</p>}
      </div>
    );
  }
);
Select.displayName = 'Select';
