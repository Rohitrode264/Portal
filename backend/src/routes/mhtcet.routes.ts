import { Router } from 'express';
import { mhtcetController } from '../controllers/mhtcet.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();

router.use(authenticate);

// Student & Staff prediction lookup
router.get(
  '/prediction/:examId',
  requireRole(['STUDENT', 'ADMIN', 'TEACHER', 'ASSISTANT']),
  (req, res) => mhtcetController.getStudentExamPrediction(req, res)
);

router.post(
  '/predict',
  requireRole(['ADMIN', 'TEACHER', 'ASSISTANT']),
  (req, res) => mhtcetController.predictAdHoc(req, res)
);

router.get(
  '/merit-lookup',
  requireRole(['STUDENT', 'ADMIN', 'TEACHER', 'ASSISTANT']),
  (req, res) => mhtcetController.lookupStateMerit(req, res)
);

router.post(
  '/admission-attempts',
  requireRole(['STUDENT', 'ADMIN', 'TEACHER', 'ASSISTANT']),
  (req, res) => mhtcetController.evaluateAdmissionAttempts(req, res)
);

// Admin Dataset Management
router.get('/admin/overview', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.getAdminOverview(req, res)
);
router.post('/admin/upload-distribution-csv', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.uploadScoreDistributionCsv(req, res)
);
router.post('/admin/upload-estimates', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.uploadHistoricalEstimate(req, res)
);
router.patch('/admin/datasets/:id/toggle', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.toggleDatasetStatus(req, res)
);
router.post('/admin/year-rules', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.saveYearRules(req, res)
);
router.get('/admin/datasets/compare', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.compareDatasets(req, res)
);
router.post('/admin/reseed', requireRole(['ADMIN']), (req, res) =>
  mhtcetController.reseedReferenceData(req, res)
);

export default router;
