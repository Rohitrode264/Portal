import mongoose, { Document, Schema, Types } from 'mongoose';
import { DataSourceType, VerificationStatus, ConfidenceLevel } from './MHTCETDataSource.model';

export type DatasetKind =
  | 'SCORE_DISTRIBUTION'
  | 'PERCENTILE_ESTIMATE'
  | 'STATE_MERIT_MAPPING'
  | 'EXAM_RULE_CONFIG';

export type BestAttemptPolicy = 'BEST_TOTAL_PERCENTILE' | 'LATEST_ATTEMPT' | 'SINGLE_ATTEMPT';

export interface IYearExamRules {
  attemptsAllowed: number;
  bestAttemptRule: BestAttemptPolicy;
  subjectPercentilesIndependent: boolean; // false for 2026: subject percentiles cannot be cherry-picked across attempts
  totalMarks: number;
  durationMinutes: number;
  negativeMarking: boolean;
  notes?: string;
}

export interface IMHTCETReferenceDataset extends Document {
  name: string;
  version: string;
  datasetKind: DatasetKind;
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  attemptNumber?: number | null;
  sessionId?: string | null;
  sourceId?: Types.ObjectId;
  sourceName: string;
  sourceType: DataSourceType;
  sourceUrl: string;
  verificationStatus: VerificationStatus;
  confidenceLevel: ConfidenceLevel;
  isActive: boolean;
  isFrozen: boolean; // Once used or verified, never silently overwritten
  recordCount: number;
  coverageSummary: {
    minScore?: number;
    maxScore?: number;
    minPercentile?: number;
    maxPercentile?: number;
    totalAppeared?: number;
    totalMeritCandidates?: number;
    excludedNonCetCount?: number;
    sessionsCovered?: string[];
  };
  yearRules?: IYearExamRules;
  extractedAt: Date;
  lastUpdatedAt: Date;
  createdBy?: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const YearRulesSchema = new Schema<IYearExamRules>(
  {
    attemptsAllowed: { type: Number, required: true, default: 1 },
    bestAttemptRule: {
      type: String,
      enum: ['BEST_TOTAL_PERCENTILE', 'LATEST_ATTEMPT', 'SINGLE_ATTEMPT'],
      required: true,
      default: 'SINGLE_ATTEMPT',
    },
    subjectPercentilesIndependent: { type: Boolean, default: false },
    totalMarks: { type: Number, required: true, default: 200 },
    durationMinutes: { type: Number, required: true, default: 180 },
    negativeMarking: { type: Boolean, default: false },
    notes: { type: String },
  },
  { _id: false }
);

const MHTCETReferenceDatasetSchema = new Schema<IMHTCETReferenceDataset>(
  {
    name: { type: String, required: true, trim: true },
    version: { type: String, required: true, trim: true },
    datasetKind: {
      type: String,
      enum: ['SCORE_DISTRIBUTION', 'PERCENTILE_ESTIMATE', 'STATE_MERIT_MAPPING', 'EXAM_RULE_CONFIG'],
      required: true,
      index: true,
    },
    examYear: { type: Number, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB'], required: true, index: true },
    attemptNumber: { type: Number, default: null },
    sessionId: { type: String, default: null },
    sourceId: { type: Schema.Types.ObjectId, ref: 'MHTCETDataSource' },
    sourceName: { type: String, required: true },
    sourceType: {
      type: String,
      enum: ['OFFICIAL_CET_CELL', 'OFFICIAL_CAP_MERIT', 'SECONDARY_PUBLISHED', 'INSTITUTE_CALIBRATION'],
      required: true,
    },
    sourceUrl: { type: String, required: true },
    verificationStatus: {
      type: String,
      enum: ['VERIFIED_OFFICIAL', 'SECONDARY_ESTIMATE', 'UNVERIFIED'],
      required: true,
    },
    confidenceLevel: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], required: true },
    isActive: { type: Boolean, default: true, index: true },
    isFrozen: { type: Boolean, default: false },
    recordCount: { type: Number, default: 0 },
    coverageSummary: {
      minScore: { type: Number },
      maxScore: { type: Number },
      minPercentile: { type: Number },
      maxPercentile: { type: Number },
      totalAppeared: { type: Number },
      totalMeritCandidates: { type: Number },
      excludedNonCetCount: { type: Number },
      sessionsCovered: { type: [String], default: undefined },
    },
    yearRules: { type: YearRulesSchema },
    extractedAt: { type: Date, required: true, default: Date.now },
    lastUpdatedAt: { type: Date, required: true, default: Date.now },
    createdBy: { type: String },
    notes: { type: String },
  },
  { timestamps: true, collection: 'mhtcet_reference_datasets' }
);

MHTCETReferenceDatasetSchema.index({ datasetKind: 1, examYear: 1, examGroup: 1, isActive: 1 });
MHTCETReferenceDatasetSchema.index({ datasetKind: 1, examYear: 1, examGroup: 1, version: 1, sessionId: 1 });

export const MHTCETReferenceDataset = mongoose.model<IMHTCETReferenceDataset>(
  'MHTCETReferenceDataset',
  MHTCETReferenceDatasetSchema
);
