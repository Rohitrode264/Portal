import type { InputHTMLAttributes } from 'react';
import { Search } from 'lucide-react';

interface SearchBarProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  containerClassName?: string;
}

export function SearchBar({ className = '', containerClassName = '', ...props }: SearchBarProps) {
  return (
    <div className={['relative flex-1 min-w-0', containerClassName].join(' ')}>
      <Search
        size={16}
        className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant/75 pointer-events-none"
      />
      <input
        type="search"
        className={[
          'w-full min-h-[44px] bg-surface-container-low border border-outline-variant rounded-full',
          'pl-11 pr-4 text-sm text-on-surface placeholder:text-on-surface-variant/60',
          'hover:border-outline/60 focus:outline-none focus:ring-2 focus:bg-surface-container-lowest',
          'focus:ring-primary/25 focus:border-primary transition-all',
          className,
        ].join(' ')}
        {...props}
      />
    </div>
  );
}
