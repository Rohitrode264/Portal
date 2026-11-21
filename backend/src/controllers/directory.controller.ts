import { Request, Response } from 'express';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import { QuestionBank, QuestionBankCluster, QuestionBankSubject } from '../models/QuestionBank.model';
import { BankQuestion } from '../models/BankQuestion.model';
import { Exam, SubjectType } from '../models/Exam.model';
import { pdfExtractorService } from '../services/pdfExtractor.service';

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

  /**
   * POST /api/directory/upload
   * Handles PDF upload, creates QuestionBank record, triggers async extraction.
   */
  public async uploadQuestionBank(req: Request, res: Response): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF file' });
        return;
      }

      const { name, className, subject } = req.body;
      let rawClusters = req.body.clusters;

      if (!className) {
        res.status(400).json({ error: 'Class is required (e.g., Class 11, Class 12)' });
        return;
      }

      if (!subject) {
        res.status(400).json({ error: 'Subject is required' });
        return;
      }

      // Parse clusters (can be array, JSON string, or single string)
      let clusters: QuestionBankCluster[] = [];
      if (Array.isArray(rawClusters)) {
        clusters = rawClusters as QuestionBankCluster[];
      } else if (typeof rawClusters === 'string') {
        try {
          const parsed = JSON.parse(rawClusters);
          clusters = Array.isArray(parsed) ? parsed : [rawClusters as QuestionBankCluster];
        } catch {
          clusters = rawClusters.split(',').map(c => c.trim()) as QuestionBankCluster[];
        }
      }

      if (!clusters.length) {
        clusters = ['PCM'];
      }

      // MHT-CET syllabus for Physics and Chemistry is identical for both PCM and PCB groups.
      // Automatically assign both clusters so questions are universally available for both exams.
      if (subject === 'Physics' || subject === 'Chemistry') {
        if (!clusters.includes('PCM')) clusters.push('PCM');
        if (!clusters.includes('PCB')) clusters.push('PCB');
      }

      const originalFileName = req.file.originalname || 'document.pdf';
      const directoryName = (name && name.trim()) ? name.trim() : this.generateDefaultName(originalFileName, className, subject);

      // Create QuestionBank record
      const questionBank = new QuestionBank({
        name: directoryName,
        originalFileName,
        className,
        clusters,
        subject: subject as QuestionBankSubject,
        totalQuestions: 0,
        status: 'processing',
        progress: 'Preparing PDF chunks for AI extraction...',
      });

      await questionBank.save();

      // Persist PDF file to disk so retries can re-run without re-uploading
      try {
        const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        const savedPdfPath = path.join(uploadsDir, `${questionBank._id}.pdf`);
        fs.writeFileSync(savedPdfPath, req.file.buffer);
        questionBank.pdfPath = savedPdfPath;
        await questionBank.save();
      } catch (saveErr) {
        console.warn('[DirectoryController] Failed to cache PDF on disk:', saveErr);
      }

      // Trigger asynchronous PDF extraction
      pdfExtractorService.extractQuestionsAsync(questionBank._id.toString(), req.file.buffer).catch(err => {
        console.error(`[DirectoryController] Async extraction error for bank ${questionBank._id}:`, err);
      });

      res.status(201).json({
        message: 'Question Bank upload received. PDF extraction is processing in the background.',
        directory: questionBank,
      });
    } catch (error: any) {
      console.error('[DirectoryController] Upload error:', error);
      res.status(500).json({ error: error.message || 'Failed to upload Question Bank' });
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

      const directories = await QuestionBank.find(filter).sort({ createdAt: -1 });

      res.json({ directories });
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
      const { name, className, clusters, subject } = req.body;

      const updateData: any = {};
      if (name && typeof name === 'string' && name.trim()) {
        updateData.name = name.trim();
      }
      if (className) updateData.className = className;
      if (clusters && Array.isArray(clusters)) updateData.clusters = clusters;
      if (subject) updateData.subject = subject;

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

      const updated = await QuestionBank.findByIdAndUpdate(id, updateData, { new: true });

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

      // Reset status and clear old error
      qBank.status = 'processing';
      qBank.progress = 'Restarting AI extraction...';
      qBank.errorMessage = undefined;
      qBank.totalQuestions = 0;
      await qBank.save();

      // Trigger asynchronous PDF extraction
      pdfExtractorService.extractQuestionsAsync(dirId, pdfBuffer).catch(err => {
        console.error(`[DirectoryController] Async retry extraction error for bank ${dirId}:`, err);
      });

      res.json({
        message: 'Extraction restarted. AI is re-processing the document.',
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

      if (qBank.status !== 'processing') {
        res.status(400).json({ error: `Cannot cancel: Question Bank is currently in "${qBank.status}" status.` });
        return;
      }

      // Signal background service to abort immediately
      pdfExtractorService.cancelExtraction(dirId);

      // Clean up any partial questions saved for this directory
      await BankQuestion.deleteMany({ directoryId: dirId });

      // Update QuestionBank record
      qBank.status = 'cancelled';
      qBank.errorMessage = 'Extraction was cancelled by user.';
      qBank.totalQuestions = 0;
      qBank.progress = undefined;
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
      } = req.body;

      const updateData: any = {};
      if (questionText !== undefined) updateData.questionText = questionText;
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
      }
      if (explanation !== undefined) updateData.explanation = explanation;
      if (chapter !== undefined) updateData.chapter = chapter.trim();
      if (hasDiagram !== undefined) updateData.hasDiagram = Boolean(hasDiagram);
      if (diagramUrl !== undefined) updateData.diagramUrl = diagramUrl;

      const updatedQuestion = await BankQuestion.findByIdAndUpdate(questionId, updateData, { new: true });

      if (!updatedQuestion) {
        res.status(404).json({ error: 'Question not found' });
        return;
      }

      res.json({ question: updatedQuestion });
    } catch (error: any) {
      console.error('[DirectoryController] Update question error:', error);
      res.status(500).json({ error: 'Failed to update question' });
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
