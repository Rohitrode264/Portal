import mongoose, { Document, Schema, Types } from 'mongoose';
import { ConfidenceLevel } from './MHTCETDataSource.model';

export interface IMHTCETPercentileEstimate extends Document {
  datasetId: Types.ObjectId;
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  totalMarks: number;
  rawScoreMin: number;
  rawScoreMax: number;
  percentileMin: number;
  percentileMax: number;
  sourceName: string;
  sourceUrl: string;
  reportedScoreRange: string;
  confidenceLevel: ConfidenceLevel;
  weight: number;
}

const MHTCETPercentileEstimateSchema = new Schema<IMHTCETPercentileEstimate>(
  {
    datasetId: { type: Schema.Types.ObjectId, ref: 'MHTCETReferenceDataset', required: true, index: true },
    examYear: { type: Number, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB'], required: true, index: true },
    totalMarks: { type: Number, required: true, default: 200 },
    rawScoreMin: { type: Number, required: true },
    rawScoreMax: { type: Number, required: true },
    percentileMin: { type: Number, required: true, min: 0, max: 100 },
    percentileMax: { type: Number, required: true, min: 0, max: 100 },
    sourceName: { type: String, required: true },
    sourceUrl: { type: String, required: true },
    reportedScoreRange: { type: String, required: true },
    confidenceLevel: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM' },
    weight: { type: Number, default: 1.0 },
  },
  { timestamps: true, collection: 'mhtcet_percentile_estimates' }
);

MHTCETPercentileEstimateSchema.index({ datasetId: 1, rawScoreMin: 1 });
MHTCETPercentileEstimateSchema.index({ examYear: 1, examGroup: 1 });

export const MHTCETPercentileEstimate = mongoose.model<IMHTCETPercentileEstimate>(
  'MHTCETPercentileEstimate',
  MHTCETPercentileEstimateSchema
);
