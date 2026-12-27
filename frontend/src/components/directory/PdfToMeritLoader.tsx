import React from 'react';
import { FileText } from 'lucide-react';

interface PdfToMeritLoaderProps {
  progress?: string;
  onCancel?: () => void;
  cancelling?: boolean;
}

export const PdfToMeritLoader: React.FC<PdfToMeritLoaderProps> = ({
  progress,
  onCancel,
  cancelling = false,
}) => {
  return (
    <div onClick={(e) => e.stopPropagation()} className="mt-2 select-none space-y-2">
      <style>{`
        @keyframes meritFlow {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(300%); }
        }
      `}</style>

      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-rose-500 shrink-0" />

        <div className="relative flex-1 h-[1.5px] rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden">
          <div
            className="w-1/3 h-full rounded-full bg-indigo-500"
            style={{ animation: 'meritFlow 1.2s ease-in-out infinite' }}
          />
        </div>

        <img
          src="/images/merit_logo.png"
          alt="Merit"
          className="w-5 h-5 object-contain shrink-0"
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span
          style={{ color: 'var(--text-muted)' }}
          className="font-medium truncate"
          title={progress || 'Extracting...'}
        >
          {progress || 'Extracting...'}
        </span>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelling}
            className="font-semibold text-rose-500 hover:text-rose-600 shrink-0 cursor-pointer disabled:opacity-50"
          >
            {cancelling ? '...' : 'Cancel'}
          </button>
        )}
      </div>
    </div>
  );
};
