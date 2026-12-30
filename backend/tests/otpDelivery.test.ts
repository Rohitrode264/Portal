import crypto from 'crypto';
import { describe, it, expect, afterEach } from '@jest/globals';
import { ipKeyGenerator } from 'express-rate-limit';
import { normalizeWhatsAppPhone } from '../src/services/whatsapp.service';
import { authService } from '../src/services/auth.service';
import { otpDeliveryService } from '../src/services/otpDelivery.service';

describe('OTP Reliability & Delivery Hardening', () => {
    describe('normalizeWhatsAppPhone', () => {
        it('normalizes 10-digit Indian numbers', () => {
            expect(normalizeWhatsAppPhone('9876543210')).toBe('919876543210');
        });

        it('strips spaces, dashes, and + prefix', () => {
            expect(normalizeWhatsAppPhone('+91 98765-43210')).toBe('919876543210');
        });

        it('handles leading trunk 0 on 11-digit numbers', () => {
            expect(normalizeWhatsAppPhone('09876543210')).toBe('919876543210');
        });

        it('handles 0091 international prefix', () => {
            expect(normalizeWhatsAppPhone('00919876543210')).toBe('919876543210');
        });

        it('rejects empty or clearly invalid numbers', () => {
            expect(normalizeWhatsAppPhone('')).toBeNull();
            expect(normalizeWhatsAppPhone('12345')).toBeNull();
            expect(normalizeWhatsAppPhone(null)).toBeNull();
        });
    });

    describe('checkOtpRateLimit', () => {
        it('always allows immediate send when no active OTP exists', () => {
            expect(authService.checkOtpRateLimit(null, 0)).toEqual({ canSend: true });
        });

        it('blocks duplicate taps within 45s of first send', () => {
            const recent = new Date(Date.now() - 10_000);
            const res = authService.checkOtpRateLimit(recent, 0);
            expect(res.canSend).toBe(false);
        });

        it('allows resend after 45s window for first resend', () => {
            const earlier = new Date(Date.now() - 50_000);
            expect(authService.checkOtpRateLimit(earlier, 0)).toEqual({ canSend: true });
        });
    });

    describe('verifyMetaSignature', () => {
        const origSecret = process.env.META_APP_SECRET;
        afterEach(() => {
            if (origSecret === undefined) delete process.env.META_APP_SECRET;
            else process.env.META_APP_SECRET = origSecret;
        });

        it('verifies valid HMAC-SHA256 signatures and rejects tampered payloads', () => {
            process.env.META_APP_SECRET = 'test_meta_secret';
            const body = Buffer.from(JSON.stringify({ entry: [] }), 'utf8');
            const sig = 'sha256=' + crypto.createHmac('sha256', 'test_meta_secret').update(body).digest('hex');
            expect(otpDeliveryService.verifyMetaSignature(body, sig)).toBe(true);
            expect(otpDeliveryService.verifyMetaSignature(body, 'sha256=' + '0'.repeat(64))).toBe(false);
        });
    });

    describe('ipKeyGenerator compatibility', () => {
        it('normalizes IPv4 and IPv6 addresses without throwing', () => {
            expect(ipKeyGenerator('::ffff:127.0.0.1')).toBeTruthy();
            expect(ipKeyGenerator('2001:db8::1')).toBeTruthy();
        });
    });
});
