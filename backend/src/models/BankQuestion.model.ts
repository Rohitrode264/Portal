import mongoose, { Document, Schema, Types } from 'mongoose';

export type BankQuestionQaStatus = 'UNCHECKED' | 'PASSED' | 'NEEDS_REVIEW' | 'FAILED';
export type BankQuestionAnswerSource = 'PDF_KEY' | 'AI_SOLVED' | 'TEACHER_EDITED' | 'UNSET';
export type QaIssueSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface IQaIssue {
  code: string;
  severity: QaIssueSeverity;
  field: 'questionText' | 'options' | 'correctOptionIndex' | 'explanation' | 'chapter' | 'diagram' | 'general';
  message: string;
  autoFixed?: boolean;
}

export interface IBankQuestion extends Document {
  directoryId: Types.ObjectId;
  questionNumber: number;
  className: string;
  clusters: string[];
  subject: string;
  chapter: string;
  questionText: string;
  options: [string, string, string, string] | string[];
  correctOptionIndex: number; // 0-3, or -1 if answer key wasn't in PDF
  explanation: string;
  hasDiagram: boolean;
  diagramUrl?: string;
  qaStatus?: BankQuestionQaStatus;
  qaScore?: number;
  qaIssues?: IQaIssue[];
  answerSource?: BankQuestionAnswerSource;
  aiSuggestedOptionIndex?: number | null;
  aiVerificationNote?: string;
  qaCheckedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const BankQuestionSchema = new Schema<IBankQuestion>(
  {
    directoryId: {
      type: Schema.Types.ObjectId,
      ref: 'QuestionBank',
      required: true,
      index: true,
    },
    questionNumber: {
      type: Number,
      required: true,
    },
    className: {
      type: String,
      required: true,
      index: true,
    },
    clusters: {
      type: [String],
      required: true,
    },
    subject: {
      type: String,
      required: true,
      index: true,
    },
    chapter: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    questionText: {
      type: String,
      required: true,
      trim: true,
    },
    options: {
      type: [String],
      required: true,
      validate: [(arr: string[]) => arr.length === 4, 'Exactly 4 options required'],
    },
    correctOptionIndex: {
      type: Number,
      required: true,
      default: -1,
      min: -1,
      max: 3,
    },
    explanation: {
      type: String,
      default: '',
    },
    hasDiagram: {
      type: Boolean,
      default: false,
    },
    diagramUrl: {
      type: String,
      trim: true,
    },
    qaStatus: {
      type: String,
      enum: ['UNCHECKED', 'PASSED', 'NEEDS_REVIEW', 'FAILED'],
      default: 'UNCHECKED',
      index: true,
    },
    qaScore: {
      type: Number,
      default: 100,
    },
    qaIssues: {
      type: [
        {
          code: { type: String, required: true },
          severity: { type: String, enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], required: true },
          field: { type: String, required: true },
          message: { type: String, required: true },
          autoFixed: { type: Boolean, default: false },
        },
      ],
      default: [],
      _id: false,
    },
    answerSource: {
      type: String,
      enum: ['PDF_KEY', 'AI_SOLVED', 'TEACHER_EDITED', 'UNSET'],
      default: 'UNSET',
    },
    aiSuggestedOptionIndex: {
      type: Number,
      default: null,
      min: -1,
      max: 3,
    },
    aiVerificationNote: {
      type: String,
      default: '',
    },
    qaCheckedAt: {
      type: Date,
    },
  },
  { timestamps: true, collection: 'portal_bank_questions' }
);

// Compound index for fast chapter and directory queries
BankQuestionSchema.index({ directoryId: 1, chapter: 1 });
BankQuestionSchema.index({ subject: 1, className: 1, chapter: 1 });

export const BankQuestion = mongoose.model<IBankQuestion>('BankQuestion', BankQuestionSchema);

