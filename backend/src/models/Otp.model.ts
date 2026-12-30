import mongoose, { Document, Schema } from 'mongoose';

export type OtpDeliveryStatus = 'QUEUED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
export type OtpDeliveryChannel = 'WHATSAPP' | 'ADMIN';

export interface IOtp extends Document {
    identifier: string; // CP ID of the student or staff user
    otp: string;
    expiresAt: Date;
    lastSentAt: Date;
    resendCount: number; // for progressive backoff
    attempts?: number;   // wrong verification tries (invalidated after 5)
    // Outbox / delivery tracking fields (all optional for full backward compatibility)
    deliveryStatus?: OtpDeliveryStatus;
    deliveryChannel?: OtpDeliveryChannel;
    phoneUsed?: string;
    deliveryAttempts?: number;
    nextRetryAt?: Date;
    sendingStartedAt?: Date;
    metaMessageId?: string;
    lastDeliveryError?: string;
    deliveredAt?: Date;
    createdAt: Date;
}

const OtpSchema = new Schema<IOtp>(
    {
        identifier: {
            type: String,
            required: true,
            index: true,
        },
        otp: {
            type: String,
            required: true,
        },
        expiresAt: {
            type: Date,
            required: true,
        },
        lastSentAt: {
            type: Date,
            default: Date.now,
        },
        resendCount: {
            type: Number,
            default: 0,
        },
        attempts: {
            type: Number,
            default: 0,
        },
        deliveryStatus: {
            type: String,
            enum: ['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED'],
            default: 'QUEUED',
        },
        deliveryChannel: {
            type: String,
            enum: ['WHATSAPP', 'ADMIN'],
            default: 'WHATSAPP',
        },
        phoneUsed: { type: String },
        deliveryAttempts: { type: Number, default: 0 },
        nextRetryAt: { type: Date },
        sendingStartedAt: { type: Date },
        metaMessageId: { type: String },
        lastDeliveryError: { type: String },
        deliveredAt: { type: Date },
    },
    { timestamps: true }
);

// Automatically delete expired OTPs (TTL index)
OtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// Fast worker queue polling index
OtpSchema.index({ deliveryStatus: 1, nextRetryAt: 1, expiresAt: 1 });
// Fast webhook lookup by Meta message ID (wamid...)
OtpSchema.index({ metaMessageId: 1 }, { sparse: true });

export const Otp = mongoose.model<IOtp>('Otp', OtpSchema);
