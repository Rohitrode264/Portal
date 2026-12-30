import mongoose, { Document, Schema } from 'mongoose';

export type OtpEventReason =
    | 'NOT_FOUND'
    | 'INACTIVE_STUDENT'
    | 'MISSING_PHONE'
    | 'MISSING_CET_BUCKET'
    | 'EXAM_LOCKED'
    | 'RATE_LIMITED'
    | 'DELIVERY_FAILED'
    | 'INTERNAL_ERROR';

export interface IOtpEvent extends Document {
    identifier: string;
    studentName?: string;
    phone?: string;
    reason: OtpEventReason;
    message: string;
    expiresAt: Date;
    createdAt: Date;
}

const OtpEventSchema = new Schema<IOtpEvent>(
    {
        identifier: { type: String, required: true, index: true },
        studentName: { type: String },
        phone: { type: String },
        reason: {
            type: String,
            enum: [
                'NOT_FOUND',
                'INACTIVE_STUDENT',
                'MISSING_PHONE',
                'MISSING_CET_BUCKET',
                'EXAM_LOCKED',
                'RATE_LIMITED',
                'DELIVERY_FAILED',
                'INTERNAL_ERROR',
            ],
            required: true,
        },
        message: { type: String, required: true },
        expiresAt: {
            type: Date,
            default: () => new Date(Date.now() + 24 * 60 * 60 * 1000), // Keep diagnostics for 24h
        },
    },
    { timestamps: true, collection: 'portal_otp_events' }
);

OtpEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
OtpEventSchema.index({ createdAt: -1 });

export const OtpEvent = mongoose.model<IOtpEvent>('OtpEvent', OtpEventSchema);
