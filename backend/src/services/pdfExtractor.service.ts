import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { QuestionBank } from '../models/QuestionBank.model';
import { BankQuestion } from '../models/BankQuestion.model';
import { mcqAgenticWorkflow } from './mcqAgenticWorkflow.service';

/**
 * Deletes the temporary cached PDF from uploads/question_banks once extraction
 * succeeds or is cancelled (kept only while queued, processing, or failed for Retry).
 */
export function cleanupCachedPdf(directoryId: string, savedPath?: string): void {
  const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
  const candidates = Array.from(
    new Set([savedPath, path.join(uploadsDir, `${directoryId}.pdf`)].filter(Boolean) as string[])
  );
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (err) {
      console.warn(`[PdfExtractor] Failed to remove cached PDF ${filePath}:`, err);
    }
  }
}

interface ExtractedQuestionRaw {
  questionNumber: number;
  subject: string;
  chapter: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  hasDiagram: boolean;
}

interface StandaloneKeyRaw {
  questionNumber: number;
  correctOptionIndex: number;
}

export class PdfExtractorService {
  // Map of active AbortControllers keyed by directoryId for real-time cancellation
  private activeControllers = new Map<string, AbortController>();

  /**
   * Cancel an ongoing extraction for a given directory ID.
   * Immediately aborts any in-flight chunk request and stops further processing.
   */
  public cancelExtraction(directoryId: string): boolean {
    const controller = this.activeControllers.get(directoryId);
    if (controller) {
      console.log(`[PdfExtractor] User requested cancellation for Directory: ${directoryId}`);
      controller.abort();
      this.activeControllers.delete(directoryId);
      return true;
    }
    return false;
  }

  private getApiKey(): string {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      console.warn('GEMINI_API_KEY is not defined in environment variables.');
    }
    return (key || '').trim();
  }

  private cleanOptionText(text: string): string {
    if (!text) return '';
    return text.replace(/^\s*(?:\([A-Da-d1-4]\)|[A-Da-d1-4][\.\)]\s*)\s*/, '').trim();
  }

  private normalizeAnswerIndex(val: any): number {
    if (typeof val === 'number' && val >= -1 && val <= 3) return val;
    if (typeof val === 'string') {
      const upper = val.trim().toUpperCase();
      if (upper === 'A' || upper === '0') return 0;
      if (upper === 'B' || upper === '1') return 1;
      if (upper === 'C' || upper === '2') return 2;
      if (upper === 'D' || upper === '3') return 3;
    }
    return -1;
  }

  /**
   * Helper that executes Gemini request with automatic retries, backoff for 503/429 spikes,
   * request timeout protection, cancellation signal support, and automatic fallback to alternative active models.
   */
  private async executeGenerateWithRetry(
    ai: any,
    candidateModels: string[],
    chunkBase64: string,
    promptText: string,
    responseSchema: any,
    chunkIdx: number,
    totalChunks: number,
    abortSignal?: AbortSignal
  ): Promise<string> {
    let lastError: any = null;
    const timeoutMs = 60000; // 60-second strict timeout per request attempt

    for (const model of candidateModels) {
      if (abortSignal?.aborted) {
        throw new Error('EXTRACTION_CANCELLED');
      }

      const maxRetries = 2;
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        if (abortSignal?.aborted) {
          throw new Error('EXTRACTION_CANCELLED');
        }

        let timer: NodeJS.Timeout | null = null;
        let abortHandler: (() => void) | null = null;

        try {
          console.log(`[PdfExtractor] Chunk ${chunkIdx + 1}/${totalChunks}: Invoking ${model} (attempt ${attempt}/${maxRetries})...`);

          const generatePromise = ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: 'application/pdf',
                      data: chunkBase64,
                    },
                  },
                  {
                    text: promptText,
                  },
                ],
              },
            ],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema,
            },
          });

          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error(`Model "${model}" request timed out after ${timeoutMs / 1000}s`));
            }, timeoutMs);
          });

          const cancelPromise = new Promise<never>((_, reject) => {
            if (abortSignal) {
              if (abortSignal.aborted) {
                reject(new Error('EXTRACTION_CANCELLED'));
              } else {
                abortHandler = () => reject(new Error('EXTRACTION_CANCELLED'));
                abortSignal.addEventListener('abort', abortHandler, { once: true });
              }
            }
          });

          const response: any = await Promise.race([generatePromise, timeoutPromise, cancelPromise]);
          if (timer) clearTimeout(timer);
          if (abortHandler && abortSignal) abortSignal.removeEventListener('abort', abortHandler);

          return response?.text || '{}';
        } catch (err: any) {
          if (timer) clearTimeout(timer);
          if (abortHandler && abortSignal) abortSignal.removeEventListener('abort', abortHandler);

          if (err?.message === 'EXTRACTION_CANCELLED' || abortSignal?.aborted) {
            throw new Error('EXTRACTION_CANCELLED');
          }

          lastError = err;
          const errMsg = err?.message || String(err);
          const status = err?.status || err?.code || (err?.error && err.error.code);

          const is503OrDemand =
            errMsg.includes('503') ||
            errMsg.includes('high demand') ||
            status === 503 ||
            status === 'UNAVAILABLE';

          const is429OrRateLimit =
            errMsg.includes('429') ||
            errMsg.includes('RESOURCE_EXHAUSTED') ||
            status === 429;

          const is404NotFound =
            errMsg.includes('404') ||
            errMsg.includes('NOT_FOUND') ||
            status === 404;

          const isTimeout = errMsg.includes('timed out');

          // If model is deprecated or not available in this tier (404), skip retrying it and switch to next model immediately
          if (is404NotFound) {
            console.warn(`[PdfExtractor] Model "${model}" is not available (404). Skipping immediately to next model...`);
            break;
          }

          // If timeout, skip further retries with this hanging model and fall back to next model immediately
          if (isTimeout) {
            console.warn(`[PdfExtractor] Model "${model}" timed out after ${timeoutMs / 1000}s. Switching to fallback model...`);
            break;
          }

          // If high demand (503) or rate limit (429), back off and retry the same model
          if (is503OrDemand || is429OrRateLimit) {
            const waitMs = 3000 * attempt;
            console.warn(
              `[PdfExtractor] Model "${model}" reported high demand / rate limit (503/429). Retrying in ${waitMs}ms (attempt ${attempt}/${maxRetries})...`
            );
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }

          // For any other error on this model, break and try the next candidate model
          console.warn(`[PdfExtractor] Model "${model}" error: ${errMsg}. Trying alternative fallback model...`);
          break;
        }
      }
    }

    throw lastError || new Error('All AI models failed to process chunk.');
  }

  /**
   * Main asynchronous entrypoint to extract questions from an uploaded PDF.
   * Runs in the background and updates the QuestionBank status and BankQuestion records.
   */
  public async extractQuestionsAsync(directoryId: string, pdfBuffer: Buffer): Promise<void> {
    console.log(`[PdfExtractor] Starting extraction for Directory: ${directoryId}`);
    const controller = new AbortController();
    this.activeControllers.set(directoryId, controller);
    const signal = controller.signal;

    try {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured on the server. Please add it to your environment.');
      }

      if (signal.aborted) throw new Error('EXTRACTION_CANCELLED');

      const qBank = await QuestionBank.findById(directoryId);
      if (!qBank) {
        console.error(`[PdfExtractor] QuestionBank ${directoryId} not found`);
        return;
      }

      // 1. Load source PDF
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      const totalPages = pdfDoc.getPageCount();
      console.log(`[PdfExtractor] Loaded PDF "${qBank.originalFileName}" with ${totalPages} pages.`);

      const pagesPerChunk = 12;
      const totalChunks = Math.ceil(totalPages / pagesPerChunk);
      const delayMs = parseInt(process.env.GEMINI_RATE_LIMIT_DELAY_MS || '5000', 10);

      const { GoogleGenAI, Type } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      // Active candidate models in order of priority (verified working models)
      const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      const candidateModels = Array.from(
        new Set([
          primaryModel,
          'gemini-3.5-flash-lite',
          'gemini-3.5-flash',
          'gemini-3.1-flash-lite',
        ])
      );

      const allExtractedQuestions: ExtractedQuestionRaw[] = [];
      const globalAnswerKeyMap = new Map<number, number>();

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            description: 'List of MCQs found on these pages',
            items: {
              type: Type.OBJECT,
              properties: {
                questionNumber: { type: Type.INTEGER },
                subject: { type: Type.STRING },
                chapter: { type: Type.STRING },
                questionText: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctOptionIndex: {
                  type: Type.INTEGER,
                  description: '0 for A, 1 for B, 2 for C, 3 for D; or -1 if answer key not in this chunk',
                },
                explanation: { type: Type.STRING },
                hasDiagram: { type: Type.BOOLEAN },
              },
              required: [
                'questionNumber',
                'subject',
                'chapter',
                'questionText',
                'options',
                'correctOptionIndex',
                'explanation',
                'hasDiagram',
              ],
            },
          },
          standaloneAnswerKeys: {
            type: Type.ARRAY,
            description: 'Standalone Answer Key table/list if present on these pages',
            items: {
              type: Type.OBJECT,
              properties: {
                questionNumber: { type: Type.INTEGER },
                correctOptionIndex: { type: Type.INTEGER },
              },
              required: ['questionNumber', 'correctOptionIndex'],
            },
          },
        },
        required: ['questions'],
      };

      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
        const startPage = chunkIdx * pagesPerChunk;
        const endPage = Math.min(startPage + pagesPerChunk, totalPages);
        const pageIndices: number[] = [];
        for (let p = startPage; p < endPage; p++) {
          pageIndices.push(p);
        }

        const progressMessage = `Extracting chunk ${chunkIdx + 1} of ${totalChunks} (pages ${startPage + 1}-${endPage})...`;
        console.log(`[PdfExtractor] ${progressMessage}`);
        await QuestionBank.findByIdAndUpdate(directoryId, { progress: progressMessage });

        // Slice pages into chunk PDF
        const chunkPdf = await PDFDocument.create();
        const copiedPages = await chunkPdf.copyPages(pdfDoc, pageIndices);
        copiedPages.forEach((page) => chunkPdf.addPage(page));
        const chunkPdfBytes = await chunkPdf.save();
        const chunkBase64 = Buffer.from(chunkPdfBytes).toString('base64');

        const promptText = `You are an expert MHT-CET (Maharashtra State Board) question bank extraction specialist.
Analyze the attached PDF pages (pages ${startPage + 1} to ${endPage} of the document).
Extract all Multiple Choice Questions (MCQs), their options, answer keys, and explanations.

METADATA CONTEXT:
- Target Subject: ${qBank.subject}
- Class: ${qBank.className}
- Clusters: ${qBank.clusters.join(', ')}

EXTRACTION RULES:
1. DETECT CHAPTER: Identify and set the official Maharashtra State Board / MHT-CET chapter name for every question (e.g. "Rotational Dynamics", "Superposition of Waves", "Thermodynamics", "Chemical Kinetics", "Trigonometric Functions", etc.). Do not leave chapter empty.
2. LATEX FORMATTING: Wrap all mathematical expressions, powers, dimensions (e.g. $[M^1 L^2 T^{-2}]$), formulas, and chemical equations (e.g. $H_2SO_4$) in single-dollar LaTeX ($...$).
3. CLEAN OPTIONS: Strip prefixes like (A), (B), (C), (D), 1., 2., a), etc. Each question MUST have exactly 4 options.
4. ANSWER KEYS:
   - Match correctOptionIndex: 0 for A, 1 for B, 2 for C, 3 for D.
   - If an answer key or solution is given in this chunk, set correctOptionIndex accordingly.
   - If an Answer Key table/grid is printed in this chunk (especially on chapter/book summary pages), extract every question-answer pair into standaloneAnswerKeys.
   - If no answer key is found for a question in this chunk, set correctOptionIndex: -1.
5. DIAGRAMS: Set hasDiagram: true if the question refers to or displays an accompanying figure, graph, circuit, ray diagram, structural formula, or table illustrated in the PDF.
6. EXPLANATION: Include the hint or step-by-step solution if printed in the PDF; otherwise provide an empty string.`;

        if (signal.aborted) {
          throw new Error('EXTRACTION_CANCELLED');
        }

        // Execute generation with automatic retry, model fallback, and cancellation support
        const rawResponseText = await this.executeGenerateWithRetry(
          ai,
          candidateModels,
          chunkBase64,
          promptText,
          responseSchema,
          chunkIdx,
          totalChunks,
          signal
        );

        if (signal.aborted) {
          throw new Error('EXTRACTION_CANCELLED');
        }

        // Parse JSON output
        let parsed: { questions?: ExtractedQuestionRaw[]; standaloneAnswerKeys?: StandaloneKeyRaw[] } = {};
        try {
          const cleanedJson = rawResponseText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
          parsed = JSON.parse(cleanedJson);
        } catch (jsonErr) {
          console.error(`[PdfExtractor] Failed to parse JSON for chunk ${chunkIdx + 1}:`, rawResponseText.slice(0, 300));
        }

        // Collect questions
        if (parsed.questions && Array.isArray(parsed.questions)) {
          console.log(`[PdfExtractor] Chunk ${chunkIdx + 1}: Extracted ${parsed.questions.length} questions`);
          for (const q of parsed.questions) {
            allExtractedQuestions.push(q);
            if (q.correctOptionIndex !== undefined && q.correctOptionIndex >= 0) {
              globalAnswerKeyMap.set(q.questionNumber, this.normalizeAnswerIndex(q.correctOptionIndex));
            }
          }
        }

        // Collect standalone answer keys
        if (parsed.standaloneAnswerKeys && Array.isArray(parsed.standaloneAnswerKeys)) {
          console.log(`[PdfExtractor] Chunk ${chunkIdx + 1}: Extracted ${parsed.standaloneAnswerKeys.length} answer keys from table`);
          for (const keyPair of parsed.standaloneAnswerKeys) {
            const normalized = this.normalizeAnswerIndex(keyPair.correctOptionIndex);
            if (normalized >= 0) {
              globalAnswerKeyMap.set(keyPair.questionNumber, normalized);
            }
          }
        }

        // Rate limit delay between chunks (only if more chunks remain)
        if (chunkIdx < totalChunks - 1 && delayMs > 0) {
          console.log(`[PdfExtractor] Rate limit pause: waiting ${delayMs}ms before chunk ${chunkIdx + 2}...`);
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, delayMs);
            if (signal.aborted) {
              clearTimeout(timer);
              reject(new Error('EXTRACTION_CANCELLED'));
            } else {
              signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  reject(new Error('EXTRACTION_CANCELLED'));
                },
                { once: true }
              );
            }
          });
        }
      }

      if (signal.aborted) {
        throw new Error('EXTRACTION_CANCELLED');
      }

      // Cross-chunk Answer Key Resolution
      console.log(`[PdfExtractor] Total questions extracted: ${allExtractedQuestions.length}. Resolving cross-chunk answer keys...`);
      let resolvedCount = 0;
      for (const q of allExtractedQuestions) {
        if ((q.correctOptionIndex === undefined || q.correctOptionIndex < 0) && globalAnswerKeyMap.has(q.questionNumber)) {
          q.correctOptionIndex = globalAnswerKeyMap.get(q.questionNumber)!;
          resolvedCount++;
        }
      }
      if (resolvedCount > 0) {
        console.log(`[PdfExtractor] Resolved ${resolvedCount} question answers from standalone answer key tables.`);
      }

      // Deduplicate questions by questionNumber if any overlap occurred
      const seenNumbers = new Set<number>();
      const finalQuestions: ExtractedQuestionRaw[] = [];
      for (const q of allExtractedQuestions) {
        const qNum = q.questionNumber || finalQuestions.length + 1;
        if (!seenNumbers.has(qNum)) {
          seenNumbers.add(qNum);
          finalQuestions.push({
            ...q,
            questionNumber: qNum,
          });
        }
      }

      // Clear any previous bank questions for this directory
      await BankQuestion.deleteMany({ directoryId: qBank._id });

      // Save to MongoDB
      const docsToInsert = finalQuestions.map((q, idx) => {
        const cleanedOpts = (q.options || []).map((opt) => this.cleanOptionText(opt));
        while (cleanedOpts.length < 4) {
          cleanedOpts.push('');
        }

        return {
          directoryId: qBank._id,
          questionNumber: q.questionNumber || idx + 1,
          className: qBank.className,
          clusters: qBank.clusters,
          subject: q.subject || qBank.subject,
          chapter: (q.chapter || 'General').trim(),
          questionText: (q.questionText || '').trim(),
          options: cleanedOpts.slice(0, 4),
          correctOptionIndex: this.normalizeAnswerIndex(q.correctOptionIndex),
          explanation: (q.explanation || '').trim(),
          hasDiagram: Boolean(q.hasDiagram),
          diagramUrl: undefined,
        };
      });

      if (docsToInsert.length > 0) {
        await BankQuestion.insertMany(docsToInsert);
      }

      if (signal.aborted) {
        throw new Error('EXTRACTION_CANCELLED');
      }

      await QuestionBank.findByIdAndUpdate(qBank._id, {
        $set: {
          totalQuestions: docsToInsert.length,
          status: 'ready',
          qaStatus: docsToInsert.length > 0 ? 'AUDITING' : 'COMPLETED',
          ...(docsToInsert.length > 0
            ? { qaProgress: 'Starting automated Agentic QA verification...' }
            : {}),
        },
        $unset: {
          progress: 1,
          errorMessage: 1,
          pdfPath: 1,
        },
      });

      cleanupCachedPdf(directoryId, qBank.pdfPath);

      console.log(`[PdfExtractor] Extraction complete for Directory ${directoryId}: ${docsToInsert.length} questions saved as ready (cached PDF removed).`);

      // Stage 2 Workflow: Automatically run Agentic QA & Symbol/Answer verification
      if (docsToInsert.length > 0) {
        mcqAgenticWorkflow.auditQuestionBank(directoryId, 'issues_only').catch((qaErr) => {
          console.error(`[PdfExtractor] Post-extraction QA audit error for ${directoryId}:`, qaErr);
        });
      }
    } catch (err: any) {
      if (err?.message === 'EXTRACTION_CANCELLED' || signal.aborted) {
        console.log(`[PdfExtractor] Extraction cancelled for Directory ${directoryId}. Cleaning up partial questions.`);
        await BankQuestion.deleteMany({ directoryId });
        await QuestionBank.findByIdAndUpdate(directoryId, {
          $set: {
            status: 'cancelled',
            errorMessage: 'Extraction was cancelled by user.',
            totalQuestions: 0,
          },
          $unset: {
            progress: 1,
            pdfPath: 1,
          },
        });
        cleanupCachedPdf(directoryId);
        return;
      }

      console.error(`[PdfExtractor] Extraction failed for Directory ${directoryId}:`, err);
      const friendlyMessage =
        err?.message?.includes('503') || err?.message?.includes('high demand')
          ? 'Gemini servers are currently experiencing temporary high demand spikes. Please click "Retry Extraction".'
          : err?.message?.includes('timed out')
          ? 'AI extraction timed out. Please click "Retry Extraction" to resume.'
          : err.message || 'PDF extraction process encountered an error';

      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          status: 'failed',
          errorMessage: friendlyMessage,
        },
        $unset: {
          progress: 1,
        },
      });
    } finally {
      this.activeControllers.delete(directoryId);
    }
  }
}

export const pdfExtractorService = new PdfExtractorService();
