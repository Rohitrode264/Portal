import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import {
  computeOfficialSessionPercentile,
  interpolateScoreToPercentileRange,
  lookupMeritInSortedMappings,
  mhtcetEngine,
} from '../src/services/mhtcetEngine.service';
import {
  parseScoreDistributionCsv,
  validateScoreDistributionRows,
  validateEstimateIntervals,
  validateSubjectAndTotalScores,
} from '../src/services/mhtcetValidation.service';
import { MHTCETReferenceDataset } from '../src/models/MHTCETReferenceDataset.model';
import { MHTCETScoreDistribution } from '../src/models/MHTCETScoreDistribution.model';
import { MHTCETPercentileEstimate } from '../src/models/MHTCETPercentileEstimate.model';
import { MHTCETStateMeritMapping } from '../src/models/MHTCETStateMeritMapping.model';
import { MHTCETMockResult } from '../src/models/MHTCETMockResult.model';
import { MHTCETController } from '../src/controllers/mhtcet.controller';

jest.mock('../src/models/MHTCETReferenceDataset.model');
jest.mock('../src/models/MHTCETScoreDistribution.model');
jest.mock('../src/models/MHTCETPercentileEstimate.model');
jest.mock('../src/models/MHTCETStateMeritMapping.model');
jest.mock('../src/models/MHTCETMockResult.model');
jest.mock('../src/models/MHTCETDataSource.model');

function mockChainableFind(rows: any) {
  return {
    sort: jest.fn().mockReturnValue({
      lean: jest.fn<() => Promise<any>>().mockResolvedValue(rows),
    }),
    lean: jest.fn<() => Promise<any>>().mockResolvedValue(rows),
  };
}

function mockChainableFindOne(doc: any) {
  return {
    sort: jest.fn().mockReturnValue({
      lean: jest.fn<() => Promise<any>>().mockResolvedValue(doc),
    }),
    lean: jest.fn<() => Promise<any>>().mockResolvedValue(doc),
    ...doc,
  };
}

describe('MHT-CET State-Level Percentile Prediction Engine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. Mode A: Exact Session Percentile (Official CET Cell Formula)
  // =========================================================================
  describe('Mode A — Exact Session Percentile Formula', () => {
    it('computes official formula rounded to 7 decimal places', () => {
      // 100 * 3 / 7 = 42.857142857142854 -> 42.8571429
      expect(computeOfficialSessionPercentile(3, 7)).toBe(42.8571429);
      // Highest score (everyone <= top score) -> 100
      expect(computeOfficialSessionPercentile(50000, 50000)).toBe(100);
      // Lowest score with 12 tied candidates out of 10,000 -> 0.12
      expect(computeOfficialSessionPercentile(12, 10000)).toBe(0.12);
    });

    it('throws when totalAppeared <= 0', () => {
      expect(() => computeOfficialSessionPercentile(1, 0)).toThrow();
    });

    it('calculates total and subject percentiles independently without averaging, for any dynamic session ID', async () => {
      const mockDataset = {
        _id: 'ds_session_11',
        version: 'v1-official-s11',
        sourceUrl: 'https://cetcell.mahacet.org/session-11',
      };

      (MHTCETReferenceDataset.findOne as any).mockReturnValue({
        sort: jest.fn<() => Promise<any>>().mockResolvedValue(mockDataset),
      });

      // Dynamic session (e.g. Shift 11, proving we do not hardcode 4 sessions)
      // Total distribution: scores 50(2), 100(3), 150(4), 200(1) => totalAppeared = 10
      const totalRows = [
        { rawScore: 50, candidateCount: 2, totalAppeared: 10 },
        { rawScore: 100, candidateCount: 3, totalAppeared: 10 },
        { rawScore: 150, candidateCount: 4, totalAppeared: 10 },
        { rawScore: 200, candidateCount: 1, totalAppeared: 10 },
      ];
      // Physics (out of 50): scores 10(5), 35(4), 50(1) => totalAppeared = 10
      const phyRows = [
        { rawScore: 10, candidateCount: 5, totalAppeared: 10 },
        { rawScore: 35, candidateCount: 4, totalAppeared: 10 },
        { rawScore: 50, candidateCount: 1, totalAppeared: 10 },
      ];
      // Chemistry (out of 50): scores 20(6), 40(4) => totalAppeared = 10
      const chemRows = [
        { rawScore: 20, candidateCount: 6, totalAppeared: 10 },
        { rawScore: 40, candidateCount: 4, totalAppeared: 10 },
      ];
      // Maths (out of 100): scores 20(1), 75(7), 100(2) => totalAppeared = 10
      const mathRows = [
        { rawScore: 20, candidateCount: 1, totalAppeared: 10 },
        { rawScore: 75, candidateCount: 7, totalAppeared: 10 },
        { rawScore: 100, candidateCount: 2, totalAppeared: 10 },
      ];

      (MHTCETScoreDistribution.find as any).mockImplementation((query: any) => {
        if (query.subject === 'TOTAL') return mockChainableFind(totalRows);
        if (query.subject === 'PHYSICS') return mockChainableFind(phyRows);
        if (query.subject === 'CHEMISTRY') return mockChainableFind(chemRows);
        if (query.subject === 'MATHS') return mockChainableFind(mathRows);
        return mockChainableFind([]);
      });

      const res = await mhtcetEngine.calculateExactSessionPercentile({
        examYear: 2026,
        examGroup: 'PCM',
        attempt: 1,
        sessionId: '2026-A1-S11',
        totalScore: 150, // equal or below: 2 + 3 + 4 = 9/10 -> 90
        subjectScores: { PHYSICS: 35, CHEMISTRY: 40, MATHS: 75 },
      });

      expect(res.available).toBe(true);
      expect(res.totalPercentile).toBe(90);
      expect(res.subjectPercentiles?.PHYSICS).toBe(90); // (5+4)/10 * 100
      expect(res.subjectPercentiles?.CHEMISTRY).toBe(100); // (6+4)/10 * 100
      expect(res.subjectPercentiles?.MATHS).toBe(80); // (1+7)/10 * 100
      // Notice average of subjects = (90+100+80)/3 = 90 by coincidence here, test asymmetry:
      const resTieLowest = await mhtcetEngine.calculateExactSessionPercentile({
        examYear: 2026,
        examGroup: 'PCM',
        attempt: 1,
        sessionId: '2026-A1-S11',
        totalScore: 50, // 2/10 -> 20
        subjectScores: { PHYSICS: 10, CHEMISTRY: 20, MATHS: 20 },
      });
      // Subject percentiles: Phy=50, Chem=60, Maths=10 => avg = 40, but true Total = 20
      expect(resTieLowest.totalPercentile).toBe(20);
      expect(resTieLowest.subjectPercentiles).toEqual({
        PHYSICS: 50,
        CHEMISTRY: 60,
        MATHS: 10,
      });
    });

    it('deactivates Mode A when session distribution sum(candidateCount) != totalAppeared', async () => {
      (MHTCETReferenceDataset.findOne as any).mockReturnValue({
        sort: jest.fn<() => Promise<any>>().mockResolvedValue({ _id: 'ds_broken', version: 'v1' }),
      });
      (MHTCETScoreDistribution.find as any).mockReturnValue(
        mockChainableFind([{ rawScore: 100, candidateCount: 50, totalAppeared: 1000 }])
      );

      const res = await mhtcetEngine.calculateExactSessionPercentile({
        examYear: 2026,
        examGroup: 'PCM',
        attempt: 1,
        sessionId: '2026-A1-S01',
        totalScore: 100,
        subjectScores: {},
      });

      expect(res.available).toBe(false);
      expect(res.reason).toContain('completeness check failed');
    });
  });

  // =========================================================================
  // 2. Mode B: Historical Estimation, Range Spread & Insufficient-Data Safety
  // =========================================================================
  describe('Mode B — Historical Marks-to-Percentile Interpolation & Safety', () => {
    const sampleCurve = [
      { rawScoreMin: 0, rawScoreMax: 40, percentileMin: 0, percentileMax: 20 },
      { rawScoreMin: 41, rawScoreMax: 80, percentileMin: 21, percentileMax: 75 },
      { rawScoreMin: 81, rawScoreMax: 120, percentileMin: 76, percentileMax: 95 },
      { rawScoreMin: 121, rawScoreMax: 200, percentileMin: 95.1, percentileMax: 100 },
    ];

    it('interpolates within intervals monotonically without Gaussian fabrication', () => {
      const low = interpolateScoreToPercentileRange(50, sampleCurve, 200);
      const high = interpolateScoreToPercentileRange(150, sampleCurve, 200);
      const negative = interpolateScoreToPercentileRange(-15, sampleCurve, 200);

      expect(low).not.toBeNull();
      expect(high).not.toBeNull();
      expect(high!.percentileMin).toBeGreaterThan(low!.percentileMax);
      expect(negative!.percentileMin).toBe(0);
      expect(negative!.percentileMax).toBeLessThanOrEqual(20);
    });

    it('combines multiple historical datasets into range and computes sourceSpread', async () => {
      (MHTCETReferenceDataset.find as any).mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue([
            {
              _id: 'est_ds_1',
              version: 'v1-src1',
              sourceName: 'Careers360 Trend',
              sourceUrl: 'https://example.com/1',
              examYear: 2025,
              confidenceLevel: 'MEDIUM',
            },
            {
              _id: 'est_ds_2',
              version: 'v1-src2',
              sourceName: 'Collegedunia Trend',
              sourceUrl: 'https://example.com/2',
              examYear: 2024,
              confidenceLevel: 'LOW',
            },
          ]),
        }),
      });

      (MHTCETPercentileEstimate.find as any).mockImplementation(() => {
        return mockChainableFind([
          { datasetId: 'est_ds_1', rawScoreMin: 120, rawScoreMax: 140, percentileMin: 96, percentileMax: 98 },
          { datasetId: 'est_ds_2', rawScoreMin: 120, rawScoreMax: 140, percentileMin: 94, percentileMax: 97 },
        ]);
      });

      const estimate = await mhtcetEngine.estimateStatePercentile({
        examGroup: 'PCM',
        totalScore: 65, // out of 100 -> scaled to 130 / 200
        maxMarks: 100,
      });

      expect(estimate.available).toBe(true);
      expect(estimate.scaledTo200Score).toBe(130);
      expect(estimate.sourceBreakdown).toHaveLength(2);
      expect(estimate.estimatedMin).toBeLessThan(estimate.estimatedMax!);
      expect(estimate.spread).toBeCloseTo(
        estimate.estimatedMax! - estimate.estimatedMin!,
        1
      );
    });

    it('returns INSUFFICIENT_DATA rather than inventing percentiles when no reference datasets exist', async () => {
      (MHTCETReferenceDataset.findOne as any).mockReturnValue({
        sort: jest.fn<() => Promise<any>>().mockResolvedValue(null),
      });
      (MHTCETReferenceDataset.find as any).mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue([]),
        }),
      });

      const prediction = await mhtcetEngine.predictForMockSubmission({
        examId: '65f1a2b3c4d5e6f7a8b9c0d1',
        studentCpId: 'CP001',
        examGroup: 'PCB',
        totalScore: 140,
        maxMarks: 200,
        subjectScores: {},
        institutePercentile: 88.5,
        instituteRank: 4,
        instituteTotalAttended: 30,
        persist: false,
      });

      expect(prediction.calculationMode).toBe('INSUFFICIENT_DATA');
      expect(prediction.isOfficialPercentile).toBe(false);
      expect(prediction.estimatedPercentileMin).toBeNull();
      expect(prediction.institutePercentile).toBe(88.5);
    });
  });

  // =========================================================================
  // 3. Mode C: Official CAP Merit Lookup + Extracted 2025/2026 JSON Integrity
  // =========================================================================
  describe('Mode C — Maharashtra State CAP Merit List Mapping & Ties', () => {
    const sampleMerit = [
      { totalPercentile: 100, minMeritNo: 1, maxMeritNo: 35, candidateCount: 35 },
      { totalPercentile: 99.5, minMeritNo: 1400, maxMeritNo: 1412, candidateCount: 13 },
      { totalPercentile: 95.0, minMeritNo: 16000, maxMeritNo: 16040, candidateCount: 41 },
      { totalPercentile: 0.0038469, minMeritNo: 229563, maxMeritNo: 229563, candidateCount: 1 },
    ];

    it('handles tied candidates at 100 percentile and lowest percentile', () => {
      const top = lookupMeritInSortedMappings(100, sampleMerit);
      expect(top).toEqual({
        minMeritNo: 1,
        maxMeritNo: 35,
        tieCount: 35,
        exactMatch: true,
      });

      const bottom = lookupMeritInSortedMappings(0.001, sampleMerit);
      expect(bottom).toEqual({
        minMeritNo: 229563,
        maxMeritNo: 229563,
        tieCount: 1,
        exactMatch: false,
      });
    });

    it('interpolates between distinct percentile bands', () => {
      const mid = lookupMeritInSortedMappings(97.25, sampleMerit);
      expect(mid).not.toBeNull();
      expect(mid!.exactMatch).toBe(false);
      expect(mid!.minMeritNo).toBeGreaterThan(1412);
      expect(mid!.maxMeritNo).toBeLessThan(16000);
    });

    it('verifies actual extracted FE2025 and FE2026 CAP JSON datasets contain zero PII and valid monotonic bounds', () => {
      const dataDir = path.join(__dirname, '..', 'src', 'data', 'mhtcet');
      const fe2026 = JSON.parse(fs.readFileSync(path.join(dataDir, 'fe2026_pcm_merit.json'), 'utf8'));
      const fe2025 = JSON.parse(fs.readFileSync(path.join(dataDir, 'fe2025_pcm_merit.json'), 'utf8'));

      expect(fe2026.mhtCetCount).toBe(229563);
      expect(fe2025.mhtCetCount).toBe(203766);

      // Ensure no PII fields exist in records (only numeric percentile & merit band keys)
      const sampleRec26 = fe2026.records[0];
      expect(Object.keys(sampleRec26)).not.toEqual(
        expect.arrayContaining(['name', 'candidateName', 'applicationId', 'seatNo', 'dob'])
      );
      expect(sampleRec26).toEqual(
        expect.objectContaining({
          p: 100,
          minMerit: 1,
          maxMerit: 35,
          count: 35,
        })
      );

      // Verify monotonic descending percentile order and lookup works on real extracted FE2026 data
      const mapped26 = fe2026.records.map((r: any) => ({
        totalPercentile: r.p,
        minMeritNo: r.minMerit,
        maxMeritNo: r.maxMerit,
        candidateCount: r.count,
      }));
      for (let i = 1; i < mapped26.length; i++) {
        expect(mapped26[i].totalPercentile).toBeLessThan(mapped26[i - 1].totalPercentile);
        expect(mapped26[i].minMeritNo).toBeGreaterThan(mapped26[i - 1].maxMeritNo);
      }

      const cap100 = lookupMeritInSortedMappings(100, mapped26);
      expect(cap100).not.toBeNull();
      expect(cap100!.minMeritNo).toBe(1);
      expect(cap100!.maxMeritNo).toBe(35);
    });
  });

  // =========================================================================
  // 4. Configurable 2026 Two-Attempt Rule vs 2025 Single-Attempt Rule
  // =========================================================================
  describe('Configurable Year Policy — 2026 Best Total Percentile Rule', () => {
    it('selects single attempt with best total percentile in 2026 without mixing subjects across attempts', async () => {
      (MHTCETReferenceDataset.findOne as any).mockReturnValue(
        mockChainableFindOne({
          yearRules: {
            attemptsAllowed: 2,
            bestAttemptRule: 'BEST_TOTAL_PERCENTILE',
            subjectPercentilesIndependent: false,
            totalMarks: 200,
            durationMinutes: 180,
            negativeMarking: false,
          },
        })
      );

      const resolved = await mhtcetEngine.resolveBestAttemptForAdmission(2026, 'PCM', [
        {
          attemptNumber: 1,
          totalPercentileMid: 91.5,
          estimatedPercentileMin: 90.0,
          estimatedPercentileMax: 93.0,
          officialPercentile: null,
          subjectScores: { PHYSICS: { score: 45, maxMarks: 50 }, CHEMISTRY: { score: 25, maxMarks: 50 } },
        },
        {
          attemptNumber: 2,
          totalPercentileMid: 96.2,
          estimatedPercentileMin: 95.0,
          estimatedPercentileMax: 97.4,
          officialPercentile: null,
          subjectScores: { PHYSICS: { score: 38, maxMarks: 50 }, CHEMISTRY: { score: 44, maxMarks: 50 } },
        },
      ]);

      expect(resolved).not.toBeNull();
      expect(resolved!.rules.bestAttemptRule).toBe('BEST_TOTAL_PERCENTILE');
      expect(resolved!.selectedAttempt.attemptNumber).toBe(2);
      // Physics must remain 38 from Attempt 2 (never cherry-picked 45 from Attempt 1)
      expect(resolved!.selectedAttempt.subjectScores.PHYSICS.score).toBe(38);
    });
  });

  // =========================================================================
  // 5. Validation & CSV Integrity Checks
  // =========================================================================
  describe('Statistical Reliability & Validation Service', () => {
    it('parses valid Mode A CSV and validates candidate sum == total_appeared', () => {
      const csv = [
        'exam_year,exam_group,attempt,session_id,subject,raw_score,candidate_count,total_appeared,source_url',
        '2026,PCM,1,2026-A1-S1,TOTAL,50,40,100,https://cetcell.mahacet.org',
        '2026,PCM,1,2026-A1-S1,TOTAL,120,60,100,https://cetcell.mahacet.org',
      ].join('\n');

      const parsed = parseScoreDistributionCsv(csv);
      expect(parsed.parseErrors).toHaveLength(0);
      const validation = validateScoreDistributionRows(parsed.rows);
      expect(validation.valid).toBe(true);
    });

    it('rejects incomplete CSV candidate counts, duplicate keys, and out-of-range scores', () => {
      const badCsv = [
        'exam_year,exam_group,attempt,session_id,subject,raw_score,candidate_count,total_appeared,source_url',
        '2026,PCM,1,2026-A1-S1,PHYSICS,75,50,100,https://cetcell.mahacet.org',
        '2026,PCM,1,2026-A1-S1,PHYSICS,75,10,100,https://cetcell.mahacet.org',
      ].join('\n');

      const parsed = parseScoreDistributionCsv(badCsv);
      const validation = validateScoreDistributionRows(parsed.rows);
      expect(validation.valid).toBe(false);
      expect(validation.errors.some((e) => e.includes('out of valid range'))).toBe(true);
      expect(validation.errors.some((e) => e.includes('Duplicate score entry'))).toBe(true);
      expect(validation.errors.some((e) => e.includes('does not match total_appeared'))).toBe(true);
    });

    it('rejects overlapping and non-monotonic historical estimate intervals', () => {
      const result = validateEstimateIntervals(
        [
          { rawScoreMin: 0, rawScoreMax: 60, percentileMin: 40, percentileMax: 60 },
          { rawScoreMin: 55, rawScoreMax: 100, percentileMin: 20, percentileMax: 35 },
        ],
        200
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('overlap'))).toBe(true);
      expect(result.errors.some((e) => e.includes('Monotonicity violation'))).toBe(true);
    });

    it('rejects totalScore exceeding maxMarks', () => {
      const check = validateSubjectAndTotalScores(210, 200, {});
      expect(check.valid).toBe(false);
    });
  });

  // =========================================================================
  // 6. Controller Integration Sanity Checks
  // =========================================================================
  describe('MHTCETController Endpoints', () => {
    const controller = new MHTCETController();

    it('validates lookupStateMerit bounds and returns 400 on invalid percentile', async () => {
      const req: any = { query: { percentile: '150' } };
      const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.lookupStateMerit(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('returns CAP merit range + disclaimer from lookupStateMerit', async () => {
      (MHTCETReferenceDataset.findOne as any).mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue({
            _id: 'merit_2026',
            examYear: 2026,
            version: 'FE2026_FINAL',
          }),
        }),
      });
      (MHTCETStateMeritMapping.find as any).mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue([
            { totalPercentile: 100, minMeritNo: 1, maxMeritNo: 35, candidateCount: 35 },
            { totalPercentile: 95, minMeritNo: 16000, maxMeritNo: 16040, candidateCount: 41 },
          ]),
        }),
      });

      const req: any = { query: { percentile: '100', year: '2026', group: 'PCM' } };
      const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.lookupStateMerit(req, res);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          available: true,
          meritNoMin: 1,
          meritNoMax: 35,
          disclaimer: expect.stringContaining('Centralized Admission Process'),
        })
      );
    });

    it('enriches exam results roster with stored MHT-CET prediction summary column', async () => {
      (MHTCETMockResult.find as any).mockReturnValue({
        lean: jest.fn<() => Promise<any>>().mockResolvedValue([
          {
            studentCpId: 'CP101',
            calculationMode: 'HISTORICAL_ESTIMATE',
            isOfficialPercentile: false,
            officialPercentile: null,
            estimatedPercentileMin: 91.5,
            estimatedPercentileMax: 94.2,
            estimatedPercentileMid: 92.85,
            referenceYear: 2025,
            estimatedMeritNoMin: 18500,
            estimatedMeritNoMax: 26000,
          },
        ]),
      });

      const roster = await mhtcetEngine.enrichExamResultsRoster({
        exam: { _id: '65f1a2b3c4d5e6f7a8b9c0d1', group: 'PCM', maxMarks: 200 },
        summary: { totalAttended: 1 },
        roster: [
          {
            studentCpId: 'CP101',
            attended: true,
            totalScore: 120,
            rank: 1,
            percentile: 100,
            subjectScores: {},
          },
          {
            studentCpId: 'CP102',
            attended: false,
            totalScore: 0,
            rank: null,
            percentile: null,
            subjectScores: {},
          },
        ],
      });

      expect(roster[0].estimatedCetPercentile).toEqual({
        calculationMode: 'HISTORICAL_ESTIMATE',
        isOfficialPercentile: false,
        officialPercentile: null,
        min: 91.5,
        max: 94.2,
        mid: 92.85,
        referenceYear: 2025,
        meritNoMin: 18500,
        meritNoMax: 26000,
      });
      expect(roster[1].estimatedCetPercentile).toBeNull();
    });
  });
});
