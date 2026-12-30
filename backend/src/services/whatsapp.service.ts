export interface WhatsAppSendResult {
    ok: boolean;
    messageId?: string;
    httpStatus?: number;
    errorCode?: number;
    errorMessage?: string;
    retryable: boolean;
    normalizedPhone?: string;
}

const RETRYABLE_META_CODES = new Set([
    1,       // API Unknown / temporary
    2,       // API Service temporary
    4,       // Too many calls
    17,      // User request limit reached
    80007,   // Rate limit issues
    130429,  // Cloud API throughput limit hit
    131000,  // Something went wrong (temporary)
    131016,  // Service unavailable
    131048,  // Spam rate limit hit
    131056,  // Pair rate limit hit
]);

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Normalizes Indian & international phone numbers to digits-only E.164 (e.g. "919876543210").
 * Returns null if the number is clearly invalid.
 */
export function normalizeWhatsAppPhone(raw?: string | null): string | null {
    if (!raw) return null;
    let digits = String(raw).replace(/\D/g, '');
    if (!digits) return null;

    // Strip international 00 prefix (e.g. 00919876543210 -> 919876543210)
    if (digits.startsWith('00') && digits.length > 10) {
        digits = digits.slice(2);
    }
    // Strip leading trunk 0 on 11-digit Indian numbers (e.g. 09876543210 -> 919876543210)
    if (digits.length === 11 && digits.startsWith('0')) {
        digits = `91${digits.slice(1)}`;
    }
    // Prefix 10-digit Indian numbers with 91
    if (digits.length === 10) {
        digits = `91${digits}`;
    }
    // E.164 max is 15 digits, min usable is 10
    if (digits.length < 10 || digits.length > 15) {
        return null;
    }
    return digits;
}

export class WhatsAppService {
    private apiUrl: string;

    constructor() {
        this.apiUrl = (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v25.0').replace(/\/$/, '');
    }

    async sendOtpDetailed(toPhoneNumber: string, otp: string): Promise<WhatsAppSendResult> {
        const token = process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN;
        const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '1196590153537472';
        const templateName = process.env.WHATSAPP_TEMPLATE_NAME || 'ncp_learning_protal_login';
        const templateLang = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en';

        if (!token) {
            console.error('[WhatsApp] Access token missing.');
            return {
                ok: false,
                errorMessage: 'WHATSAPP_ACCESS_TOKEN is not configured on server',
                retryable: false,
            };
        }

        const cleanPhone = normalizeWhatsAppPhone(toPhoneNumber);
        if (!cleanPhone) {
            return {
                ok: false,
                errorMessage: `Invalid phone number format: "${toPhoneNumber}"`,
                retryable: false,
            };
        }

        const url = `${this.apiUrl}/${phoneNumberId}/messages`;

        const payload = {
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'template',
            template: {
                name: templateName,
                language: {
                    code: templateLang,
                },
                components: [
                    {
                        type: 'body',
                        parameters: [
                            {
                                type: 'text',
                                text: otp,
                            },
                        ],
                    },
                    {
                        type: 'button',
                        sub_type: 'url',
                        index: '0',
                        parameters: [
                            {
                                type: 'text',
                                text: otp,
                            },
                        ],
                    },
                ],
            },
        };

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });

            const data: any = await response.json().catch(() => ({}));

            if (!response.ok) {
                const errObj = data?.error || {};
                const code = typeof errObj.code === 'number' ? errObj.code : undefined;
                const message =
                    errObj.error_data?.details ||
                    errObj.message ||
                    `Meta HTTP ${response.status}`;
                const retryable =
                    response.status === 429 ||
                    response.status >= 500 ||
                    (code !== undefined && RETRYABLE_META_CODES.has(code));

                console.error(
                    `[WhatsApp] Meta Error (HTTP ${response.status}, code=${code}, retryable=${retryable}) to ${cleanPhone}:`,
                    message
                );

                return {
                    ok: false,
                    httpStatus: response.status,
                    errorCode: code,
                    errorMessage: code ? `Meta #${code}: ${message}` : message,
                    retryable,
                    normalizedPhone: cleanPhone,
                };
            }

            const messageId = data?.messages?.[0]?.id;
            return {
                ok: true,
                messageId,
                httpStatus: response.status,
                retryable: false,
                normalizedPhone: cleanPhone,
            };
        } catch (err: any) {
            const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
            const message = isTimeout
                ? `Meta API timeout after ${REQUEST_TIMEOUT_MS / 1000}s`
                : err?.message || 'Network error calling Meta Graph API';
            console.error(`[WhatsApp] Request Failed to ${cleanPhone}:`, message);
            return {
                ok: false,
                errorMessage: message,
                retryable: true,
                normalizedPhone: cleanPhone,
            };
        }
    }

    /** Backward-compatible boolean wrapper */
    async sendOtp(toPhoneNumber: string, otp: string): Promise<boolean> {
        const res = await this.sendOtpDetailed(toPhoneNumber, otp);
        return res.ok;
    }
}

export const whatsAppService = new WhatsAppService();
