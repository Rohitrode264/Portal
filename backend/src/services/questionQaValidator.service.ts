import katex from 'katex';
import {
  BankQuestionQaStatus,
  IQaIssue,
  QaIssueSeverity,
} from '../models/BankQuestion.model';

export interface QuestionLike {
  _id?: any;
  questionNumber?: number;
  chapter?: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation?: string;
  hasDiagram?: boolean;
  diagramUrl?: string;
  answerSource?: string;
  aiSuggestedOptionIndex?: number | null;
}

export interface QuestionAuditResult {
  qaStatus: BankQuestionQaStatus;
  qaScore: number;
  qaIssues: IQaIssue[];
}

export interface AutoSanitizeResult {
  questionText: string;
  options: string[];
  explanation: string;
  autoFixed: boolean;
  fixesApplied: string[];
}

const MATH_SEGMENT_REGEX = /(\$\$[\s\S]+?\$\$|\$[^\$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g;

const BARE_LATEX_MACRO_REGEX =
  /\\(?:frac|dfrac|tfrac|vec|hat|bar|sqrt|alpha|beta|gamma|delta|theta|phi|psi|omega|pi|sigma|lambda|mu|nu|rho|tau|epsilon|Delta|Omega|Sigma|Theta|Phi|Psi|Lambda|times|cdot|div|pm|mp|circ|rightarrow|leftarrow|leftrightarrow|rightleftharpoons|Rightarrow|leq|geq|neq|approx|equiv|propto|infty|partial|nabla|sum|prod|int|oint|sin|cos|tan|cot|sec|csc|log|ln|lim|mathrm|mathbf|text|ce|left|right)\b/;

const DIAGRAM_PHRASE_REGEX =
  /\b(shown in (?:the )?(?:fig(?:ure)?|diagram|graph|circuit|chart|table|image|sketch)|given (?:fig(?:ure)?|diagram|graph|circuit|curve|plot)|adjacent (?:fig(?:ure)?|diagram)|below (?:fig(?:ure)?|diagram|graph|circuit|table)|above (?:fig(?:ure)?|diagram|graph|circuit|table)|refer(?:ring)? to (?:the )?(?:fig(?:ure)?|diagram))\b/i;

const EXPLANATION_ANSWER_REGEX =
  /(?:correct\s+(?:answer|option)|(?:hence|therefore|thus)[,\s]+(?:the\s+)?(?:answer|option)|final\s+answer|ans(?:\.|wer)?)\s*(?:is|:|=|-)*\s*\(?([A-Da-d])\)?(?![a-z])/gi;

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Checks whether a string has unbalanced unescaped `$` or `\( \)` / `\[ \]` delimiters.
 */
export function hasUnbalancedMathDelimiters(text: string): boolean {
  if (!text) return false;

  let singleDollarCount = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && (i === 0 || text[i - 1] !== '\\')) {
      if (text[i + 1] === '$') {
        // Count display $$ separately by pairing them; step past pair
        let closeIdx = -1;
        for (let j = i + 2; j < text.length - 1; j++) {
          if (text[j] === '$' && text[j + 1] === '$' && text[j - 1] !== '\\') {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx === -1) return true;
        i = closeIdx + 1;
      } else {
        singleDollarCount++;
      }
    }
  }
  if (singleDollarCount % 2 !== 0) return true;

  // Check \( ... \) and \[ ... \] balance
  const openParen = (text.match(/\\\(/g) || []).length;
  const closeParen = (text.match(/\\\)/g) || []).length;
  if (openParen !== closeParen) return true;

  const openBracket = (text.match(/\\\[/g) || []).length;
  const closeBracket = (text.match(/\\\]/g) || []).length;
  if (openBracket !== closeBracket) return true;

  return false;
}

/**
 * Extracts all delimited math expressions and validates them through KaTeX's parser.
 */
export function findKatexParseErrors(text: string): string[] {
  if (!text) return [];
  const errors: string[] = [];
  const matches = text.match(MATH_SEGMENT_REGEX) || [];

  for (const match of matches) {
    let displayMode = false;
    let formula = '';
    if (match.startsWith('$$')) {
      displayMode = true;
      formula = match.slice(2, -2);
    } else if (match.startsWith('$')) {
      formula = match.slice(1, -1);
    } else if (match.startsWith('\\[')) {
      displayMode = true;
      formula = match.slice(2, -2);
    } else if (match.startsWith('\\(')) {
      formula = match.slice(2, -2);
    }

    const trimmed = formula.trim();
    if (!trimmed) {
      errors.push('Empty math expression $$ or $$.');
      continue;
    }

    try {
      katex.renderToString(trimmed, {
        displayMode,
        throwOnError: true,
        strict: 'ignore',
      });
    } catch (err: any) {
      errors.push(`KaTeX error in "${match.slice(0, 50)}": ${err?.message || 'Parse failure'}`);
    }
  }

  return errors;
}

/**
 * Checks if LaTeX commands or brace superscripts/subscripts appear outside math delimiters.
 */
export function hasRawLatexOutsideMath(text: string): boolean {
  if (!text) return false;
  const outside = text.replace(MATH_SEGMENT_REGEX, ' ');
  if (BARE_LATEX_MACRO_REGEX.test(outside)) return true;
  if (/[A-Za-z0-9\)\]]\s*[\^_]\{[^}]+\}/.test(outside)) return true;
  return false;
}

/**
 * Detects garbled PDF font glyphs (Private Use Area), replacement chars, control bytes, or literal HTML entities.
 */
export function findSymbolCorruption(text: string): string | null {
  if (!text) return null;
  if (/\uFFFD/.test(text)) {
    return 'Contains Unicode replacement character () from corrupted PDF encoding.';
  }
  if (/[\uE000-\uF8FF]/.test(text)) {
    return 'Contains Private-Use-Area PDF font glyph artifact (Symbol/Wingdings encoding).';
  }
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text)) {
    return 'Contains invalid control characters.';
  }
  const withoutExtractedTables = text.replace(
    /<div class="merit-table-wrap"[^>]*>[\s\S]*?<\/table><\/div>/gi,
    ' '
  );
  if (/&(?:nbsp|lt|gt|amp|times|divide|plusmn|deg|theta|alpha|beta|rarr);/i.test(withoutExtractedTables)) {
    return 'Contains unescaped HTML entities (e.g. &nbsp;, &times;) in question text.';
  }
  return null;
}

/**
 * Normalizes a string by collapsing whitespace and lowercasing for duplicate checks.
 */
function normalizeComparableText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a formatting-invariant semantic key for comparing stems, options, and answers.
 * Strips math delimiters, spacing macros, and simple font/text wrappers while preserving
 * all mathematical digits, signs, operators, ratios, powers, and subscripts.
 */
export function normalizeSemanticText(s: string): string {
  return (s || '')
    .replace(/\u2212|\u2013|\u2014/g, '-')
    .replace(/\u00D7/g, '\\times')
    .replace(/\u00B0/g, '^\\circ')
    .replace(/\u00C5|\u212B/g, '\\aa')
    .replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, '')
    .replace(/\\\$/g, 'USD_LITERAL')
    .replace(/\$/g, '')
    .replace(/USD_LITERAL/g, '$')
    .replace(/\\(?:left|right|displaystyle|textstyle)\b/g, '')
    .replace(/\\(?:quad|qquad|,|;|!|:|\s)/g, '')
    .replace(/\\(?:dfrac|tfrac)\b/g, '\\frac')
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\text\s*([a-zA-Z]+)/g, '$1')
    .replace(/\^\s*\{\s*([^{}\s]+)\s*\}/g, '^$1')
    .replace(/_\s*\{\s*([^{}\s]+)\s*\}/g, '_$1')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[.,;:]+$/g, '');
}

/**
 * Builds an option-order-invariant, diagram-aware duplicate key for a question.
 * Returns null if the question is too short, lacks 4 valid options, or requires a diagram
 * whose image URL is missing (preventing false-positive merges of distinct figure questions).
 */
export function buildQuestionDuplicateKey(q: QuestionLike): string | null {
  const normStem = normalizeSemanticText(q.questionText).replace(/[?]+$/g, '');
  if (normStem.length < 15) return null;

  const opts = Array.isArray(q.options) ? q.options : [];
  if (opts.length !== 4 || opts.some((o) => !o || !o.trim())) return null;

  const trimmedUrl = (q.diagramUrl || '').trim();
  if (q.hasDiagram && !trimmedUrl) {
    // Two unlinked diagram questions sharing a generic stem (e.g. IUPAC name) are NOT duplicates.
    return null;
  }

  const diagramKey = trimmedUrl ? `IMG:${trimmedUrl}` : 'NO_DIAGRAM';
  const sortedNormOpts = opts.map((o) => normalizeSemanticText(o)).sort();
  return `${diagramKey}::${normStem}::${sortedNormOpts.join('||')}`;
}

export interface BankDuplicateContext {
  duplicateQuestionNumbers: Set<number>;
  duplicateKeys: Set<string>;
  duplicateConflictKeys: Set<string>;
  duplicateTexts: Set<string>;
}

/**
 * Parses an explicit final answer option letter from an explanation if clearly stated.
 */
export function extractExplicitOptionFromExplanation(explanation: string): number | null {
  if (!explanation) return null;
  EXPLANATION_ANSWER_REGEX.lastIndex = 0;
  let lastMatch: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = EXPLANATION_ANSWER_REGEX.exec(explanation)) !== null) {
    lastMatch = m[1].toUpperCase();
  }
  if (!lastMatch) return null;
  const idx = OPTION_LETTERS.indexOf(lastMatch);
  return idx >= 0 ? idx : null;
}

/**
 * Safely auto-fixes deterministic formatting defects without altering mathematical meaning:
 * - Decodes leaked HTML entities into proper LaTeX / Unicode
 * - Replaces common PDF PUA Symbol glyphs (\uF0AE arrow, \uF0B0 degree, \uF0B1 plus-minus)
 * - Strips leftover (A)/(B)/1. prefixes from options
 */
export function sanitizeDeterministicFormatting(q: QuestionLike): AutoSanitizeResult {
  const fixesApplied: string[] = [];

  const cleanTextField = (input: string, fieldLabel: string): string => {
    let s = input || '';
    const before = s;

    // Preserve structured extracted HTML tables verbatim so escaped math entities remain XSS-safe
    const savedTables: string[] = [];
    s = s.replace(
      /<div class="merit-table-wrap"[^>]*>[\s\S]*?<\/table><\/div>/gi,
      (block) => {
        const idx = savedTables.push(block) - 1;
        return `__MERIT_TABLE_${idx}__`;
      }
    );

    // Normalize common PDF Symbol-font PUA artifacts safely
    s = s
      .replace(/\uF0AE/g, ' $\\rightarrow$ ')
      .replace(/\uF0AC/g, ' $\\leftarrow$ ')
      .replace(/\uF0AB/g, ' $\\leftrightarrow$ ')
      .replace(/\uF0B0/g, '^\\circ')
      .replace(/\uF0B1/g, ' $\\pm$ ')
      .replace(/\uF0B4/g, ' $\\times$ ')
      .replace(/\uF0B8/g, ' $\\div$ ')
      .replace(/\uF0D6/g, ' $\\sqrt{}$ ')
      .replace(/\uF0A3/g, ' $\\leq$ ')
      .replace(/\uF0B3/g, ' $\\geq$ ')
      .replace(/\uF0B9/g, ' $\\neq$ ')
      .replace(/\uF0BB/g, ' $\\approx$ ');

    // Decode common HTML entities cleanly
    s = s
      .replace(/&nbsp;/gi, ' ')
      .replace(/&times;/gi, ' $\\times$ ')
      .replace(/&divide;/gi, ' $\\div$ ')
      .replace(/&plusmn;/gi, ' $\\pm$ ')
      .replace(/&deg;/gi, '^{\\circ}')
      .replace(/&rarr;/gi, ' $\\rightarrow$ ')
      .replace(/&alpha;/gi, '$\\alpha$')
      .replace(/&beta;/gi, '$\\beta$')
      .replace(/&gamma;/gi, '$\\gamma$')
      .replace(/&theta;/gi, '$\\theta$')
      .replace(/&pi;/gi, '$\\pi$')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');

    // Wrap standalone isolated braced LaTeX commands outside $...$ (when balanced)
    if (!hasUnbalancedMathDelimiters(s)) {
      const parts = s.split(MATH_SEGMENT_REGEX);
      s = parts
        .map((part, idx) => {
          // Odd indices are existing math segments
          if (idx % 2 === 1) return part;
          // Wrap simple bare LaTeX expressions like \vec{P}, \hat{i}, \frac{a}{b}, \sqrt{2}, 10^{-3}
          let fixed = part.replace(
            /(^|[\s(,=])((?:\\(?:vec|hat|bar|sqrt)\{[^{}]+\}|\\frac\{[^{}]+\}\{[^{}]+\}|\\(?:alpha|beta|gamma|delta|theta|phi|psi|omega|pi|sigma|lambda|mu|times|cdot|circ|rightarrow|rightleftharpoons|leq|geq|neq|approx|infty)\b))/g,
            '$1$$$2$$'
          );
          // Wrap chemical/math caret/subscript with braces like H_{2}SO_{4}, 10^{-5}
          fixed = fixed.replace(
            /(^|[\s(,=])([A-Za-z0-9]+(?:\^\{[^{}]+\}|_\{[^{}]+\})+(?:[A-Za-z0-9]*(?:\^\{[^{}]+\}|_\{[^{}]+\}))*)/g,
            '$1$$$2$$'
          );
          return fixed;
        })
        .join('');
    }

    s = s.replace(/\$\$\s*\$\$/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();

    if (savedTables.length > 0) {
      s = s.replace(/__MERIT_TABLE_(\d+)__/g, (_m, idx) => savedTables[Number(idx)] ?? '');
    }

    if (s !== before) {
      fixesApplied.push(`Sanitized symbol/LaTeX formatting in ${fieldLabel}`);
    }
    return s;
  };

  const questionText = cleanTextField(q.questionText || '', 'questionText');
  const explanation = cleanTextField(q.explanation || '', 'explanation');
  const options = (q.options || []).map((opt, idx) => {
    let cleaned = opt || '';
    const stripped = cleaned.replace(/^\s*(?:\([A-Da-d1-4]\)|[A-Da-d1-4][\.\)]\s+)\s*/, '').trim();
    if (stripped !== cleaned) {
      fixesApplied.push(`Stripped option prefix from option ${OPTION_LETTERS[idx] || idx + 1}`);
      cleaned = stripped;
    }
    return cleanTextField(cleaned, `option ${OPTION_LETTERS[idx] || idx + 1}`);
  });

  return {
    questionText,
    options,
    explanation,
    autoFixed: fixesApplied.length > 0,
    fixesApplied,
  };
}

/**
 * Evaluates a single extracted question against all deterministic QA criteria.
 */
export function auditSingleQuestion(
  q: QuestionLike,
  bankContext?: {
    duplicateQuestionNumbers?: Set<number>;
    duplicateKeys?: Set<string>;
    duplicateConflictKeys?: Set<string>;
    duplicateTexts?: Set<string>;
  }
): QuestionAuditResult {
  const issues: IQaIssue[] = [];

  const addIssue = (
    code: string,
    severity: QaIssueSeverity,
    field: IQaIssue['field'],
    message: string
  ) => {
    issues.push({ code, severity, field, message });
  };

  // 1. Answer Key Presence
  if (
    typeof q.correctOptionIndex !== 'number' ||
    !Number.isInteger(q.correctOptionIndex) ||
    q.correctOptionIndex < 0 ||
    q.correctOptionIndex > 3
  ) {
    addIssue(
      'MISSING_ANSWER',
      'CRITICAL',
      'correctOptionIndex',
      'No correct answer key is marked for this question (requires answer key or AI verification).'
    );
  }

  // 2. Question Stem Completeness
  const trimmedStem = (q.questionText || '').trim();
  if (!trimmedStem || trimmedStem.length < 10) {
    addIssue(
      'INCOMPLETE_STEM',
      'CRITICAL',
      'questionText',
      'Question text is empty or unexpectedly short (< 10 characters).'
    );
  } else if (/\.\.\.$/.test(trimmedStem) || /=$/.test(trimmedStem)) {
    addIssue(
      'INCOMPLETE_STEM',
      'HIGH',
      'questionText',
      'Question stem appears truncated (ends with "..." or trailing "=").'
    );
  }

  // 3. Field-level Math, Symbol, KaTeX & Corruption checks
  const fieldsToInspect: Array<{ name: IQaIssue['field']; label: string; value: string }> = [
    { name: 'questionText', label: 'Question stem', value: q.questionText || '' },
    { name: 'explanation', label: 'Explanation', value: q.explanation || '' },
  ];
  (q.options || []).forEach((opt, i) => {
    fieldsToInspect.push({
      name: 'options',
      label: `Option ${OPTION_LETTERS[i] || i + 1}`,
      value: opt || '',
    });
  });

  for (const f of fieldsToInspect) {
    if (!f.value) continue;

    if (hasUnbalancedMathDelimiters(f.value)) {
      addIssue(
        'UNBALANCED_MATH_DELIMITERS',
        'CRITICAL',
        f.name,
        `${f.label} has unclosed or unbalanced LaTeX math delimiters ($...$, $$...$$, or \\(...\\)).`
      );
    } else {
      const katexErrors = findKatexParseErrors(f.value);
      if (katexErrors.length > 0) {
        addIssue(
          'LATEX_SYNTAX_ERROR',
          'CRITICAL',
          f.name,
          `${f.label} failed KaTeX syntax rendering: ${katexErrors[0]}`
        );
      }
    }

    if (hasRawLatexOutsideMath(f.value)) {
      addIssue(
        'RAW_LATEX_OUTSIDE_MATH',
        'HIGH',
        f.name,
        `${f.label} contains raw LaTeX commands or braced sub/superscripts outside $...$ math delimiters.`
      );
    }

    const corruption = findSymbolCorruption(f.value);
    if (corruption) {
      addIssue('SYMBOL_CORRUPTION', 'HIGH', f.name, `${f.label}: ${corruption}`);
    }
  }

  // 4. Options Completeness, Duplicates, and Prefixes
  const opts = Array.isArray(q.options) ? q.options : [];
  if (opts.length !== 4 || opts.some((o) => !o || !o.trim())) {
    addIssue(
      'INVALID_OPTIONS',
      'CRITICAL',
      'options',
      'All 4 non-empty options (A, B, C, D) are required.'
    );
  } else {
    const normalizedOpts = opts.map(normalizeComparableText);
    if (new Set(normalizedOpts).size < 4) {
      addIssue(
        'DUPLICATE_OPTIONS',
        'HIGH',
        'options',
        'Two or more answer options are identical; check for OCR/extraction duplication.'
      );
    }
    if (opts.some((o) => /^\s*(?:\([A-Da-d1-4]\)|[A-Da-d1-4][\.\)]\s+)/.test(o))) {
      addIssue(
        'OPTION_PREFIX_LEFTOVER',
        'MEDIUM',
        'options',
        'One or more options still contain unstripped label prefixes like (A) or 1.'
      );
    }
  }

  // 5. Explanation vs Marked Answer Key Cross-Check
  if (q.correctOptionIndex >= 0 && q.correctOptionIndex <= 3 && q.explanation) {
    const expOption = extractExplicitOptionFromExplanation(q.explanation);
    if (expOption !== null && expOption !== q.correctOptionIndex) {
      addIssue(
        'ANSWER_EXPLANATION_CONFLICT',
        'CRITICAL',
        'correctOptionIndex',
        `Marked answer is Option ${OPTION_LETTERS[q.correctOptionIndex]}, but explanation states Option ${OPTION_LETTERS[expOption]}.`
      );
    }
  }

  // 6. Chapter Metadata Check
  const ch = (q.chapter || '').trim();
  if (!ch || ch.toLowerCase() === 'general' || ch.toLowerCase() === 'unknown') {
    addIssue(
      'MISSING_CHAPTER',
      'MEDIUM',
      'chapter',
      'Chapter name is missing or generic ("General"); assign an MHT-CET chapter.'
    );
  }

  // 7. Diagram Reference Consistency
  if (!q.hasDiagram && DIAGRAM_PHRASE_REGEX.test(trimmedStem)) {
    addIssue(
      'MISSING_DIAGRAM_FLAG',
      'MEDIUM',
      'diagram',
      'Question text refers to a figure/graph/circuit, but hasDiagram is false.'
    );
  } else if (q.hasDiagram && !q.diagramUrl) {
    addIssue(
      'DIAGRAM_IMAGE_MISSING',
      'LOW',
      'diagram',
      'Question requires a diagram image upload from the source PDF.'
    );
  }

  // 8. Bank-level Duplicates
  if (
    bankContext?.duplicateQuestionNumbers &&
    q.questionNumber !== undefined &&
    bankContext.duplicateQuestionNumbers.has(q.questionNumber)
  ) {
    addIssue(
      'DUPLICATE_QUESTION_NUMBER',
      'MEDIUM',
      'general',
      `Question number Q${q.questionNumber} appears more than once in this Question Bank.`
    );
  }
  const dupKey = buildQuestionDuplicateKey(q);
  const normStem = normalizeComparableText(trimmedStem);
  if (bankContext?.duplicateConflictKeys && dupKey && bankContext.duplicateConflictKeys.has(dupKey)) {
    addIssue(
      'DUPLICATE_ANSWER_CONFLICT',
      'HIGH',
      'correctOptionIndex',
      'Duplicate question exists in this Question Bank with a conflicting answer key. Kept for manual review.'
    );
  } else if (bankContext?.duplicateKeys) {
    if (dupKey && bankContext.duplicateKeys.has(dupKey)) {
      addIssue(
        'DUPLICATE_QUESTION_TEXT',
        'MEDIUM',
        'questionText',
        'Exact duplicate question (same stem, options, and diagram state) detected within the same Question Bank.'
      );
    }
  } else if (bankContext?.duplicateTexts && normStem && bankContext.duplicateTexts.has(normStem)) {
    addIssue(
      'DUPLICATE_QUESTION_TEXT',
      'MEDIUM',
      'questionText',
      'Duplicate or near-identical question stem detected within the same Question Bank.'
    );
  }

  // Compute QA Score & Status
  const penalties: Record<QaIssueSeverity, number> = {
    CRITICAL: 35,
    HIGH: 20,
    MEDIUM: 10,
    LOW: 3,
  };
  let score = 100;
  for (const iss of issues) {
    score -= penalties[iss.severity];
  }
  score = Math.max(0, Math.min(100, score));

  const criticalCount = issues.filter((i) => i.severity === 'CRITICAL').length;
  const highCount = issues.filter((i) => i.severity === 'HIGH').length;
  const mediumCount = issues.filter((i) => i.severity === 'MEDIUM').length;

  let qaStatus: BankQuestionQaStatus = 'PASSED';
  if (criticalCount > 0 || highCount >= 2) {
    qaStatus = 'FAILED';
  } else if (highCount >= 1 || mediumCount >= 1) {
    qaStatus = 'NEEDS_REVIEW';
  } else if (
    q.aiSuggestedOptionIndex !== undefined &&
    q.aiSuggestedOptionIndex !== null &&
    q.aiSuggestedOptionIndex >= 0 &&
    q.aiSuggestedOptionIndex !== q.correctOptionIndex
  ) {
    qaStatus = 'NEEDS_REVIEW';
  }

  return {
    qaStatus,
    qaScore: score,
    qaIssues: issues,
  };
}

/**
 * Finds duplicate question numbers and true option-order-invariant, diagram-aware duplicates
 * across a bank's questions, separating conflicting-answer groups for manual review.
 */
export function buildBankDuplicateContext(questions: QuestionLike[]): BankDuplicateContext {
  const numCounts = new Map<number, number>();
  const keyGroups = new Map<string, QuestionLike[]>();

  for (const q of questions) {
    if (q.questionNumber !== undefined) {
      numCounts.set(q.questionNumber, (numCounts.get(q.questionNumber) || 0) + 1);
    }
    const key = buildQuestionDuplicateKey(q);
    if (key) {
      const list = keyGroups.get(key) || [];
      list.push(q);
      keyGroups.set(key, list);
    }
  }

  const duplicateQuestionNumbers = new Set<number>();
  for (const [k, v] of numCounts.entries()) {
    if (v > 1) duplicateQuestionNumbers.add(k);
  }

  const duplicateKeys = new Set<string>();
  const duplicateConflictKeys = new Set<string>();
  const duplicateTexts = new Set<string>();

  for (const [key, group] of keyGroups.entries()) {
    if (group.length < 2) continue;
    duplicateKeys.add(key);

    const uniqueAnswers = new Set<string>();
    for (const item of group) {
      if (
        typeof item.correctOptionIndex === 'number' &&
        item.correctOptionIndex >= 0 &&
        item.correctOptionIndex <= 3
      ) {
        const normAns = normalizeSemanticText(item.options[item.correctOptionIndex] || '');
        if (normAns) uniqueAnswers.add(normAns);
      }
      const normStem = normalizeComparableText(item.questionText);
      if (normStem) duplicateTexts.add(normStem);
    }

    if (uniqueAnswers.size > 1) {
      duplicateConflictKeys.add(key);
    }
  }

  return {
    duplicateQuestionNumbers,
    duplicateKeys,
    duplicateConflictKeys,
    duplicateTexts,
  };
}
