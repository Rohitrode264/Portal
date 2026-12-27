import fs from 'fs';
import path from 'path';
import { QuestionBank } from '../models/QuestionBank.model';
import { cleanupCachedPdf, pdfExtractorService } from './pdfExtractor.service';

interface QueuedExtractionJob {
  directoryId: string;
  pdfBuffer?: Buffer;
}

class ExtractionQueueService {
  private queue: QueuedExtractionJob[] = [];
  private activeDirectoryId: string | null = null;
  private isProcessing = false;

  /**
   * Adds a Question Bank PDF extraction job to the FIFO queue.
   * Ensures only one PDF is processed by AI at a time.
   */
  public async enqueue(directoryId: string, pdfBuffer?: Buffer): Promise<number> {
    if (this.activeDirectoryId === directoryId) {
      return 0;
    }

    const existingIdx = this.queue.findIndex((j) => j.directoryId === directoryId);
    if (existingIdx !== -1) {
      if (pdfBuffer) this.queue[existingIdx].pdfBuffer = pdfBuffer;
      return existingIdx + 1;
    }

    this.queue.push({ directoryId, pdfBuffer });
    const position = this.queue.length;

    await this.refreshQueuedProgressLabels();
    void this.processNext();

    return position;
  }

  /**
   * Removes a pending job from the queue (e.g. when cancelled before starting).
   */
  public remove(directoryId: string): void {
    this.queue = this.queue.filter((j) => j.directoryId !== directoryId);
    void this.refreshQueuedProgressLabels();
  }

  public isQueuedOrActive(directoryId: string): boolean {
    return (
      this.activeDirectoryId === directoryId ||
      this.queue.some((j) => j.directoryId === directoryId)
    );
  }

  private async refreshQueuedProgressLabels(): Promise<void> {
    try {
      await Promise.all(
        this.queue.map((job, idx) =>
          QuestionBank.updateOne(
            { _id: job.directoryId, status: 'queued' },
            {
              $set: {
                progress: `Queued (#${idx + 1} in line)...`,
              },
            }
          )
        )
      );
    } catch (err) {
      console.warn('[ExtractionQueue] Failed to update queue position labels:', err);
    }
  }

  private resolvePdfBuffer(directoryId: string, savedPath?: string, memoryBuffer?: Buffer): Buffer | null {
    if (memoryBuffer && memoryBuffer.length > 0) {
      return memoryBuffer;
    }

    const uploadsDir = path.join(process.cwd(), 'uploads', 'question_banks');
    const candidates = [savedPath, path.join(uploadsDir, `${directoryId}.pdf`)].filter(Boolean) as string[];

    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath);
      }
    }

    return null;
  }

  private async processNext(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!;
        const { directoryId } = job;
        this.activeDirectoryId = directoryId;

        await this.refreshQueuedProgressLabels();

        try {
          const qBank = await QuestionBank.findById(directoryId);
          if (!qBank || qBank.status === 'cancelled') {
            if (qBank?.status === 'cancelled') {
              cleanupCachedPdf(directoryId, qBank.pdfPath);
            }
            continue;
          }

          const pdfBuffer = this.resolvePdfBuffer(directoryId, qBank.pdfPath, job.pdfBuffer);
          if (!pdfBuffer) {
            await QuestionBank.findByIdAndUpdate(directoryId, {
              status: 'failed',
              progress: undefined,
              errorMessage: 'Original PDF file could not be found on disk for queued extraction.',
            });
            continue;
          }

          await QuestionBank.findByIdAndUpdate(directoryId, {
            status: 'processing',
            progress: 'Starting AI extraction...',
            errorMessage: undefined,
          });

          await pdfExtractorService.extractQuestionsAsync(directoryId, pdfBuffer);
        } catch (err: any) {
          console.error(`[ExtractionQueue] Error processing bank ${directoryId}:`, err);
        } finally {
          this.activeDirectoryId = null;
        }
      }
    } finally {
      this.isProcessing = false;
      this.activeDirectoryId = null;
    }
  }
}

export const extractionQueueService = new ExtractionQueueService();
