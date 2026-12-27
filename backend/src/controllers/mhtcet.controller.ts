import { Request, Response } from 'express';
import { MHTCETDataSource } from '../models/MHTCETDataSource.model';
import { MHTCETReferenceDataset } from '../models/MHTCETReferenceDataset.model';
import { MHTCETPercentileEstimate } from '../models/MHTCETPercentileEstimate.model';
import { MHTCETStateMeritMapping } from '../models/MHTCETStateMeritMapping.model';
import { MHTCETMockResult } from '../models/MHTCETMockResult.model';
import { Exam } from '../models/Exam.model';
import { ExamSession } from '../models/ExamSession.model';
import {
  mhtcetEngine,
  interpolateScoreToPercentileRange,
  lookupMeritInSortedMappings,
} from '../services/mhtcetEngine.service';
import { mhtcetIngestion } from '../services/mhtcetIngestion.service';
import { seedMHTCETReferenceData } from '../services/mhtcetSeeder.service';
import { ExamService } from '../services/exam.service';

export class MHTCETController {
  /**
   * Computes (or retrieves persisted snapshot) MHT-CET state prediction for a student's exam submission.
   */
  async getStudentExamPrediction(req: Request, res: Response): Promise<void> {
    try {
      const examId = req.params.examId as string;
      const userRole = (req as any).user.role;
      const userCpId = (req as any).user.userId;
      const studentCpId =
        userRole === 'STUDENT' ? userCpId : ((req.query.studentCpId as string) || userCpId);

      const exam = await Exam.findById(examId);
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }

      if (userRole === 'STUDENT' && !exam.isResultPublished) {
        res.status(403).json({ error: 'Result yet to be published' });
        return;
      }

      // Check for stored historical snapshot first so updating datasets never alters past results
      const existing = await MHTCETMockResult.findOne({
        examId: exam._id,
        studentCpId,
      }).sort({ attemptNumber: -1 });

      if (existing) {
        res.json({ prediction: existing });
        return;
      }

      // Otherwise evaluate from ExamService and persist snapshot now
      const evaluated = await ExamService.calculateExamResult(examId);
      const studentRow = evaluated.roster.find((r) => r.studentCpId === studentCpId);

      if (!studentRow || !studentRow.attended) {
        res.status(404).json({ error: 'Student did not attend this exam' });
        return;
      }

      const subjectMax: Record<string, number> = {};
      for (const sec of exam.sections) {
        let mSum = 0;
        for (const q of sec.questions) {
          mSum += q.marks ?? sec.defaultMarks ?? exam.defaultMarks ?? 4;
        }
        subjectMax[sec.subject] = mSum;
      }

      const formattedSubjects: Record<string, { score: number; maxMarks: number }> = {};
      for (const [subj, sc] of Object.entries(studentRow.subjectScores)) {
        formattedSubjects[subj] = {
          score: sc.score,
          maxMarks: subjectMax[subj] || 0,
        };
      }

      const prediction = await mhtcetEngine.predictForMockSubmission({
        examId: exam._id.toString(),
        studentCpId,
        examGroup: exam.group as 'PCM' | 'PCB',
        totalScore: studentRow.totalScore,
        maxMarks: evaluated.exam.maxMarks,
        subjectScores: formattedSubjects,
        institutePercentile: studentRow.percentile,
        instituteRank: studentRow.rank,
        instituteTotalAttended: evaluated.summary.totalAttended,
        examYear: exam.scheduledAt ? new Date(exam.scheduledAt).getFullYear() : 2026,
        attemptNumber: 1,
        persist: true,
      });

      res.json({ prediction });
    } catch (error: any) {
      console.error('getStudentExamPrediction error:', error);
      res.status(500).json({ error: error.message || 'Failed to compute state prediction' });
    }
  }

  /**
   * Ad-hoc prediction calculator (Mode A / B / C) for admin, teachers, or calibrated testing.
   */
  async predictAdHoc(req: Request, res: Response): Promise<void> {
    try {
      const {
        examGroup = 'PCM',
        totalScore,
        maxMarks = 200,
        subjectScores = {},
        examYear = 2026,
        attemptNumber = 1,
        sessionId = null,
      } = req.body;

      if (totalScore === undefined || !['PCM', 'PCB'].includes(examGroup)) {
        res.status(400).json({ error: 'examGroup (PCM|PCB) and totalScore are required' });
        return;
      }

      const result = await mhtcetEngine.predictForMockSubmission({
        examId: '000000000000000000000000',
        studentCpId: 'SIMULATION',
        examGroup,
        totalScore: Number(totalScore),
        maxMarks: Number(maxMarks),
        subjectScores,
        institutePercentile: null,
        instituteRank: null,
        instituteTotalAttended: 0,
        examYear: Number(examYear),
        attemptNumber: Number(attemptNumber),
        sessionId,
        persist: false,
      });

      res.json({ prediction: result });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Prediction failed' });
    }
  }

  /**
   * Mode C: Direct Percentile-to-State-CAP-Merit-Number lookup.
   */
  async lookupStateMerit(req: Request, res: Response): Promise<void> {
    try {
      const pMin = Number(req.query.percentileMin ?? req.query.percentile);
      const pMax = Number(req.query.percentileMax ?? req.query.percentile);
      const year = req.query.year ? Number(req.query.year) : undefined;
      const group = ((req.query.group as string) || 'PCM').toUpperCase() as 'PCM' | 'PCB';

      if (!Number.isFinite(pMin) || pMin < 0 || pMin > 100) {
        res.status(400).json({ error: 'Valid percentile in [0, 100] is required' });
        return;
      }

      const merit = await mhtcetEngine.mapPercentileToStateMerit({
        examGroup: group,
        percentileMin: pMin,
        percentileMax: Number.isFinite(pMax) ? pMax : pMin,
        preferredYear: year,
      });

      res.json(merit);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Merit lookup failed' });
    }
  }

  /**
   * Applies year-configurable multi-attempt policy (e.g. 2026 best total percentile rule).
   */
  async evaluateAdmissionAttempts(req: Request, res: Response): Promise<void> {
    try {
      const { examYear = 2026, examGroup = 'PCM', attempts = [] } = req.body;
      if (!Array.isArray(attempts) || attempts.length === 0) {
        res.status(400).json({ error: 'attempts array is required' });
        return;
      }
      const resolved = await mhtcetEngine.resolveBestAttemptForAdmission(
        Number(examYear),
        examGroup,
        attempts
      );
      res.json(resolved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to evaluate attempts' });
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // ADMIN DATASET MANAGEMENT
  // ──────────────────────────────────────────────────────────────────────────

  async getAdminOverview(req: Request, res: Response): Promise<void> {
    try {
      const [sources, datasets, mockPredictionCount] = await Promise.all([
        MHTCETDataSource.find().sort({ examYear: -1, createdAt: -1 }).lean(),
        MHTCETReferenceDataset.find().sort({ examYear: -1, datasetKind: 1, createdAt: -1 }).lean(),
        MHTCETMockResult.countDocuments(),
      ]);

      res.json({
        sources,
        datasets,
        mockPredictionCount,
      });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to load MHT-CET dataset overview' });
    }
  }

  async uploadScoreDistributionCsv(req: Request, res: Response): Promise<void> {
    try {
      const {
        csvText,
        name,
        sourceName,
        sourceUrl,
        verificationStatus = 'VERIFIED_OFFICIAL',
        confidenceLevel = 'HIGH',
        activateImmediately = true,
        notes,
      } = req.body;

      if (!csvText || !name || !sourceName || !sourceUrl) {
        res.status(400).json({
          error: 'csvText, name, sourceName, and sourceUrl are required',
        });
        return;
      }

      const result = await mhtcetIngestion.ingestScoreDistributionCsv({
        csvText,
        name,
        sourceName,
        sourceUrl,
        verificationStatus,
        confidenceLevel,
        activateImmediately,
        notes,
        createdBy: (req as any).user?.userId,
      });

      if (!result.success) {
        res.status(400).json(result);
        return;
      }

      res.status(201).json(result);
    } catch (error: any) {
      console.error('uploadScoreDistributionCsv error:', error);
      res.status(500).json({ error: error.message || 'CSV ingestion failed' });
    }
  }

  async uploadHistoricalEstimate(req: Request, res: Response): Promise<void> {
    try {
      const {
        name,
        examYear,
        examGroup,
        totalMarks = 200,
        sourceName,
        sourceUrl,
        confidenceLevel = 'MEDIUM',
        weight = 1.0,
        reportedScoreRange,
        intervals,
        activateImmediately = true,
        notes,
      } = req.body;

      if (!name || !examYear || !examGroup || !sourceName || !sourceUrl || !Array.isArray(intervals)) {
        res.status(400).json({
          error: 'name, examYear, examGroup, sourceName, sourceUrl, and intervals[] are required',
        });
        return;
      }

      const result = await mhtcetIngestion.ingestHistoricalEstimate({
        name,
        examYear: Number(examYear),
        examGroup,
        totalMarks: Number(totalMarks),
        sourceName,
        sourceUrl,
        confidenceLevel,
        weight: Number(weight),
        reportedScoreRange,
        intervals,
        activateImmediately,
        notes,
        createdBy: (req as any).user?.userId,
      });

      if (!result.success) {
        res.status(400).json(result);
        return;
      }

      res.status(201).json(result);
    } catch (error: any) {
      console.error('uploadHistoricalEstimate error:', error);
      res.status(500).json({ error: error.message || 'Estimate ingestion failed' });
    }
  }

  async toggleDatasetStatus(req: Request, res: Response): Promise<void> {
    try {
      const id = req.params.id as string;
      const { isActive } = req.body;
      const updated = await mhtcetIngestion.setDatasetActive(id, Boolean(isActive));
      if (!updated) {
        res.status(404).json({ error: 'Dataset not found' });
        return;
      }
      res.json({ dataset: updated });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to update dataset status' });
    }
  }

  async saveYearRules(req: Request, res: Response): Promise<void> {
    try {
      const { examYear, examGroup, rules, sourceUrl } = req.body;
      if (!examYear || !examGroup || !rules || !sourceUrl) {
        res.status(400).json({ error: 'examYear, examGroup, rules, and sourceUrl are required' });
        return;
      }
      const saved = await mhtcetIngestion.saveYearRuleConfig({
        examYear: Number(examYear),
        examGroup,
        rules,
        sourceUrl,
        createdBy: (req as any).user?.userId,
      });
      res.status(201).json({ dataset: saved });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save year rules' });
    }
  }

  async compareDatasets(req: Request, res: Response): Promise<void> {
    try {
      const idsParam = (req.query.ids as string) || '';
      const ids = idsParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (ids.length === 0) {
        res.status(400).json({ error: 'Provide comma-separated dataset ids' });
        return;
      }

      const datasets = await MHTCETReferenceDataset.find({ _id: { $in: ids } }).lean();
      if (datasets.length === 0) {
        res.status(404).json({ error: 'Datasets not found' });
        return;
      }

      const kind = datasets[0].datasetKind;

      if (kind === 'PERCENTILE_ESTIMATE') {
        const checkpoints = [40, 60, 80, 100, 110, 120, 130, 140, 150, 160, 180];
        const allIntervals = await MHTCETPercentileEstimate.find({
          datasetId: { $in: ids },
        })
          .sort({ rawScoreMin: 1 })
          .lean();

        const series = datasets.map((ds) => {
          const ivs = allIntervals.filter((i) => i.datasetId.toString() === ds._id.toString());
          const totalMarks = ivs[0]?.totalMarks || 200;
          const points = checkpoints.map((score) => {
            const est = interpolateScoreToPercentileRange(score, ivs, totalMarks);
            return {
              score,
              min: est?.percentileMin ?? null,
              max: est?.percentileMax ?? null,
            };
          });
          return {
            datasetId: ds._id,
            name: ds.name,
            version: ds.version,
            examYear: ds.examYear,
            examGroup: ds.examGroup,
            sourceName: ds.sourceName,
            points,
          };
        });

        res.json({ kind, checkpoints, series });
        return;
      }

      if (kind === 'STATE_MERIT_MAPPING') {
        const checkpoints = [50, 75, 85, 90, 95, 98, 99, 99.5, 99.9];
        const series = [];
        for (const ds of datasets) {
          const rows = await MHTCETStateMeritMapping.find({ datasetId: ds._id })
            .sort({ totalPercentile: -1 })
            .lean();
          const points = checkpoints.map((pct) => {
            const match = lookupMeritInSortedMappings(pct, rows);
            return {
              percentile: pct,
              minMeritNo: match?.minMeritNo ?? null,
              maxMeritNo: match?.maxMeritNo ?? null,
            };
          });
          series.push({
            datasetId: ds._id,
            name: ds.name,
            version: ds.version,
            examYear: ds.examYear,
            totalMeritCandidates: ds.coverageSummary?.totalMeritCandidates,
            points,
          });
        }
        res.json({ kind, checkpoints, series });
        return;
      }

      res.json({ kind, datasets });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Dataset comparison failed' });
    }
  }

  async reseedReferenceData(req: Request, res: Response): Promise<void> {
    try {
      await seedMHTCETReferenceData();
      const count = await MHTCETReferenceDataset.countDocuments();
      res.json({ message: 'Reference data sync complete', totalDatasets: count });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Reseed failed' });
    }
  }
}

export const mhtcetController = new MHTCETController();
