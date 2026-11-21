import mongoose, { Document, Schema, Types } from 'mongoose';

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
  },
  { timestamps: true, collection: 'portal_bank_questions' }
);

// Compound index for fast chapter and directory queries
BankQuestionSchema.index({ directoryId: 1, chapter: 1 });
BankQuestionSchema.index({ subject: 1, className: 1, chapter: 1 });

export const BankQuestion = mongoose.model<IBankQuestion>('BankQuestion', BankQuestionSchema);

