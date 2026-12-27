import mongoose, { Document, Schema } from 'mongoose';

export type DataSourceType =
  | 'OFFICIAL_CET_CELL'
  | 'OFFICIAL_CAP_MERIT'
  | 'SECONDARY_PUBLISHED'
  | 'INSTITUTE_CALIBRATION';

export type VerificationStatus = 'VERIFIED_OFFICIAL' | 'SECONDARY_ESTIMATE' | 'UNVERIFIED';
export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface IMHTCETDataSource extends Document {
  name: string;
  code: string;
  sourceType: DataSourceType;
  sourceUrl: string;
  examYear: number;
  examGroup: 'PCM' | 'PCB' | 'BOTH';
  verificationStatus: VerificationStatus;
  confidenceLevel: ConfidenceLevel;
  description: string;
  reportedScoreRange?: string;
  extractedAt: Date;
  notes?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const MHTCETDataSourceSchema = new Schema<IMHTCETDataSource>(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, trim: true },
    sourceType: {
      type: String,
      enum: ['OFFICIAL_CET_CELL', 'OFFICIAL_CAP_MERIT', 'SECONDARY_PUBLISHED', 'INSTITUTE_CALIBRATION'],
      required: true,
    },
    sourceUrl: { type: String, required: true, trim: true },
    examYear: { type: Number, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB', 'BOTH'], required: true },
    verificationStatus: {
      type: String,
      enum: ['VERIFIED_OFFICIAL', 'SECONDARY_ESTIMATE', 'UNVERIFIED'],
      required: true,
    },
    confidenceLevel: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], required: true },
    description: { type: String, required: true },
    reportedScoreRange: { type: String },
    extractedAt: { type: Date, required: true, default: Date.now },
    notes: { type: String },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'mhtcet_data_sources' }
);

export const MHTCETDataSource = mongoose.model<IMHTCETDataSource>('MHTCETDataSource', MHTCETDataSourceSchema);
