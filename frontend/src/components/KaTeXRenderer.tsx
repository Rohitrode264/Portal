import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface KaTeXRendererProps {
  content?: string;
  className?: string;
  inline?: boolean;
}

/**
 * Cleanly renders plain text or HTML containing LaTeX math ($...$, $$...$$, \(...\), \[...\])
 * using KaTeX.
 */
export const KaTeXRenderer: React.FC<KaTeXRendererProps> = React.memo(({
  content = '',
  className = '',
  inline = false,
}) => {
  const renderedHtml = useMemo(() => {
    if (!content) return '';

    // Sanitize source HTML before KaTeX runs (keeps MathML/SVG spans untouched while blocking XSS)
    const cleanContent = DOMPurify.sanitize(content, {
      ADD_ATTR: ['class'],
    });

    // Regex to match math delimiters: $$, $, \[, \(
    const mathRegex = /(\$\$[\s\S]+?\$\$|\$[^\$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g;

    // Replace math expressions with rendered KaTeX HTML
    const processed = cleanContent.replace(mathRegex, (match) => {
      let isDisplay = match.startsWith('$$') || match.startsWith('\\[');
      let formula = '';

      if (match.startsWith('$$')) {
        formula = match.slice(2, -2);
      } else if (match.startsWith('$')) {
        formula = match.slice(1, -1);
      } else if (match.startsWith('\\[')) {
        formula = match.slice(2, -2);
      } else if (match.startsWith('\\(')) {
        formula = match.slice(2, -2);
      }

      const decoded = formula
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'");

      try {
        return katex.renderToString(decoded.trim(), {
          displayMode: isDisplay && !inline,
          throwOnError: false,
        });
      } catch (err) {
        return match;
      }
    });

    return processed;
  }, [content, inline]);

  if (!content) return null;

  if (inline) {
    return (
      <span
        className={`katex-inline-wrapper leading-normal ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <div
      className={`katex-block-wrapper leading-relaxed ${className}`}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
});

export default KaTeXRenderer;

