import mongoose, { Document, Schema, Types } from 'mongoose';

export type DistributionSubject = 'TOTAL' | 'PHYSICS' | 'CHEMISTRY' | 'MATHS' | 'BIOLOGY';

export interface IMHTCETScoreDistribution extends Document {
  datasetId: Types.ObjectId;
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  attempt: number;
  sessionId: string;
  subject: DistributionSubject;
  rawScore: number;
  candidateCount: number;
  cumulativeEqualOrBelow: number;
  totalAppeared: number;
  exactPercentile: number; // Calculated up to 7 decimal places
  sourceUrl: string;
}

const MHTCETScoreDistributionSchema = new Schema<IMHTCETScoreDistribution>(
  {
    datasetId: { type: Schema.Types.ObjectId, ref: 'MHTCETReferenceDataset', required: true, index: true },
    examYear: { type: Number, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB'], required: true },
    attempt: { type: Number, required: true, default: 1 },
    sessionId: { type: String, required: true, trim: true },
    subject: {
      type: String,
      enum: ['TOTAL', 'PHYSICS', 'CHEMISTRY', 'MATHS', 'BIOLOGY'],
      required: true,
    },
    rawScore: { type: Number, required: true },
    candidateCount: { type: Number, required: true, min: 0 },
    cumulativeEqualOrBelow: { type: Number, required: true, min: 0 },
    totalAppeared: { type: Number, required: true, min: 1 },
    exactPercentile: { type: Number, required: true, min: 0, max: 100 },
    sourceUrl: { type: String, required: true },
  },
  { timestamps: true, collection: 'mhtcet_score_distributions' }
);

MHTCETScoreDistributionSchema.index(
  { datasetId: 1, sessionId: 1, subject: 1, rawScore: 1 },
  { unique: true }
);

export const MHTCETScoreDistribution = mongoose.model<IMHTCETScoreDistribution>(
  'MHTCETScoreDistribution',
  MHTCETScoreDistributionSchema
);
