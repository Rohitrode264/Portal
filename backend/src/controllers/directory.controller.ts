import { Request, Response } from 'express';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import { QuestionBank, QuestionBankCluster, QuestionBankSubject } from '../models/QuestionBank.model';
import { BankQuestion } from '../models/BankQuestion.model';
import { Exam, SubjectType } from '../models/Exam.model';
import { cleanupCachedPdf, pdfExtractorService } from '../services/pdfExtractor.service';
import {
  parseQuestionIndexInput,
  pdfDiagramExtractorService,
  stripExtractedTableFromQuestionText,
} from '../services/pdfDiagramExtractor.service';
import { extractionQueueService } from '../services/extractionQueue.service';
import { mcqAgenticWorkflow, QaAuditMode } from '../services/mcqAgenticWorkflow.service';
import { classifySubcategory } from '../services/subjectTaxonomy';

export class DirectoryController {
  /**
   * Helper to generate a clean default name from metadata and filename.
   */
  private generateDefaultName(originalFileName: string, className?: string, subject?: string): string {
    const cleanFileName = originalFileName.replace(/\.[^/.]+$/, '').trim();
    if (className && subject) {
      return `${className} - ${subject} - ${cleanFileName}`;
    }
    return cleanFileName || 'MHT-CET Question Bank';
  }

  private parseClusters(rawClusters: unknown, subject: string): QuestionBankCluster[] {
    let clusters: QuestionBankCluster[] = [];
    if (Array.isArray(rawClusters)) {
      clusters = rawClusters as QuestionBankCluster[];
    } else if (typeof rawClusters === 'string') {
      try {
        const parsed = JSON.parse(rawClusters);
        clusters = Array.isArray(parsed) ? parsed : [rawClusters as QuestionBankCluster];
      } catch {
        clusters = rawClusters.split(',').map((c) => c.trim()) as QuestionBankCluster[];
      }
    }

    if (!clusters.length) {
      clusters = ['PCM'];
    }

    // MHT-CET syllabus for Physics and Chemistry is identical for both PCM and PCB groups.
    if (subject === 'Physics' || subject === 'Chemistry') {
      if (!clusters.includes('PCM')) clusters.push('PCM');
      if (!clusters.includes('PCB')) clusters.push('PCB');
    }

    return clusters;
  }

  private async createAndQueueBank(
    file: Express.Multer.File,
    opts: {
      name?: string;
      className: string;
      clusters: QuestionBankCluster[];
      subject: string;
      subcategory?: string;
    }
  ) {
    const originalFileName = file.originalname || 'document.pdf';
    const directoryName =
      opts.name && opts.name.trim()
        ? opts.name.trim()
        : this.generateDefaultName(originalFileName, opts.className, opts.subject);

    const resolvedSubcategory =
      opts.subcategory && typeof opts.subcategory === 'string' && opts.subcategory.trim() && opts.subcategory !== 'AUTO'
        ? opts.subcategory.trim()
        : classifySubcategory(opts.subject, `${directoryName} ${originalFileName}`);

    const questionBank = new QuestionBank({
      name: directoryName,
      originalFileName,
      className: opts.className,
      clusters: opts.clusters,
      subject: opts.subject as QuestionBankSubject,
      subcategory: resolvedSubcategory,
      totalQuestions: 0,
      status: 'queued',
      progress: 'Queued for AI extraction...',
    });

    await questionBank.save();

    // Persist PDF file to disk so queued runs & retries never depend solely on RAM
    try {
      const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const savedPdfPath = path.join(uploadsDir, `${questionBank._id}.pdf`);
      fs.writeFileSync(savedPdfPath, file.buffer);
      questionBank.pdfPath = savedPdfPath;
      await questionBank.save();
    } catch (saveErr) {
      console.warn('[DirectoryController] Failed to cache PDF on disk:', saveErr);
    }

    await extractionQueueService.enqueue(questionBank._id.toString(), file.buffer);

    return questionBank;
  }

  /**
   * POST /api/directory/upload
   * Handles single PDF upload, creates QuestionBank record, enqueues sequential AI extraction.
   */
  public async uploadQuestionBank(req: Request, res: Response): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF file' });
        return;
      }

      const { name, className, subject, subcategory } = req.body;
      if (!className) {
        res.status(400).json({ error: 'Class is required (e.g., Class 11, Class 12)' });
        return;
      }
      if (!subject) {
        res.status(400).json({ error: 'Subject is required' });
        return;
      }

      const clusters = this.parseClusters(req.body.clusters, subject);
      const questionBank = await this.createAndQueueBank(req.file, {
        name,
        className,
        clusters,
        subject,
        subcategory,
      });

      res.status(201).json({
        message: 'Question Bank queued. AI will process it sequentially.',
        directory: questionBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Upload error:', error);
      res.status(500).json({ error: error.message || 'Failed to upload Question Bank' });
    }
  }

  /**
   * POST /api/directory/upload-batch
   * Handles multiple PDF uploads at once and queues them for 1-by-1 sequential AI extraction.
   */
  public async uploadQuestionBanksBatch(req: Request, res: Response): Promise<void> {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (!files.length) {
        res.status(400).json({ error: 'Please upload at least one PDF file' });
        return;
      }

      const { className, subject, subcategory } = req.body;
      if (!className) {
        res.status(400).json({ error: 'Class is required (e.g., Class 11, Class 12)' });
        return;
      }
      if (!subject) {
        res.status(400).json({ error: 'Subject is required' });
        return;
      }

      let customNames: string[] = [];
      if (typeof req.body.names === 'string') {
        try {
          const parsed = JSON.parse(req.body.names);
          if (Array.isArray(parsed)) customNames = parsed;
        } catch {
          // ignore malformed names array
        }
      } else if (Array.isArray(req.body.names)) {
        customNames = req.body.names;
      }

      const clusters = this.parseClusters(req.body.clusters, subject);
      const createdBanks = [];

      for (let i = 0; i < files.length; i++) {
        const bank = await this.createAndQueueBank(files[i], {
          name: customNames[i],
          className,
          clusters,
          subject,
          subcategory,
        });
        createdBanks.push(bank);
      }

      res.status(201).json({
        message: `${createdBanks.length} Question Bank${createdBanks.length === 1 ? '' : 's'} queued! AI will process them one by one.`,
        directories: createdBanks,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Batch upload error:', error);
      res.status(500).json({ error: error.message || 'Failed to upload Question Banks' });
    }
  }

  /**
   * GET /api/directory
   * Lists question banks with optional filters.
   */
  public async listDirectories(req: Request, res: Response): Promise<void> {
    try {
      const { className, cluster, subject, search } = req.query;

      const filter: any = {};

      if (className && typeof className === 'string' && className !== 'ALL') {
        // If className is 'Class 11' or 'Class 12', also match comprehensive 'Class 11 & 12' banks
        filter.className = { $in: [className, 'Class 11 & 12', 'Class 11 & 12 (Comprehensive)', 'Class 11 & 12 (Both)'] };
      }

      if (subject && typeof subject === 'string' && subject !== 'ALL') {
        filter.subject = subject;
      }

      if (cluster && typeof cluster === 'string' && cluster !== 'ALL') {
        // Since MHT-CET syllabus for Physics & Chemistry is identical for PCM and PCB,
        // Physics and Chemistry banks are valid for both clusters.
        if (filter.subject === 'Physics' || filter.subject === 'Chemistry') {
          // No cluster restriction needed for Physics and Chemistry
        } else if (!filter.subject) {
          // If no specific subject filter, return banks matching the cluster OR any Physics/Chemistry bank
          filter.$or = [
            { clusters: cluster },
            { subject: { $in: ['Physics', 'Chemistry'] } },
          ];
        } else {
          filter.clusters = cluster;
        }
      }

      if (search && typeof search === 'string' && search.trim()) {
        const regex = new RegExp(search.trim(), 'i');
        const searchCondition = [
          { name: regex },
          { originalFileName: regex },
        ];
        if (filter.$or) {
          filter.$and = [
            { $or: filter.$or },
            { $or: searchCondition },
          ];
          delete filter.$or;
        } else {
          filter.$or = searchCondition;
        }
      }

      // Safeguard: Automatically recover any bank stuck in 'processing' for >10 mins (e.g. server restart)
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
      await QuestionBank.updateMany(
        {
          status: 'processing',
          updatedAt: { $lt: tenMinutesAgo },
        },
        {
          status: 'failed',
          progress: undefined,
          errorMessage: 'Extraction was interrupted or timed out. Please click "Retry" to resume.',
        }
      );

      const directories = await QuestionBank.find(filter).sort({ createdAt: -1 }).lean();
      const dirIds = directories.map((d) => d._id);
      const diagramCountsAgg =
        dirIds.length > 0
          ? await BankQuestion.aggregate([
              {
                $match: {
                  directoryId: { $in: dirIds },
                  $or: [
                    { hasDiagram: true },
                    { diagramUrl: { $exists: true, $nin: [null, ''] } },
                  ],
                },
              },
              {
                $group: {
                  _id: '$directoryId',
                  diagramCount: { $sum: 1 },
                },
              },
            ])
          : [];
      const diagramCountMap = new Map<string, number>(
        diagramCountsAgg.map((row) => [row._id.toString(), row.diagramCount])
      );

      const enriched = directories.map((d) => ({
        ...d,
        diagramCount: diagramCountMap.get(d._id.toString()) || 0,
        subcategory: d.subcategory || classifySubcategory(d.subject, `${d.name} ${d.originalFileName}`),
      }));

      res.json({ directories: enriched });
    } catch (error: any) {
      console.error('[DirectoryController] List error:', error);
      res.status(500).json({ error: 'Failed to fetch Question Banks' });
    }
  }

  /**
   * GET /api/directory/:id
   * Get single question bank details.
   */
  public async getDirectory(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const directory = await QuestionBank.findById(id);

      if (!directory) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      res.json({ directory });
    } catch (error: any) {
      console.error('[DirectoryController] Get error:', error);
      res.status(500).json({ error: 'Failed to fetch Question Bank' });
    }
  }

  /**
   * PATCH /api/directory/:id
   * Rename or update metadata of a Question Bank.
   */
  public async updateDirectory(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { name, className, clusters, subject, subcategory } = req.body;

      const updateData: any = {};
      if (name && typeof name === 'string' && name.trim()) {
        updateData.name = name.trim();
      }
      if (className) updateData.className = className;
      if (clusters && Array.isArray(clusters)) updateData.clusters = clusters;
      if (subject) updateData.subject = subject;
      if (subcategory !== undefined && typeof subcategory === 'string') {
        updateData.subcategory = subcategory.trim();
      }

      // Ensure Physics and Chemistry keep both PCM and PCB clusters
      const existingBank = await QuestionBank.findById(id);
      if (!existingBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }
      const effectiveSubject = subject || existingBank.subject;
      if (effectiveSubject === 'Physics' || effectiveSubject === 'Chemistry') {
        const effClusters = updateData.clusters ? [...updateData.clusters] : [...existingBank.clusters];
        if (!effClusters.includes('PCM')) effClusters.push('PCM');
        if (!effClusters.includes('PCB')) effClusters.push('PCB');
        updateData.clusters = effClusters;
      }

      const updated = await QuestionBank.findByIdAndUpdate(id, updateData, { returnDocument: 'after' });

      if (!updated) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      // If className or clusters or subject changed, optionally update the bank questions
      if (className || clusters || subject) {
        const questionUpdate: any = {};
        if (className) questionUpdate.className = className;
        if (clusters) questionUpdate.clusters = clusters;
        if (subject) questionUpdate.subject = subject;
        await BankQuestion.updateMany({ directoryId: id }, questionUpdate);
      }

      res.json({ directory: updated });
    } catch (error: any) {
      console.error('[DirectoryController] Update error:', error);
      res.status(500).json({ error: 'Failed to update Question Bank' });
    }
  }

  /**
   * DELETE /api/directory/:id
   * Deletes a question bank and all its associated questions.
   */
  public async deleteDirectory(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const deletedBank = await QuestionBank.findByIdAndDelete(id);
      if (!deletedBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      // Clean up cached PDF file from disk if present
      if (deletedBank.pdfPath && fs.existsSync(deletedBank.pdfPath)) {
        try {
          fs.unlinkSync(deletedBank.pdfPath);
        } catch (unlinkErr) {
          console.warn('[DirectoryController] Failed to delete PDF file from disk:', unlinkErr);
        }
      }

      const deleteRes = await BankQuestion.deleteMany({ directoryId: id });

      res.json({
        message: 'Question Bank and associated questions deleted successfully',
        deletedQuestionsCount: deleteRes.deletedCount,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Delete error:', error);
      res.status(500).json({ error: 'Failed to delete Question Bank' });
    }
  }

  /**
   * POST /api/directory/:id/retry
   * Restarts AI extraction for a Question Bank that previously failed or needs re-processing.
   * Uses the stored PDF file or an optionally uploaded replacement file.
   */
  public async retryExtraction(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      const qBank = await QuestionBank.findById(dirId);
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      let pdfBuffer: Buffer | null = null;

      // If user attached a replacement PDF in request
      if (req.file && req.file.buffer) {
        pdfBuffer = req.file.buffer;
        try {
          const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
          if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
          }
          const savedPdfPath = path.join(uploadsDir, `${qBank._id}.pdf`);
          fs.writeFileSync(savedPdfPath, pdfBuffer);
          qBank.pdfPath = savedPdfPath;
          qBank.originalFileName = req.file.originalname || qBank.originalFileName;
        } catch (saveErr) {
          console.warn('[DirectoryController] Failed to cache replacement PDF:', saveErr);
        }
      } else {
        // Look for cached PDF on disk
        const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
        const candidatePaths = [
          qBank.pdfPath,
          path.join(uploadsDir, `${dirId}.pdf`),
        ].filter(Boolean) as string[];

        for (const p of candidatePaths) {
          if (fs.existsSync(p)) {
            pdfBuffer = fs.readFileSync(p);
            qBank.pdfPath = p;
            break;
          }
        }
      }

      if (!pdfBuffer) {
        res.status(400).json({
          error: 'Original PDF file is not cached on the server. Please upload the PDF again to retry extraction.',
        });
        return;
      }

      // Reset status and enqueue sequentially
      qBank.status = 'queued';
      qBank.progress = 'Queued for AI extraction...';
      qBank.errorMessage = undefined;
      qBank.totalQuestions = 0;
      await qBank.save();

      await extractionQueueService.enqueue(dirId, pdfBuffer);

      res.json({
        message: 'Extraction queued. AI will re-process the document in order.',
        directory: qBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Retry error:', error);
      res.status(500).json({ error: error.message || 'Failed to retry extraction' });
    }
  }

  /**
   * POST /api/directory/:id/cancel
   * Cancels an ongoing AI extraction for a Question Bank.
   */
  public async cancelExtraction(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      const qBank = await QuestionBank.findById(dirId);
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      if (qBank.status !== 'processing' && qBank.status !== 'queued') {
        res.status(400).json({ error: `Cannot cancel: Question Bank is currently in "${qBank.status}" status.` });
        return;
      }

      if (qBank.status === 'queued') {
        extractionQueueService.remove(dirId);
      } else {
        // Signal background service to abort immediately
        pdfExtractorService.cancelExtraction(dirId);
      }

      // Clean up any partial questions saved for this directory
      await BankQuestion.deleteMany({ directoryId: dirId });

      // Clean up temporary cached PDF from disk since extraction was cancelled
      cleanupCachedPdf(dirId, qBank.pdfPath);

      // Update QuestionBank record
      qBank.status = 'cancelled';
      qBank.errorMessage = 'Extraction was cancelled by user.';
      qBank.totalQuestions = 0;
      qBank.progress = undefined;
      qBank.pdfPath = undefined;
      await qBank.save();

      res.json({
        message: 'AI extraction cancelled successfully.',
        directory: qBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Cancel extraction error:', error);
      res.status(500).json({ error: error.message || 'Failed to cancel extraction' });
    }
  }

  /**
   * GET /api/directory/:id/questions
   * Returns questions grouped by chapter, with chapter summary counts.
   */
  public async getDirectoryQuestions(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { chapter, search } = req.query;

      const dirId = Array.isArray(id) ? id[0] : id;
      const directory = await QuestionBank.findById(dirId);
      if (!directory) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      // Aggregate chapter list and counts
      const chapterStats = await BankQuestion.aggregate([
        { $match: { directoryId: new mongoose.Types.ObjectId(dirId) } },
        {
          $group: {
            _id: '$chapter',
            count: { $sum: 1 },
            hasDiagramsCount: {
              $sum: { $cond: [{ $eq: ['$hasDiagram', true] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]);

      const chapters = chapterStats.map(stat => ({
        name: stat._id || 'General',
        count: stat.count,
        hasDiagramsCount: stat.hasDiagramsCount,
      }));

      // Query questions
      const query: any = { directoryId: id };
      if (chapter && typeof chapter === 'string' && chapter !== 'ALL') {
        query.chapter = chapter;
      }
      if (search && typeof search === 'string' && search.trim()) {
        query.questionText = { $regex: search.trim(), $options: 'i' };
      }

      const questions = await BankQuestion.find(query).sort({ questionNumber: 1 });

      res.json({
        directory,
        chapters,
        totalQuestions: directory.totalQuestions,
        questions,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Get questions error:', error);
      res.status(500).json({ error: 'Failed to fetch directory questions' });
    }
  }

  /**
   * PATCH /api/directory/questions/:questionId
   * Edit question text, options, correctOptionIndex, explanation, or diagram.
   */
  public async updateBankQuestion(req: Request, res: Response): Promise<void> {
    try {
      const { questionId } = req.params;
      const {
        questionText,
        options,
        correctOptionIndex,
        explanation,
        chapter,
        hasDiagram,
        diagramUrl,
        removeExtractedTable,
      } = req.body;

      const updateData: any = {};
      if (questionText !== undefined) updateData.questionText = questionText;
      if (removeExtractedTable) {
        const existingQ = await BankQuestion.findById(questionId).select('questionText options');
        if (!existingQ) {
          res.status(404).json({ error: 'Question not found' });
          return;
        }
        updateData.questionText = stripExtractedTableFromQuestionText(existingQ.questionText);
        if (Array.isArray(existingQ.options)) {
          const labels = ['Table A', 'Table B', 'Table C', 'Table D'];
          updateData.options = existingQ.options.map((opt, idx) => {
            if (opt && opt.includes('merit-table-wrap')) {
              const stripped = stripExtractedTableFromQuestionText(opt);
              return stripped || labels[idx] || `Option ${idx + 1}`;
            }
            return opt;
          });
        }
      }
      if (options !== undefined && Array.isArray(options)) {
        if (options.length !== 4) {
          res.status(400).json({ error: 'Exactly 4 options are required' });
          return;
        }
        updateData.options = options;
      }
      if (correctOptionIndex !== undefined) {
        const idx = Number(correctOptionIndex);
        if (idx < -1 || idx > 3) {
          res.status(400).json({ error: 'correctOptionIndex must be between -1 and 3' });
          return;
        }
        updateData.correctOptionIndex = idx;
        updateData.answerSource = idx >= 0 ? 'TEACHER_EDITED' : 'UNSET';
        updateData.aiSuggestedOptionIndex = null;
      }
      if (explanation !== undefined) updateData.explanation = explanation;
      if (chapter !== undefined) updateData.chapter = chapter.trim();
      if (hasDiagram !== undefined) updateData.hasDiagram = Boolean(hasDiagram);
      if (diagramUrl !== undefined) updateData.diagramUrl = diagramUrl;

      const updatedQuestion = await BankQuestion.findByIdAndUpdate(questionId, updateData, { returnDocument: 'after' });

      if (!updatedQuestion) {
        res.status(404).json({ error: 'Question not found' });
        return;
      }

      const audited = await mcqAgenticWorkflow.auditAndUpdateQuestion(updatedQuestion);

      res.json({ question: audited });
    } catch (error: any) {
      console.error('[DirectoryController] Update question error:', error);
      res.status(500).json({ error: 'Failed to update question' });
    }
  }

  /**
   * POST /api/directory/:id/deduplicate
   * Auto-merges exact duplicate questions whose marked answers agree (or where only one copy is answered)
   * and flags conflicting duplicates for manual review.
   */
  public async deduplicateBank(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      const qBank = await QuestionBank.findById(dirId);
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }
      if (qBank.status !== 'ready') {
        res.status(400).json({ error: 'Deduplication can only run when Question Bank extraction is ready.' });
        return;
      }
      if (mcqAgenticWorkflow.isAuditRunning(dirId) || qBank.qaStatus === 'AUDITING') {
        res.status(409).json({ error: 'Please wait for the active QA audit to finish before deduplicating.' });
        return;
      }

      const result = await mcqAgenticWorkflow.resolveDuplicateQuestions(dirId);
      res.json(result);
    } catch (error: any) {
      console.error('[DirectoryController] Deduplicate error:', error);
      res.status(500).json({ error: error.message || 'Failed to merge duplicate questions' });
    }
  }

  /**
   * POST /api/directory/:id/qa-audit
   * Runs the Agentic QA workflow (deterministic KaTeX/symbol check + AI answer verification/repair)
   */
  public async runQaAudit(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;
      const mode: QaAuditMode = req.body?.mode === 'verify_all' ? 'verify_all' : 'issues_only';

      const qBank = await QuestionBank.findById(dirId);
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }
      if (qBank.status !== 'ready') {
        res.status(400).json({ error: 'QA audit can only run when Question Bank extraction is ready.' });
        return;
      }
      if (mcqAgenticWorkflow.isAuditRunning(dirId) || qBank.qaStatus === 'AUDITING') {
        res.json({ message: 'Agentic QA audit is already running.', directory: qBank });
        return;
      }

      qBank.qaStatus = 'AUDITING';
      qBank.qaProgress =
        mode === 'verify_all'
          ? 'Launching full Agentic QA & Answer Verification across all questions...'
          : 'Launching Agentic QA Audit on flagged symbols & missing answers...';
      await qBank.save();

      mcqAgenticWorkflow.auditQuestionBank(dirId, mode).catch((err) => {
        console.error(`[DirectoryController] QA Audit error for ${dirId}:`, err);
      });

      res.json({
        message: 'Agentic QA verification started.',
        directory: qBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Run QA audit error:', error);
      res.status(500).json({ error: 'Failed to start Agentic QA audit' });
    }
  }

  /**
   * POST /api/directory/questions/:questionId/apply-ai-fix
   * Accepts an AI-suggested answer option for a question.
   */
  public async applyAiFix(req: Request, res: Response): Promise<void> {
    try {
      const { questionId } = req.params;
      const q = await BankQuestion.findById(questionId);
      if (!q) {
        res.status(404).json({ error: 'Question not found' });
        return;
      }
      if (
        q.aiSuggestedOptionIndex === null ||
        q.aiSuggestedOptionIndex === undefined ||
        q.aiSuggestedOptionIndex < 0 ||
        q.aiSuggestedOptionIndex > 3
      ) {
        res.status(400).json({ error: 'No AI answer suggestion is pending for this question.' });
        return;
      }

      q.correctOptionIndex = q.aiSuggestedOptionIndex;
      q.answerSource = 'TEACHER_EDITED';
      q.aiSuggestedOptionIndex = null;
      const audited = await mcqAgenticWorkflow.auditAndUpdateQuestion(q);

      res.json({
        message: 'Applied AI-suggested answer key and re-verified question.',
        question: audited,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Apply AI fix error:', error);
      res.status(500).json({ error: 'Failed to apply AI suggestion' });
    }
  }

  /**
   * POST /api/directory/:id/sync-diagrams
   * Accepts a freshly re-uploaded PDF buffer (never reads from disk cache),
   * extracts embedded diagrams, matches them to BankQuestions via Gemini + text similarity,
   * uploads unmodified images to S3, and updates diagramUrl in MongoDB.
   */
  public async syncDiagramsFromPdf(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'Please upload the PDF file to extract diagrams from.' });
        return;
      }

      const qBank = await QuestionBank.findById(dirId);
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      if (qBank.status !== 'ready') {
        res.status(400).json({ error: 'Question Bank must finish extracting questions before syncing diagrams.' });
        return;
      }

      if (pdfDiagramExtractorService.isSyncRunning(dirId) || qBank.diagramSyncStatus === 'PROCESSING') {
        res.status(409).json({ error: 'A diagram sync is already running for this Question Bank.' });
        return;
      }

      const mode = req.body?.mode === 'overwrite' ? 'overwrite' : 'missing_only';
      const minConfidence = req.body?.minConfidence === 'HIGH' ? 'HIGH' : 'MEDIUM';
      const allowUnflagged =
        req.body?.allowUnflagged === undefined
          ? true
          : req.body.allowUnflagged === true || req.body.allowUnflagged === 'true';
      const includeTables =
        req.body?.includeTables === undefined
          ? true
          : req.body.includeTables === true || req.body.includeTables === 'true';

      const rawQuestionNumbers =
        typeof req.body?.questionNumbers === 'string' ? req.body.questionNumbers.trim() : '';
      const targetQuestionNumbers = parseQuestionIndexInput(rawQuestionNumbers);
      if (rawQuestionNumbers && targetQuestionNumbers.length === 0) {
        res.status(400).json({
          error: 'Invalid question number filter. Example: 166 or 12, 18, 25-30',
        });
        return;
      }

      qBank.diagramSyncStatus = 'PROCESSING';
      qBank.diagramSyncProgress =
        targetQuestionNumbers.length > 0
          ? `Preparing PDF to extract diagrams & tables for ${targetQuestionNumbers.length} target question(s)…`
          : 'Preparing uploaded PDF for diagram & table extraction…';
      await qBank.save();

      pdfDiagramExtractorService
        .syncDiagramsAsync(dirId, req.file.buffer, {
          mode,
          minConfidence,
          allowUnflagged,
          includeTables,
          targetQuestionNumbers: targetQuestionNumbers.length > 0 ? targetQuestionNumbers : undefined,
        })
        .catch((err) => {
          console.error(`[DirectoryController] syncDiagrams error for ${dirId}:`, err);
        });

      res.status(202).json({
        message: 'Diagram extraction & matching started from your uploaded PDF.',
        directory: qBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] syncDiagramsFromPdf error:', error);
      res.status(500).json({ error: error.message || 'Failed to start diagram sync' });
    }
  }

  /**
   * POST /api/directory/:id/sync-diagrams/cancel
   */
  public async cancelDiagramSync(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      const cancelled = pdfDiagramExtractorService.cancelSync(dirId);
      const qBank = await QuestionBank.findByIdAndUpdate(
        dirId,
        {
          $set: {
            diagramSyncStatus: 'CANCELLED',
            diagramSyncProgress: cancelled
              ? 'Diagram sync cancelled by user.'
              : 'No active diagram sync found — reset to cancelled.',
          },
        },
        { returnDocument: 'after' }
      );

      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      res.json({
        message: 'Diagram sync cancelled.',
        directory: qBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] cancelDiagramSync error:', error);
      res.status(500).json({ error: 'Failed to cancel diagram sync' });
    }
  }

  /**
   * GET /api/directory/:id/diagram-sync
   */
  public async getDiagramSyncStatus(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const dirId = Array.isArray(id) ? id[0] : id;

      const qBank = await QuestionBank.findById(dirId).select(
        'name diagramSyncStatus diagramSyncProgress diagramSyncSummary totalQuestions'
      );
      if (!qBank) {
        res.status(404).json({ error: 'Question Bank not found' });
        return;
      }

      const [totalFlagged, attachedCount, missingCount] = await Promise.all([
        BankQuestion.countDocuments({ directoryId: dirId, hasDiagram: true }),
        BankQuestion.countDocuments({
          directoryId: dirId,
          diagramUrl: { $exists: true, $nin: [null, ''] },
        }),
        BankQuestion.countDocuments({
          directoryId: dirId,
          hasDiagram: true,
          $or: [{ diagramUrl: { $exists: false } }, { diagramUrl: null }, { diagramUrl: '' }],
        }),
      ]);

      res.json({
        diagramSyncStatus: qBank.diagramSyncStatus || 'IDLE',
        diagramSyncProgress: qBank.diagramSyncProgress,
        diagramSyncSummary: qBank.diagramSyncSummary,
        coverage: {
          totalFlagged,
          attachedCount,
          missingCount,
        },
      });
    } catch (error: any) {
      console.error('[DirectoryController] getDiagramSyncStatus error:', error);
      res.status(500).json({ error: 'Failed to load diagram sync status' });
    }
  }

  /**
   * POST /api/directory/import-to-exam
   * Clones questions from Question Bank directly into an active Exam assessment paper section.
   */
  public async importQuestionsToExam(req: Request, res: Response): Promise<void> {
    try {
      const { examId, subject, questionIds } = req.body;
      const userCpId = (req as any).user?.userId || 'TEACHER';

      if (!examId || !subject || !questionIds || !Array.isArray(questionIds) || questionIds.length === 0) {
        res.status(400).json({ error: 'examId, subject, and questionIds array are required' });
        return;
      }

      const exam = await Exam.findById(examId);
      if (!exam) {
        res.status(404).json({ error: 'Exam not found' });
        return;
      }

      if (exam.status !== 'DRAFT') {
        res.status(400).json({ error: 'Questions can only be added to a DRAFT exam' });
        return;
      }

      // Map subject string if needed (e.g. "Physics" -> "PHYSICS", "Mathematics" -> "MATHS")
      const normalizedSubject = (
        subject === 'Physics' ? 'PHYSICS' :
        subject === 'Chemistry' ? 'CHEMISTRY' :
        (subject === 'Mathematics' || subject === 'Maths') ? 'MATHS' :
        subject === 'Biology' ? 'BIOLOGY' :
        subject
      ) as SubjectType;

      const section = exam.sections.find(s => s.subject === normalizedSubject);
      if (!section) {
        res.status(400).json({ error: `Section ${normalizedSubject} not found in this exam` });
        return;
      }

      if (section.status === 'READY') {
        res.status(400).json({ error: 'Cannot add questions to an already approved section' });
        return;
      }

      // Fetch questions from bank
      const bankQuestions = await BankQuestion.find({
        _id: { $in: questionIds },
      });

      if (!bankQuestions.length) {
        res.status(404).json({ error: 'Selected questions were not found in the Directory' });
        return;
      }

      const defaultMarks = section.defaultMarks || exam.defaultMarks || 4;
      const defaultNegativeMarks = section.defaultNegativeMarks || exam.defaultNegativeMarks || 1;

      // Map 0-3 index to 'A' | 'B' | 'C' | 'D'
      const indexToLetter = (idx: number): 'A' | 'B' | 'C' | 'D' => {
        if (idx === 1) return 'B';
        if (idx === 2) return 'C';
        if (idx === 3) return 'D';
        return 'A'; // default to A if -1 or 0
      };

      const clonedQuestions = bankQuestions.map(bq => {
        const diagramList = bq.diagramUrl ? [bq.diagramUrl] : [];
        return {
          text: bq.questionText,
          options: [
            bq.options[0] || '',
            bq.options[1] || '',
            bq.options[2] || '',
            bq.options[3] || '',
          ] as [string, string, string, string],
          correctAnswer: indexToLetter(bq.correctOptionIndex),
          marks: defaultMarks,
          negativeMarks: defaultNegativeMarks,
          difficulty: 'MEDIUM' as const,
          diagramUrl: bq.diagramUrl || undefined,
          diagramUrls: diagramList,
          enteredBy: userCpId,
        };
      });

      section.questions.push(...(clonedQuestions as any[]));

      if (section.status === 'PENDING') {
        section.status = 'IN_PROGRESS';
      }

      await exam.save();

      res.json({
        message: `${clonedQuestions.length} question(s) successfully imported from Directory into ${normalizedSubject}`,
        importedCount: clonedQuestions.length,
        section,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Import to exam error:', error);
      res.status(500).json({ error: error.message || 'Failed to import questions to exam' });
    }
  }
}

export const directoryController = new DirectoryController();
