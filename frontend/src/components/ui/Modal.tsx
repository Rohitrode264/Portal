import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  hideCloseButton?: boolean;
}

const sizeMap = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' };

export function Modal({
  isOpen, onClose, title, description, children, size = 'md', hideCloseButton = false,
}: ModalProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="relative z-[100]">
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <div className="fixed inset-0 z-[100] overflow-y-auto pointer-events-none">
            <div className="flex min-h-full items-end sm:items-center justify-center p-0 sm:p-6">
              <motion.div
                key="panel"
                initial={{ opacity: 0, scale: 0.97, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 16 }}
                transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="modal-title"
                className={[
                  'w-full pointer-events-auto my-auto relative max-h-[92dvh]',
                  'rounded-t-[28px] sm:rounded-[28px] bg-surface-container-lowest border border-outline-variant shadow-2xl',
                  'flex flex-col overflow-hidden',
                  sizeMap[size],
                ].join(' ')}
              >
                {/* Mobile sheet drag pill indicator */}
                <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
                  <div className="w-10 h-1 rounded-full bg-outline-variant" />
                </div>

                {/* Header */}
                <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 border-b border-outline-variant shrink-0">
                  <div className="min-w-0">
                    <h2 id="modal-title" className="text-base sm:text-[17px] font-bold text-on-surface tracking-tight">
                      {title}
                    </h2>
                    {description && (
                      <p className="text-xs sm:text-[13px] text-on-surface-variant mt-1 leading-relaxed">{description}</p>
                    )}
                  </div>
                  {!hideCloseButton && (
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close modal"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors shrink-0 cursor-pointer"
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>

                {/* Scrollable Body */}
                <div className="overflow-y-auto overscroll-contain px-5 sm:px-6 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                  {children}
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
