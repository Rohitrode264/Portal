import crypto from 'crypto';
import { Otp, IOtp } from '../models/Otp.model';
import { OtpEvent, OtpEventReason } from '../models/OtpEvent.model';
import { whatsAppService } from './whatsapp.service';

const MAX_CONCURRENT_SENDS = 10;
const MAX_WHATSAPP_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = [5_000, 15_000]; // after 1st fail -> +5s, 2nd fail -> +15s, 3rd fail -> mark FAILED
const STUCK_SENDING_MS = 30_000;
const WORKER_INTERVAL_MS = 4_000;

let activeSends = 0;
let pendingClaims = 0;
let workerTimer: NodeJS.Timeout | null = null;
let isTicking = false;

export function logOtpEvent(params: {
    identifier: string;
    studentName?: string;
    phone?: string;
    reason: OtpEventReason;
    message: string;
}): void {
    OtpEvent.create({
        identifier: params.identifier,
        studentName: params.studentName,
        phone: params.phone,
        reason: params.reason,
        message: params.message,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    }).catch((err) => {
        console.warn('[OtpEvent] Failed to log event:', err?.message || err);
    });
}

async function markDeliveryFailed(doc: IOtp, reasonText: string): Promise<void> {
    await Otp.updateOne(
        { _id: doc._id },
        {
            $set: {
                deliveryStatus: 'FAILED',
                lastDeliveryError: reasonText,
            },
        }
    );

    logOtpEvent({
        identifier: doc.identifier,
        phone: doc.phoneUsed,
        reason: 'DELIVERY_FAILED',
        message: reasonText,
    });
}

async function processClaimedOtp(doc: IOtp): Promise<void> {
    if (!doc.phoneUsed) {
        await markDeliveryFailed(doc, 'No valid registered WhatsApp number on student record');
        return;
    }

    const result = await whatsAppService.sendOtpDetailed(doc.phoneUsed, doc.otp);
    const attemptNum = (doc.deliveryAttempts || 0) + 1;

    if (result.ok) {
        await Otp.updateOne(
            { _id: doc._id },
            {
                $set: {
                    deliveryStatus: 'SENT',
                    deliveryAttempts: attemptNum,
                    metaMessageId: result.messageId || undefined,
                    lastDeliveryError: undefined,
                },
            }
        );
        return;
    }

    const errMsg = result.errorMessage || 'WhatsApp delivery failed';

    // Retry transient Meta / network errors with exponential backoff (registered WhatsApp number only)
    if (result.retryable && attemptNum < MAX_WHATSAPP_ATTEMPTS) {
        const delayMs = RETRY_BACKOFF_MS[Math.min(attemptNum - 1, RETRY_BACKOFF_MS.length - 1)];
        await Otp.updateOne(
            { _id: doc._id, expiresAt: { $gt: new Date() } },
            {
                $set: {
                    deliveryStatus: 'QUEUED',
                    deliveryAttempts: attemptNum,
                    nextRetryAt: new Date(Date.now() + delayMs),
                    lastDeliveryError: `Attempt ${attemptNum} failed: ${errMsg} (retrying in ${Math.round(delayMs / 1000)}s)`,
                },
            }
        );
        return;
    }

    await Otp.updateOne({ _id: doc._id }, { $set: { deliveryAttempts: attemptNum } });
    await markDeliveryFailed(doc, errMsg);
}

async function claimNextOtp(specificId?: string): Promise<IOtp | null> {
    const now = new Date();
    const stuckBefore = new Date(now.getTime() - STUCK_SENDING_MS);

    const filter: any = {
        expiresAt: { $gt: now },
        $or: [
            {
                deliveryStatus: 'QUEUED',
                $and: [
                    {
                        $or: [
                            { nextRetryAt: { $exists: false } },
                            { nextRetryAt: null },
                            { nextRetryAt: { $lte: now } },
                        ],
                    },
                ],
            },
            {
                deliveryStatus: 'SENDING',
                sendingStartedAt: { $lt: stuckBefore },
            },
        ],
    };

    if (specificId) {
        filter._id = specificId;
    }

    return Otp.findOneAndUpdate(
        filter,
        {
            $set: {
                deliveryStatus: 'SENDING',
                sendingStartedAt: now,
            },
        },
        { new: true, sort: { createdAt: 1 } }
    );
}

function runInBackground(doc: IOtp): void {
    activeSends += 1;
    processClaimedOtp(doc)
        .catch((err) => {
            console.error('[OtpDelivery] Worker error processing OTP:', err?.message || err);
        })
        .finally(() => {
            activeSends = Math.max(0, activeSends - 1);
            if (activeSends < MAX_CONCURRENT_SENDS) {
                setImmediate(() => {
                    processQueueTick().catch(() => {});
                });
            }
        });
}

export class OtpDeliveryService {
    /** Immediately triggers delivery attempt for a newly queued OTP without blocking HTTP response */
    kickOtp(otpId: string): void {
        if (activeSends + pendingClaims >= MAX_CONCURRENT_SENDS) return; // Periodic worker drains smoothly
        pendingClaims += 1;
        claimNextOtp(otpId)
            .then((doc) => {
                if (doc) runInBackground(doc);
            })
            .catch((err) => {
                console.warn('[OtpDelivery] Immediate kick error (worker will retry):', err?.message || err);
            })
            .finally(() => {
                pendingClaims = Math.max(0, pendingClaims - 1);
            });
    }

    /** Periodic queue drain (lightweight single indexed query every 4s) */
    async processQueueTick(): Promise<void> {
        if (isTicking || activeSends + pendingClaims >= MAX_CONCURRENT_SENDS) return;
        isTicking = true;
        try {
            while (activeSends + pendingClaims < MAX_CONCURRENT_SENDS) {
                const doc = await claimNextOtp();
                if (!doc) break;
                runInBackground(doc);
            }
        } catch (err: any) {
            console.warn('[OtpDelivery] Queue tick error:', err?.message || err);
        } finally {
            isTicking = false;
        }
    }

    startWorker(): void {
        if (workerTimer) return;
        workerTimer = setInterval(() => {
            this.processQueueTick().catch(() => {});
        }, WORKER_INTERVAL_MS);
        console.log(`[OtpDelivery] MongoDB WhatsApp outbox worker started (${WORKER_INTERVAL_MS}ms tick, max ${MAX_CONCURRENT_SENDS} concurrent).`);
    }

    stopWorker(): void {
        if (workerTimer) {
            clearInterval(workerTimer);
            workerTimer = null;
        }
    }

    /** Optional HMAC signature check for Meta webhooks when META_APP_SECRET is set */
    verifyMetaSignature(rawBody: Buffer | undefined, signatureHeader: string | undefined): boolean {
        const appSecret = (process.env.META_APP_SECRET || '').trim();
        if (!appSecret) return true; // Optional until user adds META_APP_SECRET in .env
        if (!rawBody || !signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

        const expected =
            'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
        const a = Buffer.from(expected, 'utf8');
        const b = Buffer.from(signatureHeader, 'utf8');
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    }

    /** Process Meta WhatsApp delivery status webhook payloads */
    async handleMetaWebhook(body: any): Promise<void> {
        const entries = Array.isArray(body?.entry) ? body.entry : [];
        for (const entry of entries) {
            const changes = Array.isArray(entry?.changes) ? entry.changes : [];
            for (const change of changes) {
                const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
                for (const st of statuses) {
                    const wamid = st?.id;
                    const statusStr = String(st?.status || '').toLowerCase();
                    if (!wamid || !statusStr) continue;

                    const doc = await Otp.findOne({ metaMessageId: wamid });
                    if (!doc) continue;

                    if (statusStr === 'read') {
                        await Otp.updateOne(
                            { _id: doc._id },
                            { $set: { deliveryStatus: 'READ', deliveredAt: doc.deliveredAt || new Date() } }
                        );
                    } else if (statusStr === 'delivered') {
                        if (doc.deliveryStatus !== 'READ') {
                            await Otp.updateOne(
                                { _id: doc._id },
                                { $set: { deliveryStatus: 'DELIVERED', deliveredAt: new Date(), lastDeliveryError: undefined } }
                            );
                        }
                    } else if (statusStr === 'sent') {
                        if (doc.deliveryStatus !== 'DELIVERED' && doc.deliveryStatus !== 'READ') {
                            await Otp.updateOne({ _id: doc._id }, { $set: { deliveryStatus: 'SENT' } });
                        }
                    } else if (statusStr === 'failed') {
                        const firstErr = Array.isArray(st?.errors) ? st.errors[0] : null;
                        const detail = firstErr
                            ? `Meta webhook #${firstErr.code || '?'}: ${firstErr.title || firstErr.message || 'Delivery failed'}`
                            : 'Meta webhook reported delivery failure';
                        console.warn(`[WhatsApp Webhook] Async failure for ${doc.identifier} (${wamid}): ${detail}`);
                        await markDeliveryFailed(doc, detail);
                    }
                }
            }
        }
    }
}

export const otpDeliveryService = new OtpDeliveryService();
export const processQueueTick = () => otpDeliveryService.processQueueTick();
