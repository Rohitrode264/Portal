import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IMHTCETStateMeritMapping extends Document {
  datasetId: Types.ObjectId;
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  totalPercentile: number; // Up to 7 decimal places
  minMeritNo: number;
  maxMeritNo: number;
  candidateCount: number; // Number of CAP candidates tied at this exact 7-decimal percentile
  mathPercentileMin?: number;
  mathPercentileMax?: number;
  physicsPercentileMin?: number;
  physicsPercentileMax?: number;
  chemistryPercentileMin?: number;
  chemistryPercentileMax?: number;
}

const MHTCETStateMeritMappingSchema = new Schema<IMHTCETStateMeritMapping>(
  {
    datasetId: { type: Schema.Types.ObjectId, ref: 'MHTCETReferenceDataset', required: true, index: true },
    examYear: { type: Number, required: true, index: true },
    examGroup: { type: String, enum: ['PCM', 'PCB'], required: true },
    totalPercentile: { type: Number, required: true, min: 0, max: 100 },
    minMeritNo: { type: Number, required: true, min: 1 },
    maxMeritNo: { type: Number, required: true, min: 1 },
    candidateCount: { type: Number, required: true, min: 1 },
    mathPercentileMin: { type: Number },
    mathPercentileMax: { type: Number },
    physicsPercentileMin: { type: Number },
    physicsPercentileMax: { type: Number },
    chemistryPercentileMin: { type: Number },
    chemistryPercentileMax: { type: Number },
  },
  { timestamps: true, collection: 'mhtcet_state_merit_mappings' }
);

MHTCETStateMeritMappingSchema.index({ datasetId: 1, totalPercentile: -1 });
MHTCETStateMeritMappingSchema.index({ examYear: 1, examGroup: 1, totalPercentile: -1 });

export const MHTCETStateMeritMapping = mongoose.model<IMHTCETStateMeritMapping>(
  'MHTCETStateMeritMapping',
  MHTCETStateMeritMappingSchema
);
