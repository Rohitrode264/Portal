import katex from 'katex';

function decodeMathEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function renderLatexSegment(formula: string, displayMode: boolean, rawFallback: string): string {
  const cleaned = decodeMathEntities(formula).trim();
  if (!cleaned) return rawFallback;
  try {
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return rawFallback;
  }
}

function findUnescapedDelimiter(src: string, delim: string, from: number): number {
  let i = from;
  while (i <= src.length - delim.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src.startsWith(delim, i)) {
      return i;
    }
    i++;
  }
  return -1;
}

/**
 * Synchronously converts Quill `.ql-formula` spans and inline/display LaTeX
 * delimiters (`$$...$$`, `$...$`, `\[...\]`, `\(...\)`) into KaTeX HTML
 * while preserving surrounding HTML tags (e.g. `<p>`, `<img>`) and handling
 * `<` / `>` comparisons or `&nbsp;` inside math expressions safely.
 */
export function renderRichMathHtml(rawHtml: string, forceInline = false): string {
  if (!rawHtml) return '';

  let html = rawHtml;

  // 1. Convert Quill formula spans synchronously via DOMParser
  if (typeof window !== 'undefined' && html.includes('ql-formula')) {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const formulas = doc.querySelectorAll('.ql-formula');
      formulas.forEach((el) => {
        const latex = el.getAttribute('data-value');
        if (latex) {
          el.innerHTML = katex.renderToString(latex, {
            throwOnError: false,
            displayMode: false,
            strict: 'ignore',
          });
        }
      });
      html = doc.body.innerHTML;
    } catch {
      // Fall back to string scanning
    }
  }

  // 2. Scan outside HTML tags and existing `.katex` elements for math delimiters
  const out: string[] = [];
  let i = 0;

  while (i < html.length) {
    const ch = html[i];

    // Skip escaped dollar signs in prose
    if (ch === '\\' && html[i + 1] === '$') {
      out.push('$');
      i += 2;
      continue;
    }

    // Display math $$...$$
    if (ch === '$' && html[i + 1] === '$') {
      const close = findUnescapedDelimiter(html, '$$', i + 2);
      if (close !== -1) {
        const raw = html.slice(i, close + 2);
        const formula = html.slice(i + 2, close);
        out.push(renderLatexSegment(formula, !forceInline, raw));
        i = close + 2;
        continue;
      }
    }

    // Inline math $...$
    if (ch === '$') {
      const close = findUnescapedDelimiter(html, '$', i + 1);
      if (close !== -1) {
        const formula = html.slice(i + 1, close);
        // Avoid matching currency spans containing newlines/HTML paragraphs across unrelated lines unless genuine math
        if (!/<\/?(?:p|div|li|ul|ol|table|tr|td|img)\b/i.test(formula)) {
          const raw = html.slice(i, close + 1);
          out.push(renderLatexSegment(formula, false, raw));
          i = close + 1;
          continue;
        }
      }
    }

    // Display math \[...\]
    if (ch === '\\' && html[i + 1] === '[') {
      const close = html.indexOf('\\]', i + 2);
      if (close !== -1) {
        const raw = html.slice(i, close + 2);
        const formula = html.slice(i + 2, close);
        out.push(renderLatexSegment(formula, !forceInline, raw));
        i = close + 2;
        continue;
      }
    }

    // Inline math \(...\)
    if (ch === '\\' && html[i + 1] === '(') {
      const close = html.indexOf('\\)', i + 2);
      if (close !== -1) {
        const raw = html.slice(i, close + 2);
        const formula = html.slice(i + 2, close);
        out.push(renderLatexSegment(formula, false, raw));
        i = close + 2;
        continue;
      }
    }

    // Preserve real HTML tags verbatim (avoid scanning inside attributes)
    if (ch === '<') {
      const tagMatch = html.slice(i).match(/^<\/?[a-zA-Z!][^>]*>/);
      if (tagMatch) {
        out.push(tagMatch[0]);
        i += tagMatch[0].length;
        continue;
      }
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}
