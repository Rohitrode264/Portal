import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

export interface TokenPayload {
    userId: string;
    role: string;
    sessionId: string;
}

// OTP resend backoff windows in milliseconds (short & predictable — never locks out a student for 10m)
const RESEND_BACKOFF_MS = [
    45_000,      // After 1st send: wait 45 seconds before issuing a new OTP
    60_000,      // After 1st resend: 60 seconds
    90_000,      // After 2nd resend: 90 seconds
    2 * 60_000,  // After 3rd+ resend: 2 minutes
];
const BCRYPT_SALT_ROUNDS = 10; // Pure-JS cost 10 is fast & safe on t4g.small

export class AuthService {
    private accessSecret: string;
    private refreshSecret: string;
    private accessExpiresIn: string;
    private refreshExpiresIn: string;

    constructor() {
        const isProd = process.env.NODE_ENV === 'production';
        const envAccess = (process.env.JWT_SECRET || '').trim();
        const envRefresh = (process.env.JWT_REFRESH_SECRET || '').trim();

        if (!envAccess && isProd) {
            console.error('[Security] FATAL: JWT_SECRET is not set in production.');
            process.exit(1);
        }

        this.accessSecret = envAccess || crypto.createHash('sha256').update(process.cwd() + '_dev_jwt').digest('hex');

        if (envRefresh) {
            this.refreshSecret = envRefresh;
        } else {
            if (isProd) {
                console.warn('[Security] WARNING: JWT_REFRESH_SECRET is not set — deriving a domain-separated key from JWT_SECRET. Add JWT_REFRESH_SECRET to .env.');
            }
            this.refreshSecret = crypto
                .createHash('sha256')
                .update(`${this.accessSecret}::refresh_token_domain`)
                .digest('hex');
        }

        this.accessExpiresIn = process.env.JWT_EXPIRES_IN || '24h';
        this.refreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN || '30d';
    }

    generateSessionId(): string {
        return crypto.randomUUID();
    }

    generateAccessToken(payload: TokenPayload): string {
        return jwt.sign(payload, this.accessSecret, { expiresIn: this.accessExpiresIn as any });
    }

    generateRefreshToken(payload: Pick<TokenPayload, 'userId' | 'role'>): string {
        return jwt.sign(
            { ...payload, jti: crypto.randomUUID() },
            this.refreshSecret,
            { expiresIn: this.refreshExpiresIn as any }
        );
    }

    verifyAccessToken(token: string): TokenPayload {
        return jwt.verify(token, this.accessSecret) as TokenPayload;
    }

    verifyRefreshToken(token: string): Pick<TokenPayload, 'userId' | 'role'> {
        return jwt.verify(token, this.refreshSecret) as Pick<TokenPayload, 'userId' | 'role'>;
    }

    generateOtp(): string {
        return crypto.randomInt(100000, 1000000).toString();
    }

    hashToken(token: string): string {
        return crypto.createHash('sha256').update(token).digest('hex');
    }

    hashPassword(password: string): string {
        return bcrypt.hashSync(password, BCRYPT_SALT_ROUNDS);
    }

    isBcryptHash(hash: string): boolean {
        return /^\$2[aby]\$\d{2}\$/.test(hash || '');
    }

    /**
     * Verifies password against bcryptjs hashes AND legacy unsalted SHA-256 hashes
     * so existing staff accounts are never locked out during rollout.
     */
    verifyPassword(password: string, hash: string): boolean {
        if (!hash) return false;
        if (this.isBcryptHash(hash)) {
            return bcrypt.compareSync(password, hash);
        }
        const legacySha = crypto.createHash('sha256').update(password).digest('hex');
        const a = Buffer.from(legacySha, 'utf8');
        const b = Buffer.from(hash, 'utf8');
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    }

    needsPasswordUpgrade(hash: string): boolean {
        return Boolean(hash) && !this.isBcryptHash(hash);
    }

    /**
     * Checks if a fresh OTP can be sent when an ACTIVE (non-expired) OTP already exists.
     * Callers MUST only pass lastSentAt from a non-expired OTP so expired records never lock students out.
     */
    checkOtpRateLimit(lastSentAt: Date | null, resendCount: number):
        { canSend: true } | { canSend: false; waitMs: number; waitLabel: string } {

        if (!lastSentAt) return { canSend: true };

        const elapsed = Date.now() - lastSentAt.getTime();
        const backoffIndex = Math.max(0, Math.min(resendCount, RESEND_BACKOFF_MS.length - 1));
        const required = RESEND_BACKOFF_MS[backoffIndex];

        if (elapsed < required) {
            const waitMs = required - elapsed;
            return { canSend: false, waitMs, waitLabel: this.formatWait(waitMs) };
        }

        return { canSend: true };
    }

    private formatWait(ms: number): string {
        const secs = Math.ceil(ms / 1000);
        if (secs < 60) return `${secs} seconds`;
        const mins = Math.ceil(secs / 60);
        return `${mins} minute${mins > 1 ? 's' : ''}`;
    }
}

export const authService = new AuthService();
