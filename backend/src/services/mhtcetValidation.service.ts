export interface ScoreDistributionCsvRow {
  exam_year: number;
  exam_group: 'PCM' | 'PCB';
  attempt: number;
  session_id: string;
  subject: 'TOTAL' | 'PHYSICS' | 'CHEMISTRY' | 'MATHS' | 'BIOLOGY';
  raw_score: number;
  candidate_count: number;
  total_appeared: number;
  source_url: string;
}

export interface EstimateIntervalInput {
  rawScoreMin: number;
  rawScoreMax: number;
  percentileMin: number;
  percentileMax: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates raw CSV rows for Mode A (session-level score-frequency distributions).
 * Enforces score ranges, non-negative counts, consistent total_appeared per (session_id, subject),
 * sum(candidate_count) === total_appeared, and subject/group compatibility.
 */
export function validateScoreDistributionRows(rows: ScoreDistributionCsvRow[]): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rows || rows.length === 0) {
    return { valid: false, errors: ['Dataset contains zero rows.'], warnings };
  }

  const seenKeys = new Set<string>();
  const sessionSubjectGroups = new Map<string, ScoreDistributionCsvRow[]>();

  rows.forEach((row, idx) => {
    const line = idx + 1;
    if (!Number.isInteger(row.exam_year) || row.exam_year < 2018 || row.exam_year > 2050) {
      errors.push(`Row ${line}: Invalid exam_year (${row.exam_year}).`);
    }
    if (!['PCM', 'PCB'].includes(row.exam_group)) {
      errors.push(`Row ${line}: exam_group must be PCM or PCB.`);
    }
    if (!Number.isInteger(row.attempt) || row.attempt < 1 || row.attempt > 5) {
      errors.push(`Row ${line}: Invalid attempt (${row.attempt}).`);
    }
    if (!row.session_id || !row.session_id.trim()) {
      errors.push(`Row ${line}: session_id is required.`);
    }
    const validSubjects =
      row.exam_group === 'PCM'
        ? ['TOTAL', 'PHYSICS', 'CHEMISTRY', 'MATHS']
        : ['TOTAL', 'PHYSICS', 'CHEMISTRY', 'BIOLOGY'];

    if (!validSubjects.includes(row.subject)) {
      errors.push(`Row ${line}: Subject "${row.subject}" is invalid for ${row.exam_group}.`);
    }

    const maxAllowedScore =
      row.subject === 'TOTAL'
        ? 200
        : row.subject === 'MATHS' || row.subject === 'BIOLOGY'
        ? 100
        : 50;

    if (!Number.isFinite(row.raw_score) || row.raw_score < 0 || row.raw_score > maxAllowedScore) {
      errors.push(
        `Row ${line}: raw_score ${row.raw_score} out of valid range [0, ${maxAllowedScore}] for ${row.subject}.`
      );
    }

    if (!Number.isInteger(row.candidate_count) || row.candidate_count < 0) {
      errors.push(`Row ${line}: candidate_count (${row.candidate_count}) must be a non-negative integer.`);
    }

    if (!Number.isInteger(row.total_appeared) || row.total_appeared <= 0) {
      errors.push(`Row ${line}: total_appeared (${row.total_appeared}) must be a positive integer.`);
    }

    if (row.candidate_count > row.total_appeared) {
      errors.push(
        `Row ${line}: candidate_count (${row.candidate_count}) exceeds total_appeared (${row.total_appeared}).`
      );
    }

    if (!row.source_url || !row.source_url.trim()) {
      errors.push(`Row ${line}: source_url is required for provenance.`);
    }

    const dupKey = `${row.exam_year}|${row.exam_group}|${row.attempt}|${row.session_id}|${row.subject}|${row.raw_score}`;
    if (seenKeys.has(dupKey)) {
      errors.push(`Row ${line}: Duplicate score entry for ${dupKey}.`);
    }
    seenKeys.add(dupKey);

    const groupKey = `${row.exam_year}|${row.exam_group}|${row.attempt}|${row.session_id}|${row.subject}`;
    if (!sessionSubjectGroups.has(groupKey)) sessionSubjectGroups.set(groupKey, []);
    sessionSubjectGroups.get(groupKey)!.push(row);
  });

  // Session-level total appeared and completeness validation
  for (const [groupKey, groupRows] of sessionSubjectGroups.entries()) {
    const appearedSet = new Set(groupRows.map((r) => r.total_appeared));
    if (appearedSet.size > 1) {
      errors.push(
        `Group ${groupKey}: Inconsistent total_appeared values (${Array.from(appearedSet).join(', ')}).`
      );
    }
    const totalAppeared = groupRows[0].total_appeared;
    const sumCounts = groupRows.reduce((acc, r) => acc + r.candidate_count, 0);
    if (sumCounts !== totalAppeared) {
      errors.push(
        `Group ${groupKey}: Sum of candidate_count (${sumCounts}) does not match total_appeared (${totalAppeared}). Exact session percentile requires complete frequency counts.`
      );
    }
  }

  // Ensure each session that has subjects also has TOTAL
  const sessions = new Map<string, Set<string>>();
  for (const row of rows) {
    const sk = `${row.exam_year}|${row.exam_group}|${row.attempt}|${row.session_id}`;
    if (!sessions.has(sk)) sessions.set(sk, new Set());
    sessions.get(sk)!.add(row.subject);
  }
  for (const [sk, subjSet] of sessions.entries()) {
    if (!subjSet.has('TOTAL')) {
      warnings.push(`Session ${sk}: Missing TOTAL score distribution; only subject percentiles can be computed.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates Mode B historical marks-vs-percentile intervals for score bounds,
 * percentile bounds, non-overlapping ordering, and monotonicity.
 */
export function validateEstimateIntervals(
  intervals: EstimateIntervalInput[],
  totalMarks = 200
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!intervals || intervals.length === 0) {
    return { valid: false, errors: ['At least one score-to-percentile interval is required.'], warnings };
  }

  const sorted = [...intervals].sort((a, b) => a.rawScoreMin - b.rawScoreMin);

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.rawScoreMin < 0 || cur.rawScoreMax > totalMarks || cur.rawScoreMin > cur.rawScoreMax) {
      errors.push(
        `Interval [${cur.rawScoreMin}, ${cur.rawScoreMax}]: Invalid raw score bounds for totalMarks=${totalMarks}.`
      );
    }
    if (
      cur.percentileMin < 0 ||
      cur.percentileMax > 100 ||
      cur.percentileMin > cur.percentileMax
    ) {
      errors.push(
        `Interval [${cur.rawScoreMin}, ${cur.rawScoreMax}]: Invalid percentile range [${cur.percentileMin}, ${cur.percentileMax}].`
      );
    }

    if (i > 0) {
      const prev = sorted[i - 1];
      if (cur.rawScoreMin <= prev.rawScoreMax) {
        errors.push(
          `Intervals [${prev.rawScoreMin}, ${prev.rawScoreMax}] and [${cur.rawScoreMin}, ${cur.rawScoreMax}] overlap.`
        );
      }
      if (cur.percentileMax < prev.percentileMin) {
        errors.push(
          `Monotonicity violation: percentileMax (${cur.percentileMax}) at score ${cur.rawScoreMin} is lower than previous percentileMin (${prev.percentileMin}).`
        );
      } else if (cur.percentileMin < prev.percentileMin || cur.percentileMax < prev.percentileMax) {
        warnings.push(
          `Non-strict monotonicity warning between [${prev.rawScoreMin}-${prev.rawScoreMax}] (${prev.percentileMin}-${prev.percentileMax}) and [${cur.rawScoreMin}-${cur.rawScoreMax}] (${cur.percentileMin}-${cur.percentileMax}).`
        );
      }
    }
  }

  if (sorted[0].rawScoreMin > 0) {
    warnings.push(`Coverage gap at low scores: starts at ${sorted[0].rawScoreMin} instead of 0.`);
  }
  if (sorted[sorted.length - 1].rawScoreMax < totalMarks) {
    warnings.push(
      `Coverage gap at high scores: ends at ${sorted[sorted.length - 1].rawScoreMax} instead of ${totalMarks}.`
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Validates raw score inputs against exam configuration.
 */
export function validateSubjectAndTotalScores(
  totalScore: number,
  maxMarks: number,
  subjectScores: Record<string, { score: number; maxMarks: number }>
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(maxMarks) || maxMarks <= 0) {
    errors.push('Exam maxMarks must be greater than 0.');
  }
  if (!Number.isFinite(totalScore)) {
    errors.push('totalScore must be a finite number.');
  }
  if (totalScore > maxMarks) {
    errors.push(`totalScore (${totalScore}) exceeds maxMarks (${maxMarks}).`);
  }
  if (totalScore < 0) {
    warnings.push(
      `Negative totalScore (${totalScore}) detected due to mock negative marking; state percentile scaling will clamp to 0 because official MHT-CET has no negative marking.`
    );
  }

  const subjectSum = Object.values(subjectScores).reduce((s, v) => s + (v.score || 0), 0);
  if (Object.keys(subjectScores).length > 0 && Math.abs(subjectSum - totalScore) > 0.01) {
    warnings.push(
      `Sum of subject scores (${subjectSum}) differs slightly from totalScore (${totalScore}).`
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Parses a CSV string into ScoreDistributionCsvRow[].
 * Expected header columns:
 * exam_year, exam_group, attempt, session_id, subject, raw_score, candidate_count, total_appeared, source_url
 */
export function parseScoreDistributionCsv(csvText: string): {
  rows: ScoreDistributionCsvRow[];
  parseErrors: string[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { rows: [], parseErrors: ['CSV must include a header row and at least one data row.'] };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const requiredCols = [
    'exam_year',
    'exam_group',
    'attempt',
    'session_id',
    'subject',
    'raw_score',
    'candidate_count',
    'total_appeared',
    'source_url',
  ];

  const missingCols = requiredCols.filter((c) => !headers.includes(c));
  if (missingCols.length > 0) {
    return { rows: [], parseErrors: [`Missing required CSV columns: ${missingCols.join(', ')}`] };
  }

  const idxOf = (col: string) => headers.indexOf(col);
  const rows: ScoreDistributionCsvRow[] = [];
  const parseErrors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',').map((p) => p.trim());
    if (parts.length < requiredCols.length) {
      parseErrors.push(`Line ${i + 1}: Expected at least ${requiredCols.length} columns.`);
      continue;
    }

    rows.push({
      exam_year: Number(parts[idxOf('exam_year')]),
      exam_group: parts[idxOf('exam_group')].toUpperCase() as 'PCM' | 'PCB',
      attempt: Number(parts[idxOf('attempt')]),
      session_id: parts[idxOf('session_id')],
      subject: parts[idxOf('subject')].toUpperCase() as ScoreDistributionCsvRow['subject'],
      raw_score: Number(parts[idxOf('raw_score')]),
      candidate_count: Number(parts[idxOf('candidate_count')]),
      total_appeared: Number(parts[idxOf('total_appeared')]),
      source_url: parts[idxOf('source_url')],
    });
  }

  return { rows, parseErrors };
}
