import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import 'react-quill-new/dist/quill.snow.css';
import { X } from 'lucide-react';
import { renderRichMathHtml } from '../lib/renderRichMath';

interface RichTextDisplayProps {
  html: string;
  className?: string;
}

export const RichTextDisplay: React.FC<RichTextDisplayProps> = React.memo(({ html, className = '' }) => {
  const [expandedImage, setExpandedImage] = useState<string | null>(null);

  // Sanitize untrusted HTML BEFORE KaTeX renders MathML/SVG so KaTeX output remains intact
  const renderedHtml = useMemo(() => {
    const clean = DOMPurify.sanitize(html || '', {
      ADD_ATTR: ['data-value', 'target', 'rel', 'class'],
    });
    return renderRichMathHtml(clean);
  }, [html]);

  const handleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName.toLowerCase() === 'img') {
      e.stopPropagation();
      e.preventDefault();
      const src = (target as HTMLImageElement).src;
      if (src) setExpandedImage(src);
    }
  };

  return (
    <>
      <div
        className={`ql-editor rich-text-display ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
        style={{ padding: 0, minHeight: 'auto' }}
        onClick={handleClick}
      />

      {expandedImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setExpandedImage(null);
            }}
          >
            <button
              type="button"
              aria-label="Close image"
              className="fixed top-4 right-4 z-[10000] text-white hover:text-zinc-200 p-2.5 bg-black/70 hover:bg-black/90 rounded-full border border-white/20 shadow-lg cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setExpandedImage(null);
              }}
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={expandedImage}
              alt="Expanded view"
              className="max-w-full max-h-[85vh] object-contain bg-white rounded-xl shadow-2xl p-2"
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body
        )}
    </>
  );
});
