import mongoose, { Document, Schema } from 'mongoose';

export type QuestionBankStatus = 'processing' | 'ready' | 'failed' | 'cancelled';
export type QuestionBankCluster = 'PCM' | 'PCB';
export type QuestionBankSubject = 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology';

export interface IQuestionBank extends Document {
  name: string;
  originalFileName: string;
  className: string;
  clusters: QuestionBankCluster[];
  subject: QuestionBankSubject;
  totalQuestions: number;
  status: QuestionBankStatus;
  progress?: string;
  errorMessage?: string;
  pdfPath?: string;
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
    totalQuestions: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['processing', 'ready', 'failed', 'cancelled'],
      default: 'processing',
    },
    progress: { type: String },
    errorMessage: { type: String },
    pdfPath: { type: String },
  },
  { timestamps: true, collection: 'portal_question_banks' }
);

export const QuestionBank = mongoose.model<IQuestionBank>('QuestionBank', QuestionBankSchema);

