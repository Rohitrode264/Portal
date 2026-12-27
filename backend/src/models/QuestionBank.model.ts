import mongoose, { Document, Schema } from 'mongoose';

export type QuestionBankStatus = 'queued' | 'processing' | 'ready' | 'failed' | 'cancelled';
export type QuestionBankCluster = 'PCM' | 'PCB';
export type QuestionBankSubject = 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology';
export type QuestionBankQaStatus = 'IDLE' | 'AUDITING' | 'COMPLETED';
export type QuestionBankDiagramSyncStatus = 'IDLE' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface IDiagramSyncMatchedItem {
  questionId: string;
  questionNumber: number;
  pageNumber: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  diagramUrl: string;
  kind?: 'IMAGE' | 'TABLE';
  tableHtml?: string;
  tableHeaders?: string[];
  tableRows?: string[][];
  reason?: string;
}

export interface IQuestionBankDiagramSyncSummary {
  totalImagesFound: number;
  filteredOutCount: number;
  matchedCount: number;
  uploadedCount: number;
  tablesExtractedCount?: number;
  skippedExistingCount: number;
  unmatchedCount: number;
  missingAfterCount: number;
  targetQuestionNumbers?: number[];
  errorMessage?: string;
  lastSyncedAt?: Date;
  matchedItems?: IDiagramSyncMatchedItem[];
}

export interface IQuestionBankQaSummary {
  totalAudited: number;
  passedCount: number;
  needsReviewCount: number;
  failedCount: number;
  missingAnswerCount: number;
  symbolIssueCount: number;
  aiSolvedCount: number;
  answerMismatchCount: number;
  autoFixedCount: number;
  lastAuditedAt?: Date;
}

export interface IQuestionBank extends Document {
  name: string;
  originalFileName: string;
  className: string;
  clusters: QuestionBankCluster[];
  subject: QuestionBankSubject;
  subcategory?: string;
  totalQuestions: number;
  status: QuestionBankStatus;
  progress?: string;
  errorMessage?: string;
  pdfPath?: string;
  qaStatus?: QuestionBankQaStatus;
  qaProgress?: string;
  qaSummary?: IQuestionBankQaSummary;
  diagramSyncStatus?: QuestionBankDiagramSyncStatus;
  diagramSyncProgress?: string;
  diagramSyncSummary?: IQuestionBankDiagramSyncSummary;
  createdAt: Date;
  updatedAt: Date;
}

const QuestionBankSchema = new Schema<IQuestionBank>(
  {
    name: { type: String, required: true, trim: true },
    originalFileName: { type: String, required: true },
    className: { type: String, required: true },
    clusters: {
      type: [String],
      enum: ['PCM', 'PCB'],
      required: true,
      validate: [(arr: string[]) => arr.length > 0, 'At least one cluster must be selected'],
    },
    subject: {
      type: String,
      enum: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
      required: true,
    },
    subcategory: {
      type: String,
      trim: true,
    },
    totalQuestions: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['queued', 'processing', 'ready', 'failed', 'cancelled'],
      default: 'processing',
    },
    progress: { type: String },
    errorMessage: { type: String },
    pdfPath: { type: String },
    qaStatus: {
      type: String,
      enum: ['IDLE', 'AUDITING', 'COMPLETED'],
      default: 'IDLE',
    },
    qaProgress: { type: String },
    qaSummary: {
      type: {
        totalAudited: { type: Number, default: 0 },
        passedCount: { type: Number, default: 0 },
        needsReviewCount: { type: Number, default: 0 },
        failedCount: { type: Number, default: 0 },
        missingAnswerCount: { type: Number, default: 0 },
        symbolIssueCount: { type: Number, default: 0 },
        aiSolvedCount: { type: Number, default: 0 },
        answerMismatchCount: { type: Number, default: 0 },
        autoFixedCount: { type: Number, default: 0 },
        lastAuditedAt: { type: Date },
      },
      _id: false,
      default: undefined,
    },
    diagramSyncStatus: {
      type: String,
      enum: ['IDLE', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      default: 'IDLE',
    },
    diagramSyncProgress: { type: String },
    diagramSyncSummary: {
      type: {
        totalImagesFound: { type: Number, default: 0 },
        filteredOutCount: { type: Number, default: 0 },
        matchedCount: { type: Number, default: 0 },
        uploadedCount: { type: Number, default: 0 },
        tablesExtractedCount: { type: Number, default: 0 },
        skippedExistingCount: { type: Number, default: 0 },
        unmatchedCount: { type: Number, default: 0 },
        missingAfterCount: { type: Number, default: 0 },
        targetQuestionNumbers: { type: [Number], default: undefined },
        errorMessage: { type: String },
        lastSyncedAt: { type: Date },
        matchedItems: {
          type: [
            {
              questionId: { type: String, required: true },
              questionNumber: { type: Number, required: true },
              pageNumber: { type: Number, required: true },
              confidence: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], required: true },
              diagramUrl: { type: String, default: '' },
              kind: { type: String, enum: ['IMAGE', 'TABLE'], default: 'IMAGE' },
              tableHtml: { type: String },
              tableHeaders: { type: [String], default: undefined },
              tableRows: { type: [[String]], default: undefined },
              reason: { type: String },
            },
          ],
          default: [],
          _id: false,
        },
      },
      _id: false,
      default: undefined,
    },
  },
  { timestamps: true, collection: 'portal_question_banks' }
);

export const QuestionBank = mongoose.model<IQuestionBank>('QuestionBank', QuestionBankSchema);

