import { MHTCETDataSource, ConfidenceLevel, VerificationStatus, DataSourceType } from '../models/MHTCETDataSource.model';
import { MHTCETReferenceDataset, IYearExamRules, DatasetKind } from '../models/MHTCETReferenceDataset.model';
import { MHTCETScoreDistribution } from '../models/MHTCETScoreDistribution.model';
import { MHTCETPercentileEstimate } from '../models/MHTCETPercentileEstimate.model';
import { MHTCETStateMeritMapping } from '../models/MHTCETStateMeritMapping.model';
import {
  parseScoreDistributionCsv,
  validateScoreDistributionRows,
  validateEstimateIntervals,
  EstimateIntervalInput,
} from './mhtcetValidation.service';
import { computeOfficialSessionPercentile } from './mhtcetEngine.service';

export class MHTCETIngestionService {
  private async getNextVersion(
    datasetKind: DatasetKind,
    examYear: number,
    examGroup: 'PCM' | 'PCB',
    sessionId?: string | null
  ): Promise<string> {
    const existingCount = await MHTCETReferenceDataset.countDocuments({
      datasetKind,
      examYear,
      examGroup,
      ...(sessionId ? { sessionId } : {}),
    });
    return `${examYear}.${existingCount + 1}`;
  }

  /**
   * Ingests a Mode A session-level score-frequency CSV.
   * Never overwrites verified datasets; creates a new versioned dataset.
   */
  async ingestScoreDistributionCsv(params: {
    csvText: string;
    name: string;
    sourceName: string;
    sourceUrl: string;
    verificationStatus?: VerificationStatus;
    confidenceLevel?: ConfidenceLevel;
    activateImmediately?: boolean;
    notes?: string;
    createdBy?: string;
  }) {
    const { rows, parseErrors } = parseScoreDistributionCsv(params.csvText);
    if (parseErrors.length > 0) {
      return { success: false, errors: parseErrors, warnings: [] };
    }

    const validation = validateScoreDistributionRows(rows);
    if (!validation.valid) {
      return { success: false, errors: validation.errors, warnings: validation.warnings };
    }

    // Group rows by (exam_year, exam_group, attempt, session_id)
    const sessionGroups = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = `${r.exam_year}|${r.exam_group}|${r.attempt}|${r.session_id}`;
      if (!sessionGroups.has(key)) sessionGroups.set(key, []);
      sessionGroups.get(key)!.push(r);
    }

    const createdDatasets = [];
    for (const [, sessionRows] of sessionGroups.entries()) {
      const sample = sessionRows[0];

      // Duplicate source guard for identical verified active dataset
      const dup = await MHTCETReferenceDataset.findOne({
        datasetKind: 'SCORE_DISTRIBUTION',
        examYear: sample.exam_year,
        examGroup: sample.exam_group,
        attemptNumber: sample.attempt,
        sessionId: sample.session_id,
        sourceUrl: params.sourceUrl || sample.source_url,
        verificationStatus: 'VERIFIED_OFFICIAL',
        isActive: true,
      });

      if (dup && params.verificationStatus !== 'VERIFIED_OFFICIAL') {
        return {
          success: false,
          errors: [
            `A verified official dataset (${dup.version}) already exists for ${sample.exam_year} ${sample.exam_group} Attempt ${sample.attempt} (${sample.session_id}). Unverified data cannot overwrite verified data.`,
          ],
          warnings: validation.warnings,
        };
      }

      const version = await this.getNextVersion(
        'SCORE_DISTRIBUTION',
        sample.exam_year,
        sample.exam_group,
        sample.session_id
      );

      const totalRows = sessionRows.filter((r) => r.subject === 'TOTAL');
      const totalAppeared =
        totalRows.length > 0 ? totalRows[0].total_appeared : sessionRows[0].total_appeared;

      const dataset = await MHTCETReferenceDataset.create({
        name: `${params.name} (${sample.session_id})`,
        version,
        datasetKind: 'SCORE_DISTRIBUTION',
        examYear: sample.exam_year,
        examGroup: sample.exam_group,
        attemptNumber: sample.attempt,
        sessionId: sample.session_id,
        sourceName: params.sourceName,
        sourceType: (params.verificationStatus === 'VERIFIED_OFFICIAL'
          ? 'OFFICIAL_CET_CELL'
          : 'INSTITUTE_CALIBRATION') as DataSourceType,
        sourceUrl: params.sourceUrl || sample.source_url,
        verificationStatus: params.verificationStatus || 'UNVERIFIED',
        confidenceLevel: params.confidenceLevel || (params.verificationStatus === 'VERIFIED_OFFICIAL' ? 'HIGH' : 'MEDIUM'),
        isActive: Boolean(params.activateImmediately),
        isFrozen: params.verificationStatus === 'VERIFIED_OFFICIAL',
        recordCount: sessionRows.length,
        coverageSummary: {
          minScore: Math.min(...sessionRows.map((r) => r.raw_score)),
          maxScore: Math.max(...sessionRows.map((r) => r.raw_score)),
          totalAppeared,
          sessionsCovered: [sample.session_id],
        },
        extractedAt: new Date(),
        lastUpdatedAt: new Date(),
        createdBy: params.createdBy,
        notes: params.notes,
      });

      // Compute cumulativeEqualOrBelow and exactPercentile per subject
      const bySubject = new Map<string, typeof sessionRows>();
      for (const r of sessionRows) {
        if (!bySubject.has(r.subject)) bySubject.set(r.subject, []);
        bySubject.get(r.subject)!.push(r);
      }

      const docsToInsert = [];
      for (const [, subjRows] of bySubject.entries()) {
        subjRows.sort((a, b) => a.raw_score - b.raw_score);
        let running = 0;
        for (const r of subjRows) {
          running += r.candidate_count;
          docsToInsert.push({
            datasetId: dataset._id,
            examYear: r.exam_year,
            examGroup: r.exam_group,
            attempt: r.attempt,
            sessionId: r.session_id,
            subject: r.subject,
            rawScore: r.raw_score,
            candidateCount: r.candidate_count,
            cumulativeEqualOrBelow: running,
            totalAppeared: r.total_appeared,
            exactPercentile: computeOfficialSessionPercentile(running, r.total_appeared),
            sourceUrl: r.source_url || params.sourceUrl,
          });
        }
      }

      await MHTCETScoreDistribution.insertMany(docsToInsert);
      createdDatasets.push(dataset);
    }

    return {
      success: true,
      datasets: createdDatasets,
      warnings: validation.warnings,
    };
  }

  /**
   * Ingests Mode B historical marks-vs-percentile estimate intervals.
   */
  async ingestHistoricalEstimate(params: {
    name: string;
    examYear: number;
    examGroup: 'PCM' | 'PCB';
    totalMarks?: number;
    sourceName: string;
    sourceUrl: string;
    confidenceLevel?: ConfidenceLevel;
    weight?: number;
    reportedScoreRange?: string;
    intervals: EstimateIntervalInput[];
    activateImmediately?: boolean;
    notes?: string;
    createdBy?: string;
  }) {
    const totalMarks = params.totalMarks || 200;
    const validation = validateEstimateIntervals(params.intervals, totalMarks);
    if (!validation.valid) {
      return { success: false, errors: validation.errors, warnings: validation.warnings };
    }

    // Duplicate source check
    const existingDup = await MHTCETReferenceDataset.findOne({
      datasetKind: 'PERCENTILE_ESTIMATE',
      examYear: params.examYear,
      examGroup: params.examGroup,
      sourceUrl: params.sourceUrl,
      sourceName: params.sourceName,
      isActive: true,
    });

    const version = await this.getNextVersion('PERCENTILE_ESTIMATE', params.examYear, params.examGroup);
    if (existingDup) {
      validation.warnings.push(
        `An active estimate dataset from "${params.sourceName}" (${existingDup.version}) already exists for ${params.examYear} ${params.examGroup}. Created new version ${version}.`
      );
    }

    const sorted = [...params.intervals].sort((a, b) => a.rawScoreMin - b.rawScoreMin);
    const dataset = await MHTCETReferenceDataset.create({
      name: params.name,
      version,
      datasetKind: 'PERCENTILE_ESTIMATE',
      examYear: params.examYear,
      examGroup: params.examGroup,
      sourceName: params.sourceName,
      sourceType: 'SECONDARY_PUBLISHED',
      sourceUrl: params.sourceUrl,
      verificationStatus: 'SECONDARY_ESTIMATE',
      confidenceLevel: params.confidenceLevel || 'MEDIUM',
      isActive: params.activateImmediately !== undefined ? params.activateImmediately : true,
      isFrozen: false,
      recordCount: sorted.length,
      coverageSummary: {
        minScore: sorted[0].rawScoreMin,
        maxScore: sorted[sorted.length - 1].rawScoreMax,
        minPercentile: sorted[0].percentileMin,
        maxPercentile: sorted[sorted.length - 1].percentileMax,
      },
      extractedAt: new Date(),
      lastUpdatedAt: new Date(),
      createdBy: params.createdBy,
      notes: params.notes,
    });

    const intervalDocs = sorted.map((iv) => ({
      datasetId: dataset._id,
      examYear: params.examYear,
      examGroup: params.examGroup,
      totalMarks,
      rawScoreMin: iv.rawScoreMin,
      rawScoreMax: iv.rawScoreMax,
      percentileMin: iv.percentileMin,
      percentileMax: iv.percentileMax,
      sourceName: params.sourceName,
      sourceUrl: params.sourceUrl,
      reportedScoreRange:
        params.reportedScoreRange || `${sorted[0].rawScoreMin} - ${sorted[sorted.length - 1].rawScoreMax}`,
      confidenceLevel: params.confidenceLevel || 'MEDIUM',
      weight: params.weight ?? 1.0,
    }));

    await MHTCETPercentileEstimate.insertMany(intervalDocs);

    return {
      success: true,
      dataset,
      warnings: validation.warnings,
    };
  }

  /**
   * Ingests Mode C CAP State Merit List mapping records (anonymized).
   */
  async ingestStateMeritRecords(params: {
    name: string;
    examYear: number;
    examGroup: 'PCM' | 'PCB';
    sourceName: string;
    sourceUrl: string;
    verificationStatus?: VerificationStatus;
    records: Array<{
      p: number;
      minMerit: number;
      maxMerit: number;
      count: number;
      mathMin?: number;
      mathMax?: number;
      phyMin?: number;
      phyMax?: number;
      chemMin?: number;
      chemMax?: number;
    }>;
    excludedNonCetCount?: number;
    totalMeritCandidates?: number;
    activateImmediately?: boolean;
    createdBy?: string;
    notes?: string;
  }) {
    if (!params.records || params.records.length === 0) {
      return { success: false, errors: ['Merit dataset contains 0 records.'], warnings: [] };
    }

    const errors: string[] = [];
    for (let i = 0; i < params.records.length; i++) {
      const r = params.records[i];
      if (r.p < 0 || r.p > 100 || r.minMerit < 1 || r.maxMerit < r.minMerit || r.count < 1) {
        errors.push(`Record ${i + 1}: Invalid percentile/merit bounds.`);
        if (errors.length >= 10) break;
      }
    }
    if (errors.length > 0) {
      return { success: false, errors, warnings: [] };
    }

    const sorted = [...params.records].sort((a, b) => b.p - a.p);
    const version = await this.getNextVersion('STATE_MERIT_MAPPING', params.examYear, params.examGroup);

    const dataset = await MHTCETReferenceDataset.create({
      name: params.name,
      version,
      datasetKind: 'STATE_MERIT_MAPPING',
      examYear: params.examYear,
      examGroup: params.examGroup,
      sourceName: params.sourceName,
      sourceType: 'OFFICIAL_CAP_MERIT',
      sourceUrl: params.sourceUrl,
      verificationStatus: params.verificationStatus || 'VERIFIED_OFFICIAL',
      confidenceLevel: 'HIGH',
      isActive: params.activateImmediately !== undefined ? params.activateImmediately : true,
      isFrozen: (params.verificationStatus || 'VERIFIED_OFFICIAL') === 'VERIFIED_OFFICIAL',
      recordCount: sorted.length,
      coverageSummary: {
        minPercentile: sorted[sorted.length - 1].p,
        maxPercentile: sorted[0].p,
        totalMeritCandidates:
          params.totalMeritCandidates || sorted[sorted.length - 1].maxMerit,
        excludedNonCetCount: params.excludedNonCetCount || 0,
      },
      extractedAt: new Date(),
      lastUpdatedAt: new Date(),
      createdBy: params.createdBy,
      notes: params.notes,
    });

    const BATCH = 1000;
    for (let i = 0; i < sorted.length; i += BATCH) {
      const slice = sorted.slice(i, i + BATCH).map((r) => ({
        datasetId: dataset._id,
        examYear: params.examYear,
        examGroup: params.examGroup,
        totalPercentile: r.p,
        minMeritNo: r.minMerit,
        maxMeritNo: r.maxMerit,
        candidateCount: r.count,
        mathPercentileMin: r.mathMin,
        mathPercentileMax: r.mathMax,
        physicsPercentileMin: r.phyMin,
        physicsPercentileMax: r.phyMax,
        chemistryPercentileMin: r.chemMin,
        chemistryPercentileMax: r.chemMax,
      }));
      await MHTCETStateMeritMapping.insertMany(slice);
    }

    return { success: true, dataset, warnings: [] };
  }

  /**
   * Creates/updates configurable exam year rules (e.g. 2026 two-attempt best-total-percentile rule).
   * Preserves previous rule versions by deactivating older versions instead of overwriting.
   */
  async saveYearRuleConfig(params: {
    examYear: number;
    examGroup: 'PCM' | 'PCB';
    rules: IYearExamRules;
    sourceUrl: string;
    createdBy?: string;
  }) {
    await MHTCETReferenceDataset.updateMany(
      {
        datasetKind: 'EXAM_RULE_CONFIG',
        examYear: params.examYear,
        examGroup: params.examGroup,
        isActive: true,
      },
      { $set: { isActive: false } }
    );

    const version = await this.getNextVersion('EXAM_RULE_CONFIG', params.examYear, params.examGroup);
    return await MHTCETReferenceDataset.create({
      name: `MHT-CET ${params.examYear} ${params.examGroup} Exam Rules`,
      version,
      datasetKind: 'EXAM_RULE_CONFIG',
      examYear: params.examYear,
      examGroup: params.examGroup,
      sourceName: `Official MHT-CET ${params.examYear} Information Brochure`,
      sourceType: 'OFFICIAL_CET_CELL',
      sourceUrl: params.sourceUrl,
      verificationStatus: 'VERIFIED_OFFICIAL',
      confidenceLevel: 'HIGH',
      isActive: true,
      isFrozen: true,
      recordCount: 1,
      coverageSummary: {},
      yearRules: params.rules,
      extractedAt: new Date(),
      lastUpdatedAt: new Date(),
      createdBy: params.createdBy,
    });
  }

  async setDatasetActive(datasetId: string, isActive: boolean) {
    const ds = await MHTCETReferenceDataset.findByIdAndUpdate(
      datasetId,
      { $set: { isActive, lastUpdatedAt: new Date() } },
      { new: true }
    );
    return ds;
  }

  async registerDataSource(data: {
    name: string;
    code: string;
    sourceType: DataSourceType;
    sourceUrl: string;
    examYear: number;
    examGroup: 'PCM' | 'PCB' | 'BOTH';
    verificationStatus: VerificationStatus;
    confidenceLevel: ConfidenceLevel;
    description: string;
    reportedScoreRange?: string;
    notes?: string;
  }) {
    return await MHTCETDataSource.findOneAndUpdate(
      { code: data.code },
      { $set: { ...data, extractedAt: new Date() } },
      { upsert: true, returnDocument: 'after' }
    );
  }
}

export const mhtcetIngestion = new MHTCETIngestionService();
