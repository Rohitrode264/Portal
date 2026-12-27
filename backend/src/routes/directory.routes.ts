import { Router } from 'express';
import multer from 'multer';
import { directoryController } from '../controllers/directory.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();

// Memory storage for PDF uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB limit
  },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are supported'));
    }
  },
});

// Protect all directory routes for teachers, assistants, and admins
router.use(authenticate, requireRole(['ADMIN', 'TEACHER', 'ASSISTANT']));

// Question Bank Directory endpoints
router.post('/upload', upload.single('pdfFile'), (req, res) => directoryController.uploadQuestionBank(req, res));
router.post('/upload-batch', upload.array('pdfFiles', 20), (req, res) => directoryController.uploadQuestionBanksBatch(req, res));
router.get('/', (req, res) => directoryController.listDirectories(req, res));
router.get('/:id', (req, res) => directoryController.getDirectory(req, res));
router.post('/:id/retry', upload.single('pdfFile'), (req, res) => directoryController.retryExtraction(req, res));
router.post('/:id/cancel', (req, res) => directoryController.cancelExtraction(req, res));
router.patch('/:id', (req, res) => directoryController.updateDirectory(req, res));
router.delete('/:id', (req, res) => directoryController.deleteDirectory(req, res));

// Question-level endpoints
router.get('/:id/questions', (req, res) => directoryController.getDirectoryQuestions(req, res));
router.post('/:id/qa-audit', (req, res) => directoryController.runQaAudit(req, res));
router.post('/:id/deduplicate', (req, res) => directoryController.deduplicateBank(req, res));
router.post('/:id/sync-diagrams', upload.single('pdfFile'), (req, res) => directoryController.syncDiagramsFromPdf(req, res));
router.post('/:id/sync-diagrams/cancel', (req, res) => directoryController.cancelDiagramSync(req, res));
router.get('/:id/diagram-sync', (req, res) => directoryController.getDiagramSyncStatus(req, res));
router.patch('/questions/:questionId', (req, res) => directoryController.updateBankQuestion(req, res));
router.post('/questions/:questionId/apply-ai-fix', (req, res) => directoryController.applyAiFix(req, res));

// Assessment Paper import endpoint
router.post('/import-to-exam', (req, res) => directoryController.importQuestionsToExam(req, res));

export default router;

