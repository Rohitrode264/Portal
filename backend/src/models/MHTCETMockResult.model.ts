import mongoose, { Document, Schema, Types } from 'mongoose';
import { ConfidenceLevel } from './MHTCETDataSource.model';

export type PredictionMode = 'EXACT_SESSION' | 'HISTORICAL_ESTIMATE' | 'INSUFFICIENT_DATA';

export interface ISourceEstimateBreakdown {
  datasetId: string;
  version: string;
  sourceName: string;
  sourceUrl: string;
  examYear: number;
  percentileMin: number;
  percentileMax: number;
  confidenceLevel: ConfidenceLevel;
}

export interface IMHTCETMockResult extends Document {
  examId: Types.ObjectId;
  studentCpId: string;
  examGroup: 'PCM' | 'PCB';
  attemptNumber: number;
  sessionId?: string | null;

  // Raw scores
  totalScore: number;
  maxMarks: number;
  scaledTo200Score: number | null;
  subjectScores: Record<string, { score: number; maxMarks: number }>;

  // Strictly separate Institute Cohort metrics
  institutePercentile: number | null;
  instituteRank: number | null;
  instituteTotalAttended: number;

  // State-level MHT-CET prediction
  calculationMode: PredictionMode;
  isOfficialPercentile: boolean; // True ONLY in Mode A with verified complete session distribution
  officialPercentile: number | null; // Up to 7 decimals when Mode A active
  subjectPercentiles?: Record<string, number> | null; // Mode A only; never averaged to get total

  estimatedPercentileMin: number | null;
  estimatedPercentileMax: number | null;
  estimatedPercentileMid: number | null;
  sourceSpread: number | null;

  // Mode C: Maharashtra State CAP Merit Number range
  estimatedMeritNoMin: number | null;
  estimatedMeritNoMax: number | null;
  meritReferenceYear: number | null;
  meritEligiblePoolSize: number | null;
  meritTieNote?: string;
  meritDisclaimer: string;

  // Provenance & Versioning (frozen at computation time)
  referenceYear: number | null;
  referenceDatasetIds: string[];
  referenceDatasetVersions: string[];
  meritDatasetId?: string | null;
  meritDatasetVersion?: string | null;
  confidenceLevel: ConfidenceLevel | 'INSUFFICIENT';
  confidenceScore: number; // 0-100
  sourceBreakdown: ISourceEstimateBreakdown[];
  explanation: string;
  warnings: string[];

  computedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SourceBreakdownSchema = new Schema<ISourceEstimateBreakdown>(
  {
    datasetId: { type: String, required: true },
    version: { type: String, required: true },
    sourceName: { type: String, required: true },
    sourceUrl: { type: String, required: true },
    examYear: { type: Number, required: true },
    percentileMin: { type: Number, required: true },
    percentileMax: { type: Number, required: true },
    confidenceLevel: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], required: true },
  },
  { _id: false }
);

const MHTCETMockResultSchema = new Schema<IMHTCETMockResult>(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true, index: true },
    studentCpId: { type: String, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB'], required: true },
    attemptNumber: { type: Number, default: 1 },
    sessionId: { type: String, default: null },

    totalScore: { type: Number, required: true },
    maxMarks: { type: Number, required: true },
    scaledTo200Score: { type: Number, default: null },
    subjectScores: { type: Schema.Types.Mixed, default: {} },

    institutePercentile: { type: Number, default: null },
    instituteRank: { type: Number, default: null },
    instituteTotalAttended: { type: Number, default: 0 },

    calculationMode: {
      type: String,
      enum: ['EXACT_SESSION', 'HISTORICAL_ESTIMATE', 'INSUFFICIENT_DATA'],
      required: true,
    },
    isOfficialPercentile: { type: Boolean, default: false },
    officialPercentile: { type: Number, default: null },
    subjectPercentiles: { type: Schema.Types.Mixed, default: null },

    estimatedPercentileMin: { type: Number, default: null },
    estimatedPercentileMax: { type: Number, default: null },
    estimatedPercentileMid: { type: Number, default: null },
    sourceSpread: { type: Number, default: null },

    estimatedMeritNoMin: { type: Number, default: null },
    estimatedMeritNoMax: { type: Number, default: null },
    meritReferenceYear: { type: Number, default: null },
    meritEligiblePoolSize: { type: Number, default: null },
    meritTieNote: { type: String },
    meritDisclaimer: {
      type: String,
      default:
        'CAP Merit Number applies only to eligible candidates who registered for the Maharashtra State Centralized Admission Process (CAP), not all MHT-CET examinees.',
    },

    referenceYear: { type: Number, default: null },
    referenceDatasetIds: { type: [String], default: [] },
    referenceDatasetVersions: { type: [String], default: [] },
    meritDatasetId: { type: String, default: null },
    meritDatasetVersion: { type: String, default: null },
    confidenceLevel: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT'], required: true },
    confidenceScore: { type: Number, required: true, min: 0, max: 100 },
    sourceBreakdown: { type: [SourceBreakdownSchema], default: [] },
    explanation: { type: String, required: true },
    warnings: { type: [String], default: [] },

    computedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, collection: 'mhtcet_mock_results' }
);

MHTCETMockResultSchema.index({ examId: 1, studentCpId: 1, attemptNumber: 1 }, { unique: true });

export const MHTCETMockResult = mongoose.model<IMHTCETMockResult>(
  'MHTCETMockResult',
  MHTCETMockResultSchema
);
