import { Types } from 'mongoose';
import {
  MHTCETReferenceDataset,
  IMHTCETReferenceDataset,
  IYearExamRules,
} from '../models/MHTCETReferenceDataset.model';
import {
  MHTCETScoreDistribution,
  DistributionSubject,
} from '../models/MHTCETScoreDistribution.model';
import {
  MHTCETPercentileEstimate,
  IMHTCETPercentileEstimate,
} from '../models/MHTCETPercentileEstimate.model';
import {
  MHTCETStateMeritMapping,
  IMHTCETStateMeritMapping,
} from '../models/MHTCETStateMeritMapping.model';
import {
  MHTCETMockResult,
  ISourceEstimateBreakdown,
  PredictionMode,
} from '../models/MHTCETMockResult.model';
import { ConfidenceLevel } from '../models/MHTCETDataSource.model';
import { validateSubjectAndTotalScores } from './mhtcetValidation.service';
import { Exam } from '../models/Exam.model';
import { ExamService } from './exam.service';

export interface ExactSessionInput {
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  attempt: number;
  sessionId: string;
  totalScore: number;
  subjectScores: Partial<Record<'PHYSICS' | 'CHEMISTRY' | 'MATHS' | 'BIOLOGY', number>>;
}

export interface ExactSessionResult {
  available: boolean;
  reason?: string;
  datasetId?: string;
  datasetVersion?: string;
  totalPercentile?: number | null;
  subjectPercentiles?: Record<string, number>;
  totalAppeared?: number;
  sourceUrl?: string;
}

export interface MeritMappingResult {
  available: boolean;
  reason?: string;
  examYear?: number;
  datasetId?: string;
  datasetVersion?: string;
  meritNoMin?: number;
  meritNoMax?: number;
  eligiblePoolSize?: number;
  tieCountAtMatchedPercentile?: number;
  tieNote?: string;
  disclaimer: string;
}

export interface StatePredictionInput {
  examId: string | Types.ObjectId;
  studentCpId: string;
  examGroup: 'PCM' | 'PCB';
  totalScore: number;
  maxMarks: number;
  subjectScores: Record<string, { score: number; maxMarks: number }>;
  institutePercentile: number | null;
  instituteRank: number | null;
  instituteTotalAttended: number;
  examYear?: number;
  attemptNumber?: number;
  sessionId?: string | null;
  persist?: boolean;
}

export interface PureIntervalEstimate {
  percentileMin: number;
  percentileMax: number;
}

export interface EstimatedCetSummary {
  calculationMode: PredictionMode;
  isOfficialPercentile: boolean;
  officialPercentile: number | null;
  min: number | null;
  max: number | null;
  mid: number | null;
  referenceYear: number | null;
  meritNoMin: number | null;
  meritNoMax: number | null;
}

export function formatEstimatedCetSummary(pred: {
  calculationMode?: PredictionMode;
  isOfficialPercentile?: boolean;
  officialPercentile?: number | null;
  estimatedPercentileMin?: number | null;
  estimatedPercentileMax?: number | null;
  estimatedPercentileMid?: number | null;
  referenceYear?: number | null;
  estimatedMeritNoMin?: number | null;
  estimatedMeritNoMax?: number | null;
} | null | undefined): EstimatedCetSummary | null {
  if (!pred || !pred.calculationMode || pred.calculationMode === 'INSUFFICIENT_DATA') {
    return null;
  }
  return {
    calculationMode: pred.calculationMode,
    isOfficialPercentile: Boolean(pred.isOfficialPercentile),
    officialPercentile: pred.officialPercentile ?? null,
    min: pred.estimatedPercentileMin ?? null,
    max: pred.estimatedPercentileMax ?? null,
    mid: pred.estimatedPercentileMid ?? null,
    referenceYear: pred.referenceYear ?? null,
    meritNoMin: pred.estimatedMeritNoMin ?? null,
    meritNoMax: pred.estimatedMeritNoMax ?? null,
  };
}

const CAP_MERIT_DISCLAIMER =
  'Maharashtra State CAP General Merit Number represents rank only among eligible MHT-CET-PCM candidates who registered for Centralized Admission Process (CAP) counselling — not all MHT-CET examinees or All-India (JEE Main) candidates.';

export function round7(val: number): number {
  return Number(val.toFixed(7));
}

export function round2(val: number): number {
  return Number(val.toFixed(2));
}

/**
 * Pure Mode A formula per official CET Cell normalization specification:
 * Percentile = 100 * (number of candidates in same session with raw score <= score) / totalAppeared
 * Rounded to 7 decimal places. Never averages subject percentiles.
 */
export function computeOfficialSessionPercentile(
  cumulativeEqualOrBelow: number,
  totalAppeared: number
): number {
  if (totalAppeared <= 0) {
    throw new Error('totalAppeared must be positive.');
  }
  const clamped = Math.max(0, Math.min(cumulativeEqualOrBelow, totalAppeared));
  return round7((100 * clamped) / totalAppeared);
}

/**
 * Pure Mode B piecewise-linear interpolation within sorted intervals of a single source.
 * Preserves monotonic non-decreasing behavior and avoids fabricated Gaussian assumptions.
 */
export function interpolateScoreToPercentileRange(
  scaledScore: number,
  intervals: Array<{
    rawScoreMin: number;
    rawScoreMax: number;
    percentileMin: number;
    percentileMax: number;
  }>,
  totalMarks = 200
): PureIntervalEstimate | null {
  if (!intervals || intervals.length === 0) return null;

  const sorted = [...intervals].sort((a, b) => a.rawScoreMin - b.rawScoreMin);
  const score = Math.max(0, Math.min(scaledScore, totalMarks));

  // Direct match inside an interval
  for (const iv of sorted) {
    if (score >= iv.rawScoreMin && score <= iv.rawScoreMax) {
      const span = iv.rawScoreMax - iv.rawScoreMin;
      if (span <= 0) {
        return {
          percentileMin: round2(iv.percentileMin),
          percentileMax: round2(iv.percentileMax),
        };
      }
      // Within a published bracket [rawScoreMin, rawScoreMax], the true shift-dependent
      // percentile lies within [percentileMin, percentileMax]. We compute a narrow local
      // band around the interpolated position while preserving the source uncertainty.
      const t = (score - iv.rawScoreMin) / span;
      const pctSpan = iv.percentileMax - iv.percentileMin;
      const center = iv.percentileMin + t * pctSpan;
      // Local uncertainty half-width reflects shift-to-shift difficulty dispersion within the bracket
      const halfSpread = Math.max(0.25, pctSpan * 0.25);
      const localMin = Math.max(iv.percentileMin, center - halfSpread);
      const localMax = Math.min(iv.percentileMax, center + halfSpread);
      return {
        percentileMin: round2(Math.min(localMin, localMax)),
        percentileMax: round2(Math.max(localMin, localMax)),
      };
    }
  }

  // Gap between two adjacent intervals -> linear interpolation across the gap
  for (let i = 0; i < sorted.length - 1; i++) {
    const left = sorted[i];
    const right = sorted[i + 1];
    if (score > left.rawScoreMax && score < right.rawScoreMin) {
      const gap = right.rawScoreMin - left.rawScoreMax;
      const t = (score - left.rawScoreMax) / gap;
      const pMin = left.percentileMax + t * (right.percentileMin - left.percentileMax);
      const pMax = Math.max(pMin, left.percentileMax + t * (right.percentileMax - left.percentileMax));
      return {
        percentileMin: round2(Math.min(100, Math.max(0, pMin))),
        percentileMax: round2(Math.min(100, Math.max(0, pMax))),
      };
    }
  }

  // Below lowest covered interval
  if (score < sorted[0].rawScoreMin) {
    const first = sorted[0];
    if (first.rawScoreMin === 0) {
      return { percentileMin: round2(first.percentileMin), percentileMax: round2(first.percentileMax) };
    }
    const t = score / first.rawScoreMin;
    return {
      percentileMin: 0,
      percentileMax: round2(t * first.percentileMin),
    };
  }

  // Above highest covered interval
  const last = sorted[sorted.length - 1];
  return {
    percentileMin: round2(last.percentileMin),
    percentileMax: round2(Math.min(100, last.percentileMax)),
  };
}

/**
 * Pure Mode C helper: maps a single percentile value against sorted descending merit mappings.
 */
export function lookupMeritInSortedMappings(
  percentile: number,
  sortedDesc: Array<{
    totalPercentile: number;
    minMeritNo: number;
    maxMeritNo: number;
    candidateCount: number;
  }>
): { minMeritNo: number; maxMeritNo: number; tieCount: number; exactMatch: boolean } | null {
  if (!sortedDesc || sortedDesc.length === 0) return null;

  const p = Math.max(0, Math.min(100, percentile));

  // Above or equal to highest percentile in CAP list
  if (p >= sortedDesc[0].totalPercentile) {
    return {
      minMeritNo: sortedDesc[0].minMeritNo,
      maxMeritNo: sortedDesc[0].maxMeritNo,
      tieCount: sortedDesc[0].candidateCount,
      exactMatch: Math.abs(p - sortedDesc[0].totalPercentile) < 1e-7,
    };
  }

  // Below or equal to lowest percentile in CAP list
  const last = sortedDesc[sortedDesc.length - 1];
  if (p <= last.totalPercentile) {
    return {
      minMeritNo: last.minMeritNo,
      maxMeritNo: last.maxMeritNo,
      tieCount: last.candidateCount,
      exactMatch: Math.abs(p - last.totalPercentile) < 1e-7,
    };
  }

  // Binary search in descending array
  let lo = 0;
  let hi = sortedDesc.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const midVal = sortedDesc[mid].totalPercentile;
    if (Math.abs(midVal - p) < 1e-7) {
      return {
        minMeritNo: sortedDesc[mid].minMeritNo,
        maxMeritNo: sortedDesc[mid].maxMeritNo,
        tieCount: sortedDesc[mid].candidateCount,
        exactMatch: true,
      };
    }
    if (midVal > p) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // Now `hi` has totalPercentile > p (better rank = smaller merit number)
  // and `lo` has totalPercentile < p (worse rank = larger merit number)
  const upper = sortedDesc[Math.max(0, hi)];
  const lower = sortedDesc[Math.min(sortedDesc.length - 1, lo)];
  const pSpan = upper.totalPercentile - lower.totalPercentile;
  const t = pSpan > 0 ? (upper.totalPercentile - p) / pSpan : 0;

  const interpMin = Math.round(upper.maxMeritNo + t * (lower.minMeritNo - upper.maxMeritNo));
  const interpMax = Math.round(upper.maxMeritNo + t * (lower.maxMeritNo - upper.maxMeritNo));

  return {
    minMeritNo: Math.max(upper.minMeritNo, Math.min(interpMin, lower.maxMeritNo)),
    maxMeritNo: Math.max(upper.minMeritNo, Math.min(interpMax, lower.maxMeritNo)),
    tieCount: 0,
    exactMatch: false,
  };
}

export class MHTCETEngineService {
  /**
   * Mode A: Exact MHT-CET session percentile calculation.
   * Activates ONLY when a verified, active, complete SCORE_DISTRIBUTION dataset
   * exists for the given (examYear, examGroup, attempt, sessionId).
   */
  async calculateExactSessionPercentile(input: ExactSessionInput): Promise<ExactSessionResult> {
    const dataset = await MHTCETReferenceDataset.findOne({
      datasetKind: 'SCORE_DISTRIBUTION',
      examYear: input.examYear,
      examGroup: input.examGroup,
      attemptNumber: input.attempt,
      sessionId: input.sessionId,
      verificationStatus: 'VERIFIED_OFFICIAL',
      isActive: true,
    }).sort({ createdAt: -1 });

    if (!dataset) {
      return {
        available: false,
        reason: `No verified session score-frequency distribution exists for ${input.examYear} ${input.examGroup} Attempt ${input.attempt} (${input.sessionId}).`,
      };
    }

    const totalDist = await MHTCETScoreDistribution.find({
      datasetId: dataset._id,
      sessionId: input.sessionId,
      subject: 'TOTAL',
    })
      .sort({ rawScore: 1 })
      .lean();

    if (totalDist.length === 0) {
      return {
        available: false,
        reason: 'Verified session dataset is missing TOTAL score frequency rows.',
      };
    }

    const totalAppeared = totalDist[0].totalAppeared;
    const sumCounts = totalDist.reduce((s, r) => s + r.candidateCount, 0);
    if (sumCounts !== totalAppeared) {
      return {
        available: false,
        reason: `Session distribution completeness check failed (${sumCounts} != ${totalAppeared}).`,
      };
    }

    // Cumulative candidates with rawScore <= input.totalScore
    const cumTotal = totalDist
      .filter((r) => r.rawScore <= input.totalScore)
      .reduce((s, r) => s + r.candidateCount, 0);
    const totalPercentile = computeOfficialSessionPercentile(cumTotal, totalAppeared);

    // Subject percentiles independently (never averaged to obtain total)
    const subjectNames: DistributionSubject[] =
      input.examGroup === 'PCB'
        ? ['PHYSICS', 'CHEMISTRY', 'BIOLOGY']
        : ['PHYSICS', 'CHEMISTRY', 'MATHS'];

    const subjectPercentiles: Record<string, number> = {};
    for (const subj of subjectNames) {
      const subjRaw = input.subjectScores[subj as keyof typeof input.subjectScores];
      if (subjRaw === undefined) continue;

      const subjDist = await MHTCETScoreDistribution.find({
        datasetId: dataset._id,
        sessionId: input.sessionId,
        subject: subj,
      })
        .sort({ rawScore: 1 })
        .lean();

      if (subjDist.length > 0) {
        const subjAppeared = subjDist[0].totalAppeared;
        const cumSubj = subjDist
          .filter((r) => r.rawScore <= subjRaw)
          .reduce((s, r) => s + r.candidateCount, 0);
        subjectPercentiles[subj] = computeOfficialSessionPercentile(cumSubj, subjAppeared);
      }
    }

    return {
      available: true,
      datasetId: dataset._id.toString(),
      datasetVersion: dataset.version,
      totalPercentile,
      subjectPercentiles,
      totalAppeared,
      sourceUrl: dataset.sourceUrl,
    };
  }

  /**
   * Mode B: Historical marks-to-percentile range estimation across all active
   * reference datasets for the target examGroup (and optional preferred year).
   */
  async estimateStatePercentile(params: {
    examGroup: 'PCM' | 'PCB';
    totalScore: number;
    maxMarks: number;
    preferredYear?: number;
  }): Promise<{
    available: boolean;
    reason?: string;
    scaledTo200Score: number;
    estimatedMin: number | null;
    estimatedMax: number | null;
    estimatedMid: number | null;
    spread: number | null;
    confidenceLevel: ConfidenceLevel | 'INSUFFICIENT';
    confidenceScore: number;
    referenceYear: number | null;
    referenceDatasetIds: string[];
    referenceDatasetVersions: string[];
    sourceBreakdown: ISourceEstimateBreakdown[];
    warnings: string[];
  }> {
    const warnings: string[] = [];

    if (!Number.isFinite(params.maxMarks) || params.maxMarks <= 0) {
      return {
        available: false,
        reason: 'Insufficient exam metadata: maxMarks must be greater than zero.',
        scaledTo200Score: 0,
        estimatedMin: null,
        estimatedMax: null,
        estimatedMid: null,
        spread: null,
        confidenceLevel: 'INSUFFICIENT',
        confidenceScore: 0,
        referenceYear: null,
        referenceDatasetIds: [],
        referenceDatasetVersions: [],
        sourceBreakdown: [],
        warnings: ['Exam maxMarks is 0 or missing.'],
      };
    }

    // Scale mock score proportionally to 200-mark MHT-CET reference pattern
    const rawClamped = Math.max(0, Math.min(params.totalScore, params.maxMarks));
    if (params.totalScore < 0) {
      warnings.push(
        `Mock test had negative score (${params.totalScore}); clamped to 0 for MHT-CET scale (official MHT-CET has no negative marking).`
      );
    }
    if (params.maxMarks !== 200) {
      warnings.push(
        `Mock exam total marks (${params.maxMarks}) scaled proportionally to standard 200-mark MHT-CET scale.`
      );
    }
    const scaledTo200Score = Number(((rawClamped / params.maxMarks) * 200).toFixed(2));

    // Fetch active PERCENTILE_ESTIMATE datasets for this group
    let datasets = await MHTCETReferenceDataset.find({
      datasetKind: 'PERCENTILE_ESTIMATE',
      examGroup: params.examGroup,
      isActive: true,
    })
      .sort({ examYear: -1, createdAt: -1 })
      .lean();

    if (params.preferredYear) {
      const yearScoped = datasets.filter((d) => d.examYear === params.preferredYear);
      if (yearScoped.length > 0) {
        datasets = yearScoped;
      } else if (datasets.length > 0) {
        warnings.push(
          `No active estimate datasets for ${params.preferredYear} ${params.examGroup}; using ${datasets[0].examYear} references.`
        );
      }
    }

    if (datasets.length === 0) {
      return {
        available: false,
        reason: `No active historical marks-to-percentile reference datasets found for ${params.examGroup}.`,
        scaledTo200Score,
        estimatedMin: null,
        estimatedMax: null,
        estimatedMid: null,
        spread: null,
        confidenceLevel: 'INSUFFICIENT',
        confidenceScore: 0,
        referenceYear: null,
        referenceDatasetIds: [],
        referenceDatasetVersions: [],
        sourceBreakdown: [],
        warnings,
      };
    }

    const datasetIds = datasets.map((d) => d._id);
    const allIntervals = await MHTCETPercentileEstimate.find({
      datasetId: { $in: datasetIds },
    })
      .sort({ rawScoreMin: 1 })
      .lean();

    const byDataset = new Map<string, IMHTCETPercentileEstimate[]>();
    for (const row of allIntervals) {
      const idStr = row.datasetId.toString();
      if (!byDataset.has(idStr)) byDataset.set(idStr, []);
      byDataset.get(idStr)!.push(row as unknown as IMHTCETPercentileEstimate);
    }

    const sourceBreakdown: ISourceEstimateBreakdown[] = [];
    for (const ds of datasets) {
      const dsIntervals = byDataset.get(ds._id.toString()) || [];
      if (dsIntervals.length === 0) continue;
      const totalRefMarks = dsIntervals[0].totalMarks || 200;
      const targetScore =
        totalRefMarks === 200
          ? scaledTo200Score
          : Number(((rawClamped / params.maxMarks) * totalRefMarks).toFixed(2));

      const est = interpolateScoreToPercentileRange(targetScore, dsIntervals, totalRefMarks);
      if (!est) continue;

      sourceBreakdown.push({
        datasetId: ds._id.toString(),
        version: ds.version,
        sourceName: ds.sourceName,
        sourceUrl: ds.sourceUrl,
        examYear: ds.examYear,
        percentileMin: est.percentileMin,
        percentileMax: est.percentileMax,
        confidenceLevel: ds.confidenceLevel,
      });
    }

    if (sourceBreakdown.length === 0) {
      return {
        available: false,
        reason: 'Active reference datasets do not contain valid score-to-percentile intervals.',
        scaledTo200Score,
        estimatedMin: null,
        estimatedMax: null,
        estimatedMid: null,
        spread: null,
        confidenceLevel: 'INSUFFICIENT',
        confidenceScore: 0,
        referenceYear: null,
        referenceDatasetIds: [],
        referenceDatasetVersions: [],
        sourceBreakdown: [],
        warnings,
      };
    }

    const estimatedMin = round2(Math.min(...sourceBreakdown.map((s) => s.percentileMin)));
    const estimatedMax = round2(Math.max(...sourceBreakdown.map((s) => s.percentileMax)));
    const estimatedMid = round2((estimatedMin + estimatedMax) / 2);
    const spread = round2(estimatedMax - estimatedMin);

    // Confidence score: reflects source count, verification status, pattern match, and spread
    let confScore = 55;
    if (sourceBreakdown.length >= 2) confScore += 15;
    if (sourceBreakdown.length >= 3) confScore += 5;
    if (params.maxMarks === 200) confScore += 10;
    else confScore -= 10;
    if (spread <= 3) confScore += 10;
    else if (spread > 10) confScore -= 15;
    const allLow = sourceBreakdown.every((s) => s.confidenceLevel === 'LOW');
    if (allLow) confScore -= 15;

    confScore = Math.max(15, Math.min(85, confScore)); // Secondary estimates capped below 85 (never 100 like official)
    const confidenceLevel: ConfidenceLevel =
      confScore >= 70 ? 'HIGH' : confScore >= 45 ? 'MEDIUM' : 'LOW';

    const primaryYear = datasets[0].examYear;

    return {
      available: true,
      scaledTo200Score,
      estimatedMin,
      estimatedMax,
      estimatedMid,
      spread,
      confidenceLevel,
      confidenceScore: confScore,
      referenceYear: primaryYear,
      referenceDatasetIds: datasets.map((d) => d._id.toString()),
      referenceDatasetVersions: datasets.map((d) => d.version),
      sourceBreakdown,
      warnings,
    };
  }

  /**
   * Mode C: Maps a percentile (or [percentileMin, percentileMax] range) to an estimated
   * Maharashtra State CAP General Merit Number range using official CAP merit lists.
   */
  async mapPercentileToStateMerit(params: {
    examGroup: 'PCM' | 'PCB';
    percentileMin: number;
    percentileMax: number;
    preferredYear?: number;
  }): Promise<MeritMappingResult> {
    if (params.examGroup !== 'PCM') {
      return {
        available: false,
        reason:
          'Official Maharashtra State CAP Final Merit List dataset is currently loaded for PCM Engineering (FE2025/FE2026). PCB CAP pharmacy/agriculture merit list is not loaded.',
        disclaimer: CAP_MERIT_DISCLAIMER,
      };
    }

    let dataset = params.preferredYear
      ? await MHTCETReferenceDataset.findOne({
          datasetKind: 'STATE_MERIT_MAPPING',
          examGroup: params.examGroup,
          examYear: params.preferredYear,
          isActive: true,
        })
          .sort({ createdAt: -1 })
          .lean()
      : null;

    if (!dataset) {
      dataset = await MHTCETReferenceDataset.findOne({
        datasetKind: 'STATE_MERIT_MAPPING',
        examGroup: params.examGroup,
        isActive: true,
      })
        .sort({ examYear: -1, createdAt: -1 })
        .lean();
    }

    if (!dataset) {
      return {
        available: false,
        reason: 'No active Maharashtra State CAP Merit Mapping dataset is available.',
        disclaimer: CAP_MERIT_DISCLAIMER,
      };
    }

    const mappings = await MHTCETStateMeritMapping.find({ datasetId: dataset._id })
      .sort({ totalPercentile: -1 })
      .lean();

    if (mappings.length === 0) {
      return {
        available: false,
        reason: 'State merit dataset has 0 records.',
        disclaimer: CAP_MERIT_DISCLAIMER,
      };
    }

    const pLow = Math.min(params.percentileMin, params.percentileMax);
    const pHigh = Math.max(params.percentileMin, params.percentileMax);

    // Higher percentile -> smaller (better) merit number; Lower percentile -> larger merit number
    const bestCase = lookupMeritInSortedMappings(pHigh, mappings);
    const worstCase = lookupMeritInSortedMappings(pLow, mappings);

    if (!bestCase || !worstCase) {
      return {
        available: false,
        reason: 'Could not resolve percentile in CAP merit list.',
        disclaimer: CAP_MERIT_DISCLAIMER,
      };
    }

    const meritNoMin = Math.min(bestCase.minMeritNo, worstCase.minMeritNo);
    const meritNoMax = Math.max(bestCase.maxMeritNo, worstCase.maxMeritNo);
    const eligiblePoolSize =
      dataset.coverageSummary?.totalMeritCandidates ||
      mappings[mappings.length - 1].maxMeritNo;

    let tieNote: string | undefined;
    if (bestCase.exactMatch && bestCase.tieCount > 1) {
      tieNote = `${bestCase.tieCount} CAP candidates share ${pHigh.toFixed(7)} percentile; tie-break uses MHT-CET Maths, Physics, Chemistry percentiles followed by HSC PCM/Maths/Physics and SSC marks.`;
    } else if (meritNoMax > meritNoMin) {
      tieNote =
        'Merit range reflects both percentile estimation uncertainty and CAP tie-breaking across Maths, Physics, Chemistry percentiles and HSC/SSC marks.';
    }

    return {
      available: true,
      examYear: dataset.examYear,
      datasetId: dataset._id.toString(),
      datasetVersion: dataset.version,
      meritNoMin,
      meritNoMax,
      eligiblePoolSize,
      tieCountAtMatchedPercentile: bestCase.tieCount,
      tieNote,
      disclaimer: CAP_MERIT_DISCLAIMER,
    };
  }

  /**
   * Retrieves configurable examination rules for a given year & group.
   */
  async getYearRules(examYear: number, examGroup: 'PCM' | 'PCB'): Promise<IYearExamRules> {
    const configDataset = await MHTCETReferenceDataset.findOne({
      datasetKind: 'EXAM_RULE_CONFIG',
      examYear,
      examGroup,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .lean();

    if (configDataset?.yearRules) {
      return configDataset.yearRules;
    }

    // Safe defaults if no explicit year config exists
    return {
      attemptsAllowed: examYear === 2026 ? 2 : 1,
      bestAttemptRule: examYear === 2026 ? 'BEST_TOTAL_PERCENTILE' : 'SINGLE_ATTEMPT',
      subjectPercentilesIndependent: false,
      totalMarks: 200,
      durationMinutes: 180,
      negativeMarking: false,
    };
  }

  /**
   * Evaluates multiple attempts for a student under the configured year's admission rule.
   * For 2026: selects the single attempt with the highest total percentile (never mixing
   * subject-wise percentiles across attempts).
   */
  async resolveBestAttemptForAdmission(
    examYear: number,
    examGroup: 'PCM' | 'PCB',
    attempts: Array<{
      attemptNumber: number;
      totalPercentileMid: number;
      estimatedPercentileMin: number | null;
      estimatedPercentileMax: number | null;
      officialPercentile: number | null;
      subjectScores: Record<string, { score: number; maxMarks: number }>;
      subjectPercentiles?: Record<string, number> | null;
    }>
  ) {
    const rules = await this.getYearRules(examYear, examGroup);
    if (!attempts || attempts.length === 0) return null;

    if (rules.bestAttemptRule === 'LATEST_ATTEMPT') {
      const sorted = [...attempts].sort((a, b) => b.attemptNumber - a.attemptNumber);
      return { selectedAttempt: sorted[0], rules };
    }

    if (rules.bestAttemptRule === 'SINGLE_ATTEMPT' || attempts.length === 1) {
      return { selectedAttempt: attempts[0], rules };
    }

    // BEST_TOTAL_PERCENTILE (2026 policy): choose attempt with highest total percentile;
    // keep that attempt's subject scores/percentiles intact (never combine across attempts).
    const sorted = [...attempts].sort((a, b) => {
      const aScore = a.officialPercentile ?? a.totalPercentileMid;
      const bScore = b.officialPercentile ?? b.totalPercentileMid;
      return bScore - aScore;
    });
    return { selectedAttempt: sorted[0], rules };
  }

  /**
   * Master pipeline called on assessment evaluation/submission:
   * Evaluates Mode A (if exact verified session CSV exists) else Mode B (historical estimate),
   * chains into Mode C (official CAP merit range), preserves institute percentile separately,
   * and optionally persists an immutable MHTCETMockResult snapshot.
   */
  async predictForMockSubmission(input: StatePredictionInput) {
    const targetYear = input.examYear || 2026;
    const attemptNumber = input.attemptNumber || 1;
    const scoreCheck = validateSubjectAndTotalScores(
      input.totalScore,
      input.maxMarks,
      input.subjectScores
    );

    const extraWarnings = [...scoreCheck.warnings];
    if (!scoreCheck.valid) {
      const docData = {
        examId: new Types.ObjectId(input.examId.toString()),
        studentCpId: input.studentCpId,
        examGroup: input.examGroup,
        attemptNumber,
        sessionId: input.sessionId ?? null,
        totalScore: input.totalScore,
        maxMarks: input.maxMarks,
        scaledTo200Score: null,
        subjectScores: input.subjectScores,
        institutePercentile: input.institutePercentile,
        instituteRank: input.instituteRank,
        instituteTotalAttended: input.instituteTotalAttended,
        calculationMode: 'INSUFFICIENT_DATA' as PredictionMode,
        isOfficialPercentile: false,
        officialPercentile: null,
        subjectPercentiles: null,
        estimatedPercentileMin: null,
        estimatedPercentileMax: null,
        estimatedPercentileMid: null,
        sourceSpread: null,
        estimatedMeritNoMin: null,
        estimatedMeritNoMax: null,
        meritReferenceYear: null,
        meritEligiblePoolSize: null,
        meritDisclaimer: CAP_MERIT_DISCLAIMER,
        referenceYear: targetYear,
        referenceDatasetIds: [],
        referenceDatasetVersions: [],
        confidenceLevel: 'INSUFFICIENT' as const,
        confidenceScore: 0,
        sourceBreakdown: [],
        explanation: `Invalid score input: ${scoreCheck.errors.join(' ')}`,
        warnings: [...scoreCheck.errors, ...extraWarnings],
        computedAt: new Date(),
      };
      if (input.persist) {
        return await MHTCETMockResult.findOneAndUpdate(
          { examId: docData.examId, studentCpId: docData.studentCpId, attemptNumber },
          { $set: docData },
          { upsert: true, returnDocument: 'after' }
        ).lean();
      }
      return docData;
    }

    // Check Mode A first if sessionId is specified
    if (input.sessionId) {
      const rawSubj: Partial<Record<'PHYSICS' | 'CHEMISTRY' | 'MATHS' | 'BIOLOGY', number>> = {};
      for (const [k, v] of Object.entries(input.subjectScores)) {
        if (k === 'PHYSICS' || k === 'CHEMISTRY' || k === 'MATHS' || k === 'BIOLOGY') {
          rawSubj[k] = v.score;
        }
      }

      const modeA = await this.calculateExactSessionPercentile({
        examYear: targetYear,
        examGroup: input.examGroup,
        attempt: attemptNumber,
        sessionId: input.sessionId,
        totalScore: input.totalScore,
        subjectScores: rawSubj,
      });

      if (modeA.available && modeA.totalPercentile !== undefined && modeA.totalPercentile !== null) {
        const merit = await this.mapPercentileToStateMerit({
          examGroup: input.examGroup,
          percentileMin: modeA.totalPercentile,
          percentileMax: modeA.totalPercentile,
          preferredYear: targetYear,
        });

        const docData = {
          examId: new Types.ObjectId(input.examId.toString()),
          studentCpId: input.studentCpId,
          examGroup: input.examGroup,
          attemptNumber,
          sessionId: input.sessionId,
          totalScore: input.totalScore,
          maxMarks: input.maxMarks,
          scaledTo200Score: input.totalScore,
          subjectScores: input.subjectScores,
          institutePercentile: input.institutePercentile,
          instituteRank: input.instituteRank,
          instituteTotalAttended: input.instituteTotalAttended,
          calculationMode: 'EXACT_SESSION' as PredictionMode,
          isOfficialPercentile: true,
          officialPercentile: modeA.totalPercentile,
          subjectPercentiles: modeA.subjectPercentiles || null,
          estimatedPercentileMin: modeA.totalPercentile,
          estimatedPercentileMax: modeA.totalPercentile,
          estimatedPercentileMid: modeA.totalPercentile,
          sourceSpread: 0,
          estimatedMeritNoMin: merit.available ? merit.meritNoMin! : null,
          estimatedMeritNoMax: merit.available ? merit.meritNoMax! : null,
          meritReferenceYear: merit.available ? merit.examYear! : null,
          meritEligiblePoolSize: merit.available ? merit.eligiblePoolSize! : null,
          meritTieNote: merit.tieNote,
          meritDisclaimer: merit.disclaimer,
          referenceYear: targetYear,
          referenceDatasetIds: modeA.datasetId ? [modeA.datasetId] : [],
          referenceDatasetVersions: modeA.datasetVersion ? [modeA.datasetVersion] : [],
          meritDatasetId: merit.datasetId || null,
          meritDatasetVersion: merit.datasetVersion || null,
          confidenceLevel: 'HIGH' as ConfidenceLevel,
          confidenceScore: 100,
          sourceBreakdown: [],
          explanation: `Exact MHT-CET session percentile computed using verified session ${input.sessionId} score-frequency distribution (${modeA.totalAppeared} appeared) via 100 × (N ≤ raw_score) / N_session, precision 7 decimals.`,
          warnings: extraWarnings,
          computedAt: new Date(),
        };

        if (input.persist) {
          return await MHTCETMockResult.findOneAndUpdate(
            { examId: docData.examId, studentCpId: docData.studentCpId, attemptNumber },
            { $set: docData },
            { upsert: true, returnDocument: 'after' }
          ).lean();
        }
        return docData;
      }
    }

    // Mode B: Historical marks-to-percentile estimate
    const modeB = await this.estimateStatePercentile({
      examGroup: input.examGroup,
      totalScore: input.totalScore,
      maxMarks: input.maxMarks,
      preferredYear: targetYear,
    });

    const combinedWarnings = [...extraWarnings, ...modeB.warnings];

    if (!modeB.available || modeB.estimatedMin === null || modeB.estimatedMax === null) {
      const docData = {
        examId: new Types.ObjectId(input.examId.toString()),
        studentCpId: input.studentCpId,
        examGroup: input.examGroup,
        attemptNumber,
        sessionId: input.sessionId ?? null,
        totalScore: input.totalScore,
        maxMarks: input.maxMarks,
        scaledTo200Score: modeB.scaledTo200Score,
        subjectScores: input.subjectScores,
        institutePercentile: input.institutePercentile,
        instituteRank: input.instituteRank,
        instituteTotalAttended: input.instituteTotalAttended,
        calculationMode: 'INSUFFICIENT_DATA' as PredictionMode,
        isOfficialPercentile: false,
        officialPercentile: null,
        subjectPercentiles: null,
        estimatedPercentileMin: null,
        estimatedPercentileMax: null,
        estimatedPercentileMid: null,
        sourceSpread: null,
        estimatedMeritNoMin: null,
        estimatedMeritNoMax: null,
        meritReferenceYear: null,
        meritEligiblePoolSize: null,
        meritDisclaimer: CAP_MERIT_DISCLAIMER,
        referenceYear: null,
        referenceDatasetIds: [],
        referenceDatasetVersions: [],
        confidenceLevel: 'INSUFFICIENT' as const,
        confidenceScore: 0,
        sourceBreakdown: [],
        explanation: modeB.reason || 'Insufficient reference data to estimate state-level percentile.',
        warnings: combinedWarnings,
        computedAt: new Date(),
      };
      if (input.persist) {
        return await MHTCETMockResult.findOneAndUpdate(
          { examId: docData.examId, studentCpId: docData.studentCpId, attemptNumber },
          { $set: docData },
          { upsert: true, returnDocument: 'after' }
        ).lean();
      }
      return docData;
    }

    // Mode C: State merit range from estimated percentile bounds
    const merit = await this.mapPercentileToStateMerit({
      examGroup: input.examGroup,
      percentileMin: modeB.estimatedMin,
      percentileMax: modeB.estimatedMax,
      preferredYear: modeB.referenceYear || targetYear,
    });

    if (!merit.available && merit.reason) {
      combinedWarnings.push(merit.reason);
    }

    const scaleNote =
      input.maxMarks !== 200
        ? `Mock score ${input.totalScore}/${input.maxMarks} was scaled to ${modeB.scaledTo200Score}/200. `
        : '';
    const explanation =
      `${scaleNote}Estimated across ${modeB.sourceBreakdown.length} secondary historical marks-vs-percentile source(s) (${modeB.referenceYear} ${input.examGroup}). ` +
      `Official CET Cell does not release public raw-score frequency tables, so shift difficulty causes an estimated range of ${modeB.estimatedMin}% – ${modeB.estimatedMax}% (spread ${modeB.spread}%).` +
      (merit.available
        ? ` Mapped to FE${merit.examYear} Maharashtra State CAP Final Merit List (${merit.eligiblePoolSize?.toLocaleString('en-IN')} eligible CET candidates).`
        : '');

    const docData = {
      examId: new Types.ObjectId(input.examId.toString()),
      studentCpId: input.studentCpId,
      examGroup: input.examGroup,
      attemptNumber,
      sessionId: input.sessionId ?? null,
      totalScore: input.totalScore,
      maxMarks: input.maxMarks,
      scaledTo200Score: modeB.scaledTo200Score,
      subjectScores: input.subjectScores,
      institutePercentile: input.institutePercentile,
      instituteRank: input.instituteRank,
      instituteTotalAttended: input.instituteTotalAttended,
      calculationMode: 'HISTORICAL_ESTIMATE' as PredictionMode,
      isOfficialPercentile: false,
      officialPercentile: null,
      subjectPercentiles: null,
      estimatedPercentileMin: modeB.estimatedMin,
      estimatedPercentileMax: modeB.estimatedMax,
      estimatedPercentileMid: modeB.estimatedMid,
      sourceSpread: modeB.spread,
      estimatedMeritNoMin: merit.available ? merit.meritNoMin! : null,
      estimatedMeritNoMax: merit.available ? merit.meritNoMax! : null,
      meritReferenceYear: merit.available ? merit.examYear! : null,
      meritEligiblePoolSize: merit.available ? merit.eligiblePoolSize! : null,
      meritTieNote: merit.tieNote,
      meritDisclaimer: merit.disclaimer,
      referenceYear: modeB.referenceYear,
      referenceDatasetIds: modeB.referenceDatasetIds,
      referenceDatasetVersions: modeB.referenceDatasetVersions,
      meritDatasetId: merit.datasetId || null,
      meritDatasetVersion: merit.datasetVersion || null,
      confidenceLevel: modeB.confidenceLevel,
      confidenceScore: modeB.confidenceScore,
      sourceBreakdown: modeB.sourceBreakdown,
      explanation,
      warnings: combinedWarnings,
      computedAt: new Date(),
    };

    if (input.persist) {
      return await MHTCETMockResult.findOneAndUpdate(
        { examId: docData.examId, studentCpId: docData.studentCpId, attemptNumber },
        { $set: docData },
        { upsert: true, returnDocument: 'after' }
      ).lean();
    }
    return docData;
  }

  /**
   * Computes and persists MHTCETMockResult snapshots for specific students (or all
   * attended students) of an exam using the existing ExamService evaluation engine.
   */
  async syncPredictionsForExam(examId: string, targetStudentCpIds?: string[]): Promise<void> {
    try {
      const exam = await Exam.findById(examId);
      if (!exam) return;

      const evaluated = await ExamService.calculateExamResult(examId);
      const subjectMax: Record<string, number> = {};
      for (const sec of exam.sections) {
        let mSum = 0;
        for (const q of sec.questions) {
          mSum += q.marks ?? sec.defaultMarks ?? exam.defaultMarks ?? 4;
        }
        subjectMax[sec.subject] = mSum;
      }

      const targetSet = targetStudentCpIds ? new Set(targetStudentCpIds) : null;
      const rows = evaluated.roster.filter(
        (r) => r.attended && (!targetSet || targetSet.has(r.studentCpId))
      );

      for (const r of rows) {
        const formattedSubjects: Record<string, { score: number; maxMarks: number }> = {};
        for (const [subj, sc] of Object.entries(r.subjectScores)) {
          formattedSubjects[subj] = {
            score: sc.score,
            maxMarks: subjectMax[subj] || 0,
          };
        }

        await this.predictForMockSubmission({
          examId,
          studentCpId: r.studentCpId,
          examGroup: exam.group as 'PCM' | 'PCB',
          totalScore: r.totalScore,
          maxMarks: evaluated.exam.maxMarks,
          subjectScores: formattedSubjects,
          institutePercentile: r.percentile,
          instituteRank: r.rank,
          instituteTotalAttended: evaluated.summary.totalAttended,
          examYear: exam.scheduledAt ? new Date(exam.scheduledAt).getFullYear() : 2026,
          attemptNumber: 1,
          persist: true,
        });
      }
    } catch (err) {
      console.error(`[MHT-CET] syncPredictionsForExam(${examId}) error:`, err);
    }
  }

  /**
   * Enriches an ExamService.calculateExamResult() roster with estimated (or official)
   * MHT-CET state-level percentile summaries, computing & persisting missing snapshots once.
   */
  async enrichExamResultsRoster<
    T extends {
      studentCpId: string;
      attended: boolean;
      totalScore: number;
      rank: number | null;
      percentile: number | null;
      subjectScores: Record<string, { score: number; correct: number; wrong: number; unattempted: number }>;
    }
  >(evaluated: {
    exam: { _id: any; group: string; maxMarks: number; scheduledAt?: Date };
    summary: { totalAttended: number };
    roster: T[];
  }): Promise<Array<T & { estimatedCetPercentile: EstimatedCetSummary | null }>> {
    try {
      const examGroup = evaluated.exam.group === 'PCB' ? 'PCB' : 'PCM';
      const examYear = evaluated.exam.scheduledAt
        ? new Date(evaluated.exam.scheduledAt).getFullYear()
        : 2026;

      const existingDocs = await MHTCETMockResult.find({ examId: evaluated.exam._id }).lean();
      const snapMap = new Map<string, any>();
      for (const doc of existingDocs) {
        if (!snapMap.has(doc.studentCpId)) {
          snapMap.set(doc.studentCpId, doc);
        }
      }

      const missing = evaluated.roster.filter((r) => r.attended && !snapMap.has(r.studentCpId));
      if (missing.length > 0 && evaluated.exam.maxMarks > 0) {
        const examDoc = await Exam.findById(evaluated.exam._id).select('sections defaultMarks').lean();
        const subjectMax: Record<string, number> = {};
        if (examDoc?.sections) {
          for (const sec of examDoc.sections) {
            let mSum = 0;
            for (const q of sec.questions) {
              mSum += q.marks ?? sec.defaultMarks ?? examDoc.defaultMarks ?? 4;
            }
            subjectMax[sec.subject] = mSum;
          }
        }

        await Promise.allSettled(
          missing.map(async (r) => {
            const formattedSubjects: Record<string, { score: number; maxMarks: number }> = {};
            for (const [subj, sc] of Object.entries(r.subjectScores || {})) {
              formattedSubjects[subj] = { score: sc.score, maxMarks: subjectMax[subj] || 0 };
            }
            const computed = await this.predictForMockSubmission({
              examId: evaluated.exam._id.toString(),
              studentCpId: r.studentCpId,
              examGroup,
              totalScore: r.totalScore,
              maxMarks: evaluated.exam.maxMarks,
              subjectScores: formattedSubjects,
              institutePercentile: r.percentile,
              instituteRank: r.rank,
              instituteTotalAttended: evaluated.summary.totalAttended,
              examYear,
              attemptNumber: 1,
              persist: true,
            });
            snapMap.set(r.studentCpId, computed);
          })
        );
      }

      return evaluated.roster.map((r) => ({
        ...r,
        estimatedCetPercentile: r.attended ? formatEstimatedCetSummary(snapMap.get(r.studentCpId)) : null,
      }));
    } catch (err) {
      console.error('[MHT-CET] enrichExamResultsRoster error:', err);
      return evaluated.roster.map((r) => ({ ...r, estimatedCetPercentile: null }));
    }
  }

  /**
   * Enriches a student's profile exam history list with estimated (or official)
   * MHT-CET state-level percentile summaries.
   */
  async enrichStudentProfileExams<
    T extends {
      examId: any;
      scheduledAt?: Date;
      maxMarks: number;
      score: number;
      rank: number | null;
      percentile: number | null;
      totalAttended: number;
      group?: string;
      subjectScores?: Record<string, { score: number }>;
    }
  >(
    studentCpId: string,
    defaultGroup: string,
    examsList: T[]
  ): Promise<Array<T & { estimatedCetPercentile: EstimatedCetSummary | null }>> {
    try {
      if (examsList.length === 0) {
        return [];
      }

      const examIds = examsList.map((e) => e.examId);
      const existingDocs = await MHTCETMockResult.find({
        studentCpId,
        examId: { $in: examIds },
      }).lean();

      const snapMap = new Map<string, any>();
      for (const doc of existingDocs) {
        const eid = doc.examId.toString();
        if (!snapMap.has(eid)) {
          snapMap.set(eid, doc);
        }
      }

      const missing = examsList.filter((e) => !snapMap.has(e.examId.toString()) && e.maxMarks > 0);
      if (missing.length > 0) {
        await Promise.allSettled(
          missing.map(async (e) => {
            const examGroup = (e.group || defaultGroup) === 'PCB' ? 'PCB' : 'PCM';
            const examYear = e.scheduledAt ? new Date(e.scheduledAt).getFullYear() : 2026;
            const formattedSubjects: Record<string, { score: number; maxMarks: number }> = {};
            for (const [subj, sc] of Object.entries(e.subjectScores || {})) {
              formattedSubjects[subj] = { score: sc.score, maxMarks: 0 };
            }
            const computed = await this.predictForMockSubmission({
              examId: e.examId.toString(),
              studentCpId,
              examGroup,
              totalScore: e.score,
              maxMarks: e.maxMarks,
              subjectScores: formattedSubjects,
              institutePercentile: e.percentile,
              instituteRank: e.rank,
              instituteTotalAttended: e.totalAttended,
              examYear,
              attemptNumber: 1,
              persist: true,
            });
            snapMap.set(e.examId.toString(), computed);
          })
        );
      }

      return examsList.map((e) => ({
        ...e,
        estimatedCetPercentile: formatEstimatedCetSummary(snapMap.get(e.examId.toString())),
      }));
    } catch (err) {
      console.error('[MHT-CET] enrichStudentProfileExams error:', err);
      return examsList.map((e) => ({ ...e, estimatedCetPercentile: null }));
    }
  }
}

export const mhtcetEngine = new MHTCETEngineService();
