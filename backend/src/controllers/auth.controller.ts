import { Request, Response } from 'express';
import { User } from '../models/User.model';
import { Student } from '../models/Student.model';
import { Otp } from '../models/Otp.model';
import { Session } from '../models/Session.model';
import { authService } from '../services/auth.service';
import { normalizeWhatsAppPhone } from '../services/whatsapp.service';
import { otpDeliveryService, logOtpEvent } from '../services/otpDelivery.service';
import { OtpEvent } from '../models/OtpEvent.model';
import { emailService } from '../services/email.service';

// In-process guard prevents simultaneous double-taps from racing on deleteMany + create
const inFlightLoginInit = new Set<string>();

export class AuthController {

    // ─────────────────────────────────────────────────────────────
    // Step 1: Initialize Login — detect user type, send OTP or ask password
    // ─────────────────────────────────────────────────────────────
    async loginInit(req: Request, res: Response): Promise<void> {
        try {
            const { identifier } = req.body;
            if (!identifier) {
                res.status(400).json({ error: 'Identifier (CP ID or Email) is required' });
                return;
            }

            const cleanId = identifier.trim().toUpperCase();

            // ── Student flow (CP... but not CPT or CPA) ──
            if (cleanId.startsWith('CP') && !cleanId.startsWith('CPT') && !cleanId.startsWith('CPA')) {

                const student = await Student.findOne({ admissionNumber: cleanId });
                if (!student) {
                    logOtpEvent({
                        identifier: cleanId,
                        reason: 'NOT_FOUND',
                        message: 'CP ID not found in students collection',
                    });
                    res.status(404).json({ error: 'Student not found. Please check your CP ID.' });
                    return;
                }
                const studentName = `${student.firstName} ${student.lastName}`.trim();
                if (student.status !== 'ACTIVE') {
                    logOtpEvent({
                        identifier: cleanId,
                        studentName,
                        reason: 'INACTIVE_STUDENT',
                        message: `Account status is "${student.status}" (must be ACTIVE)`,
                    });
                    res.status(403).json({ error: 'Your account is not active. Contact the institute.' });
                    return;
                }
                if (!student.cetBucket || !['PCM', 'PCB'].includes(student.cetBucket)) {
                    logOtpEvent({
                        identifier: cleanId,
                        studentName,
                        reason: 'MISSING_CET_BUCKET',
                        message: `CET group missing or invalid ("${student.cetBucket || 'none'}")`,
                    });
                    res.status(403).json({ error: 'Your account is not registered for the CET course on the portal.' });
                    return;
                }

                // Send strictly to the student's registered WhatsApp number (no alternate number fallback)
                const phoneUsed = normalizeWhatsAppPhone(student.whatsappNumber);

                if (!phoneUsed) {
                    logOtpEvent({
                        identifier: cleanId,
                        studentName,
                        phone: student.whatsappNumber || '',
                        reason: 'MISSING_PHONE',
                        message: student.whatsappNumber
                            ? `Registered WhatsApp number is invalid: "${student.whatsappNumber}"`
                            : 'Registered whatsappNumber is missing on student record',
                    });
                    res.status(403).json({ error: 'Your account is missing a valid registered WhatsApp number on the portal. Contact the institute.' });
                    return;
                }

                // Check if student is currently locked inside an active exam session
                const lockedSession = await Session.findOne({ userId: cleanId, isExamLocked: true });
                if (lockedSession) {
                    logOtpEvent({
                        identifier: cleanId,
                        studentName,
                        phone: phoneUsed,
                        reason: 'EXAM_LOCKED',
                        message: 'Blocked because session has isExamLocked=true (student active or stale lock)',
                    });
                    res.status(403).json({
                        error: 'Access Denied: You are currently active inside an ongoing exam hall. OTP login is locked until the test concludes.'
                    });
                    return;
                }

                // Cooldown check ONLY against ACTIVE (non-expired) OTPs so expired docs never deadlock students
                const now = new Date();
                const existingOtp = await Otp.findOne({
                    identifier: cleanId,
                    expiresAt: { $gt: now },
                }).sort({ createdAt: -1 });

                if (existingOtp) {
                    const lastMs = (existingOtp.lastSentAt ?? existingOtp.createdAt).getTime();
                    const isFailed = existingOtp.deliveryStatus === 'FAILED';
                    // If the previous WhatsApp send already FAILED, allow fast retry after just 5s
                    if (isFailed) {
                        const elapsedSinceFail = Date.now() - lastMs;
                        if (elapsedSinceFail < 5_000) {
                            res.json({
                                nextStep: 'OTP',
                                message: `Previous WhatsApp send failed — you can retry in ${Math.ceil((5_000 - elapsedSinceFail) / 1000)}s.`,
                                name: studentName,
                                role: 'STUDENT',
                                alreadySent: true,
                                resendWaitSeconds: Math.ceil((5_000 - elapsedSinceFail) / 1000),
                                deliveryStatus: 'FAILED',
                                deliveryWarning: true,
                            });
                            return;
                        }
                    } else {
                        const rateCheck = authService.checkOtpRateLimit(
                            existingOtp.lastSentAt ?? existingOtp.createdAt,
                            existingOtp.resendCount ?? 0
                        );
                        if (!rateCheck.canSend) {
                            const waitSecs = Math.ceil(rateCheck.waitMs / 1000);
                            res.json({
                                nextStep: 'OTP',
                                message: `An active OTP is already on its way to WhatsApp ending in ${phoneUsed.slice(-4)}. Please enter it or retry in ${rateCheck.waitLabel}.`,
                                name: studentName,
                                role: 'STUDENT',
                                alreadySent: true,
                                resendWaitSeconds: waitSecs,
                                deliveryStatus: existingOtp.deliveryStatus || 'SENT',
                                deliveryWarning: false,
                            });
                            return;
                        }
                    }
                }

                // Prevent double-tap race from creating two competing OTPs in parallel
                if (inFlightLoginInit.has(cleanId)) {
                    res.json({
                        nextStep: 'OTP',
                        message: `Generating and sending your OTP to WhatsApp ending in ${phoneUsed.slice(-4)}...`,
                        name: studentName,
                        role: 'STUDENT',
                        alreadySent: true,
                        resendWaitSeconds: 45,
                    });
                    return;
                }

                inFlightLoginInit.add(cleanId);
                try {
                    const otpCode = authService.generateOtp();
                    const expiresAt = new Date(Date.now() + 5 * 60_000); // 5 minutes
                    const newResendCount = existingOtp ? (existingOtp.resendCount || 0) + 1 : 0;

                    await Otp.deleteMany({ identifier: cleanId });
                    const createdOtp = await Otp.create({
                        identifier: cleanId,
                        otp: otpCode,
                        expiresAt,
                        lastSentAt: now,
                        resendCount: newResendCount,
                        attempts: 0,
                        deliveryStatus: 'QUEUED',
                        deliveryChannel: 'WHATSAPP',
                        phoneUsed,
                        deliveryAttempts: 0,
                        nextRetryAt: now,
                    });

                    // Decoupled MongoDB outbox delivery: instant HTTP response, smooth concurrency & auto-retries!
                    otpDeliveryService.kickOtp(createdOtp._id.toString());

                    res.json({
                        nextStep: 'OTP',
                        message: `OTP is being sent to your WhatsApp ending in ${phoneUsed.slice(-4)}.`,
                        name: studentName,
                        role: 'STUDENT',
                        resendWaitSeconds: 45,
                        deliveryStatus: 'QUEUED',
                    });
                    return;
                } finally {
                    inFlightLoginInit.delete(cleanId);
                }
            }

            // ── Teacher / Admin flow (password) ──
            let user;
            if (identifier.includes('@')) {
                user = await User.findOne({ email: identifier.trim().toLowerCase() });
            } else {
                user = await User.findOne({ cpId: cleanId });
            }

            if (!user) {
                res.status(404).json({ error: 'User not found. Please check your ID or Email.' });
                return;
            }
            if (!user.isActive) {
                res.status(403).json({ error: 'Your account has been deactivated. Contact the admin.' });
                return;
            }

            res.json({
                nextStep: 'PASSWORD',
                message: 'Please enter your password.',
                name: user.name,
                role: user.role
            });

        } catch (error: any) {
            console.error('Login Init Error:', error);
            const rawId = String(req.body?.identifier || '').trim().toUpperCase();
            if (rawId) {
                logOtpEvent({
                    identifier: rawId,
                    reason: 'INTERNAL_ERROR',
                    message: error?.message || 'Internal server error during login-init',
                });
            }
            res.status(500).json({ error: error.message || 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Step 2: Verify — validate OTP or password, return tokens
    // ─────────────────────────────────────────────────────────────
    async loginVerify(req: Request, res: Response): Promise<void> {
        try {
            const { identifier, otp, password } = req.body;
            if (!identifier) {
                res.status(400).json({ error: 'Identifier is required' });
                return;
            }

            const cleanId = identifier.trim().toUpperCase();

            // ── Student OTP flow ──
            if (cleanId.startsWith('CP') && !cleanId.startsWith('CPT') && !cleanId.startsWith('CPA')) {
                if (!otp) {
                    res.status(400).json({ error: 'OTP is required' });
                    return;
                }

                const otpRecord = await Otp.findOne({
                    identifier: cleanId,
                    expiresAt: { $gt: new Date() }
                }).sort({ createdAt: -1 });

                if (!otpRecord) {
                    res.status(401).json({ error: 'Invalid or expired OTP. Please try again.' });
                    return;
                }

                const attempts = otpRecord.attempts ?? 0;
                if (attempts >= 5) {
                    await Otp.deleteOne({ _id: otpRecord._id });
                    res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
                    return;
                }

                if (otpRecord.otp !== otp.trim()) {
                    const nextAttempts = attempts + 1;
                    if (nextAttempts >= 5) {
                        await Otp.deleteOne({ _id: otpRecord._id });
                        res.status(429).json({ error: 'Too many invalid OTP attempts. OTP invalidated — please request a new one.' });
                    } else {
                        await Otp.updateOne({ _id: otpRecord._id }, { $inc: { attempts: 1 } });
                        res.status(401).json({ error: `Invalid OTP. ${5 - nextAttempts} attempt(s) remaining.` });
                    }
                    return;
                }

                // Consume OTP
                await Otp.deleteOne({ _id: otpRecord._id });

                const student = await Student.findOne({ admissionNumber: cleanId });
                if (!student) {
                    res.status(404).json({ error: 'Student not found' });
                    return;
                }
                if (student.status !== 'ACTIVE') {
                    res.status(403).json({ error: 'Your account is not active. Contact the institute.' });
                    return;
                }
                if (!student.whatsappNumber || !student.cetBucket || !['PCM', 'PCB'].includes(student.cetBucket)) {
                    res.status(403).json({ error: 'Your account is not registered for the CET course or is missing WhatsApp details on the portal.' });
                    return;
                }

                // Block redeeming a pre-issued OTP on another device while locked inside an active exam
                const lockedSession = await Session.findOne({ userId: cleanId, isExamLocked: true });
                if (lockedSession) {
                    res.status(403).json({
                        error: 'Access Denied: You are currently locked inside an active exam session. Contact the exam coordinator.'
                    });
                    return;
                }

                const sessionId = authService.generateSessionId();
                const accessToken = authService.generateAccessToken({ userId: cleanId, role: 'STUDENT', sessionId });
                const refreshToken = authService.generateRefreshToken({ userId: cleanId, role: 'STUDENT' });
                const refreshTokenHash = authService.hashToken(refreshToken);

                // Single session: delete old, create new with hashed refresh token
                await Session.deleteMany({ userId: cleanId });
                await Session.create({
                    userId: cleanId,
                    role: 'STUDENT',
                    sessionId,
                    refreshTokenHash,
                    lastSeen: new Date()
                });

                res.json({
                    message: 'Login successful',
                    accessToken,
                    refreshToken,
                    user: {
                        cpId: cleanId,
                        name: `${student.firstName} ${student.lastName}`,
                        role: 'STUDENT'
                    }
                });
                return;
            }

            // ── Teacher / Admin password flow ──
            if (!password) {
                res.status(400).json({ error: 'Password is required' });
                return;
            }

            let user;
            if (identifier.includes('@')) {
                user = await User.findOne({ email: identifier.trim().toLowerCase() });
            } else {
                user = await User.findOne({ cpId: cleanId });
            }

            if (!user || !user.password) {
                res.status(401).json({ error: 'Invalid credentials' });
                return;
            }
            if (!authService.verifyPassword(password, user.password)) {
                res.status(401).json({ error: 'Incorrect password' });
                return;
            }

            const sessionId = authService.generateSessionId();
            const accessToken = authService.generateAccessToken({ userId: user.cpId, role: user.role, sessionId });
            const refreshToken = authService.generateRefreshToken({ userId: user.cpId, role: user.role });
            const hashedRefresh = authService.hashToken(refreshToken);

            // Single session: delete old, create new
            await Session.deleteMany({ userId: user.cpId });
            await Session.create({ userId: user.cpId, role: user.role, sessionId, refreshTokenHash: hashedRefresh, lastSeen: new Date() });

            // Store hashed refresh token & transparently upgrade legacy SHA-256 password hash to bcryptjs
            const userUpdate: any = { refreshToken: hashedRefresh };
            if (authService.needsPasswordUpgrade(user.password)) {
                userUpdate.password = authService.hashPassword(password);
            }
            await User.updateOne({ cpId: user.cpId }, userUpdate);

            res.json({
                message: 'Login successful',
                accessToken,
                refreshToken,
                user: {
                    cpId: user.cpId,
                    name: user.name,
                    role: user.role,
                    email: user.email,
                    subject: user.subject
                }
            });

        } catch (error: any) {
            console.error('Login Verify Error:', error);
            res.status(500).json({ error: error.message || 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Refresh — silently renew access token (no OTP needed)
    // ─────────────────────────────────────────────────────────────
    async refresh(req: Request, res: Response): Promise<void> {
        try {
            const { refreshToken } = req.body;
            if (!refreshToken) {
                res.status(400).json({ error: 'Refresh token is required' });
                return;
            }

            let payload: { userId: string; role: string };
            try {
                payload = authService.verifyRefreshToken(refreshToken);
            } catch {
                res.status(401).json({ error: 'Invalid or expired refresh token. Please log in again.' });
                return;
            }

            // Validate session still exists
            const session = await Session.findOne({ userId: payload.userId });
            if (!session) {
                res.status(401).json({ error: 'Session expired. Please log in again.' });
                return;
            }

            const hashedIncoming = authService.hashToken(refreshToken);

            // For teachers/admins: validate stored refresh token
            if (payload.role !== 'STUDENT') {
                const user = await User.findOne({ cpId: payload.userId });
                if (!user || !user.refreshToken) {
                    res.status(401).json({ error: 'Session not found. Please log in again.' });
                    return;
                }
                if (hashedIncoming !== user.refreshToken) {
                    res.status(401).json({ error: 'Token mismatch. Please log in again.' });
                    return;
                }
            } else {
                // For students: enforce hashed refresh-token binding & rotation (blocks shared proxy tokens)
                if (session.refreshTokenHash) {
                    if (hashedIncoming !== session.refreshTokenHash) {
                        res.status(401).json({ error: 'SESSION_TERMINATED', message: 'Refresh token mismatch. Please log in again.' });
                        return;
                    }
                } else if (session.isExamLocked) {
                    // Reject unhashed pre-deploy tokens during an active locked exam
                    res.status(401).json({ error: 'Session verification required. Contact the exam coordinator.' });
                    return;
                }
            }

            // Issue new access token + rotated refresh token bound to the current sessionId
            const newAccessToken = authService.generateAccessToken({
                userId: payload.userId,
                role: payload.role,
                sessionId: session.sessionId
            });
            const newRefreshToken = authService.generateRefreshToken({
                userId: payload.userId,
                role: payload.role,
            });
            const newRefreshHash = authService.hashToken(newRefreshToken);

            if (payload.role !== 'STUDENT') {
                await User.updateOne({ cpId: payload.userId }, { refreshToken: newRefreshHash });
            }
            await Session.updateOne(
                { _id: session._id },
                { lastSeen: new Date(), refreshTokenHash: newRefreshHash }
            );

            res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken });

        } catch (error: any) {
            console.error('Refresh Error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Logout — invalidate session and refresh token
    // ─────────────────────────────────────────────────────────────
    async logout(req: Request, res: Response): Promise<void> {
        try {
            const userId = (req as any).user?.userId;
            const role = (req as any).user?.role;
            if (userId) {
                // Prevent students from clearing an active exam lock via logout
                if (role === 'STUDENT') {
                    const locked = await Session.findOne({ userId, isExamLocked: true });
                    if (locked) {
                        res.status(403).json({
                            error: 'Logout is disabled while your exam session is active. Submit your exam or contact the coordinator.'
                        });
                        return;
                    }
                }
                await Session.deleteMany({ userId });
                await User.updateOne({ cpId: userId }, { $unset: { refreshToken: 1 } });
            }
            res.json({ message: 'Logged out successfully' });
        } catch (error: any) {
            res.status(500).json({ error: 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Forgot Password Step 1: Request OTP / Verification Code via Email
    // ─────────────────────────────────────────────────────────────
    async forgotPasswordInit(req: Request, res: Response): Promise<void> {
        try {
            const { identifier } = req.body;
            if (!identifier) {
                res.status(400).json({ error: 'Identifier (CP ID or Email) is required' });
                return;
            }

            const cleanId = identifier.trim();
            let user;
            if (cleanId.includes('@')) {
                user = await User.findOne({ email: cleanId.toLowerCase() });
            } else {
                user = await User.findOne({ cpId: cleanId.toUpperCase() });
            }

            if (!user || !user.email) {
                res.status(404).json({ error: 'No active account found with that ID or email.' });
                return;
            }
            if (!user.isActive) {
                res.status(403).json({ error: 'Your account has been deactivated. Contact the admin.' });
                return;
            }

            // Generate 6-digit verification code
            const otpCode = authService.generateOtp();
            const expiresAt = new Date(Date.now() + 10 * 60_000); // 10 minutes

            await Otp.deleteMany({ identifier: user.cpId });
            await Otp.create({
                identifier: user.cpId,
                otp: otpCode,
                expiresAt,
                lastSentAt: new Date(),
                resendCount: 0,
            });

            const emailSent = await emailService.sendPasswordResetEmail({
                email: user.email,
                name: user.name,
                otpCode,
            });

            if (!emailSent) {
                res.status(500).json({ error: 'Failed to send verification code email. Please try again or check SMTP configuration.' });
                return;
            }

            // Mask email for display
            const parts = user.email.split('@');
            const maskedEmail = parts[0].slice(0, 2) + '****@' + parts[1];

            res.json({
                nextStep: 'RESET_PASSWORD',
                message: `A 6-digit verification code has been sent to your registered email (${maskedEmail}).`,
                cpId: user.cpId,
                email: maskedEmail,
            });
        } catch (error: any) {
            console.error('Forgot Password Init Error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Forgot Password Step 2: Verify OTP and Reset Password
    // ─────────────────────────────────────────────────────────────
    async forgotPasswordVerify(req: Request, res: Response): Promise<void> {
        try {
            const { cpId, otp, newPassword } = req.body;
            if (!cpId || !otp || !newPassword) {
                res.status(400).json({ error: 'CP ID, OTP code, and new password are required' });
                return;
            }

            if (newPassword.length < 6) {
                res.status(400).json({ error: 'Password must be at least 6 characters long' });
                return;
            }

            const otpRecord = await Otp.findOne({
                identifier: cpId.trim().toUpperCase(),
                expiresAt: { $gt: new Date() }
            }).sort({ createdAt: -1 });

            if (!otpRecord) {
                res.status(401).json({ error: 'Invalid or expired verification code. Please check and try again.' });
                return;
            }

            const attempts = otpRecord.attempts ?? 0;
            if (attempts >= 5) {
                await Otp.deleteOne({ _id: otpRecord._id });
                res.status(429).json({ error: 'Too many invalid attempts. Please request a new verification code.' });
                return;
            }

            if (otpRecord.otp !== otp.trim()) {
                const nextAttempts = attempts + 1;
                if (nextAttempts >= 5) {
                    await Otp.deleteOne({ _id: otpRecord._id });
                    res.status(429).json({ error: 'Too many invalid attempts. Code invalidated — please request a new one.' });
                } else {
                    await Otp.updateOne({ _id: otpRecord._id }, { $inc: { attempts: 1 } });
                    res.status(401).json({ error: `Invalid verification code. ${5 - nextAttempts} attempt(s) remaining.` });
                }
                return;
            }

            // Consume OTP
            await Otp.deleteOne({ _id: otpRecord._id });

            const hashedPassword = authService.hashPassword(newPassword);
            await User.findOneAndUpdate(
                { cpId: cpId.trim().toUpperCase() },
                { $set: { password: hashedPassword }, $unset: { refreshToken: 1 } }
            );

            // Also invalidate any existing active sessions
            await Session.deleteMany({ userId: cpId.trim().toUpperCase() });

            res.json({
                message: 'Password reset successfully! You can now log in with your new password.'
            });
        } catch (error: any) {
            console.error('Forgot Password Verify Error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Admin: Get all active OTPs with student / user details & substring search
    // ─────────────────────────────────────────────────────────────
    async getActiveOtps(req: Request, res: Response): Promise<void> {
        try {
            const { search } = req.query;
            let filter: any = { expiresAt: { $gt: new Date() } };

            if (search && typeof search === 'string' && search.trim()) {
                const term = search.trim();
                // Match CP ID substring
                filter.identifier = { $regex: term, $options: 'i' };
            }

            const otps = await Otp.find(filter).sort({ createdAt: -1 }).lean();

            // Enrich with Student and User info
            const identifiers = otps.map(o => o.identifier);
            const [students, users] = await Promise.all([
                Student.find({ admissionNumber: { $in: identifiers } }).lean(),
                User.find({ cpId: { $in: identifiers } }).lean(),
            ]);

            const studentMap = new Map(students.map(s => [s.admissionNumber.toUpperCase(), s]));
            const userMap = new Map(users.map(u => [u.cpId.toUpperCase(), u]));

            const enriched = otps.map(otp => {
                const idUpper = otp.identifier.toUpperCase();
                const student = studentMap.get(idUpper);
                const user = userMap.get(idUpper);

                return {
                    _id: otp._id,
                    identifier: otp.identifier,
                    otp: otp.otp,
                    expiresAt: otp.expiresAt,
                    lastSentAt: otp.lastSentAt,
                    resendCount: otp.resendCount,
                    createdAt: otp.createdAt,
                    deliveryStatus: otp.deliveryStatus || 'SENT',
                    deliveryChannel: otp.deliveryChannel || 'WHATSAPP',
                    phoneUsed: otp.phoneUsed || (student ? student.whatsappNumber || '' : ''),
                    deliveryAttempts: otp.deliveryAttempts ?? 0,
                    lastDeliveryError: otp.lastDeliveryError,
                    deliveredAt: otp.deliveredAt,
                    name: student ? `${student.firstName} ${student.lastName}` : (user ? user.name : 'Unknown User'),
                    phone: student ? (student.whatsappNumber || student.phone) : '',
                    role: student ? 'STUDENT' : (user ? user.role : 'UNKNOWN'),
                    cetBucket: student?.cetBucket,
                };
            });

            // If a search query was provided and didn't match the CP ID directly, also check student names
            let result = enriched;
            if (search && typeof search === 'string' && search.trim() && enriched.length === 0) {
                const term = search.trim();
                const matchedStudents = await Student.find({
                    $or: [
                        { firstName: { $regex: term, $options: 'i' } },
                        { lastName: { $regex: term, $options: 'i' } }
                    ]
                }).lean();

                if (matchedStudents.length > 0) {
                    const studentIds = matchedStudents.map(s => s.admissionNumber);
                    const nameMatchedOtps = await Otp.find({
                        identifier: { $in: studentIds },
                        expiresAt: { $gt: new Date() }
                    }).sort({ createdAt: -1 }).lean();

                    const sMap = new Map(matchedStudents.map(s => [s.admissionNumber.toUpperCase(), s]));
                    result = nameMatchedOtps.map(otp => {
                        const s = sMap.get(otp.identifier.toUpperCase());
                        return {
                            _id: otp._id,
                            identifier: otp.identifier,
                            otp: otp.otp,
                            expiresAt: otp.expiresAt,
                            lastSentAt: otp.lastSentAt,
                            resendCount: otp.resendCount,
                            createdAt: otp.createdAt,
                            deliveryStatus: otp.deliveryStatus || 'SENT',
                            deliveryChannel: otp.deliveryChannel || 'WHATSAPP',
                            phoneUsed: otp.phoneUsed || (s ? s.whatsappNumber || '' : ''),
                            deliveryAttempts: otp.deliveryAttempts ?? 0,
                            lastDeliveryError: otp.lastDeliveryError,
                            deliveredAt: otp.deliveredAt,
                            name: s ? `${s.firstName} ${s.lastName}` : 'Unknown Student',
                            phone: s ? (s.whatsappNumber || s.phone) : '',
                            role: 'STUDENT',
                            cetBucket: s?.cetBucket,
                        };
                    });
                }
            }

            res.json({ otps: result });
        } catch (error: any) {
            console.error('getActiveOtps Error:', error);
            res.status(500).json({ error: 'Failed to fetch active OTPs' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Admin: Manually generate an OTP for a student
    // ─────────────────────────────────────────────────────────────
    async generateOtpForStudent(req: Request, res: Response): Promise<void> {
        try {
            const { identifier } = req.body;
            if (!identifier || typeof identifier !== 'string') {
                res.status(400).json({ error: 'Identifier (CP ID) is required' });
                return;
            }

            const cleanId = identifier.trim().toUpperCase();

            // Find student by exact CP ID or partial match
            let student = await Student.findOne({ admissionNumber: cleanId });
            if (!student) {
                student = await Student.findOne({ admissionNumber: { $regex: cleanId, $options: 'i' } });
            }

            if (!student) {
                res.status(404).json({ error: `Student with CP ID "${cleanId}" not found.` });
                return;
            }

            const otpCode = authService.generateOtp();
            const expiresAt = new Date(Date.now() + 10 * 60_000); // 10 minutes for admin generated
            const phoneUsed = normalizeWhatsAppPhone(student.whatsappNumber) || undefined;

            await Otp.deleteMany({ identifier: student.admissionNumber });
            const newOtp = await Otp.create({
                identifier: student.admissionNumber,
                otp: otpCode,
                expiresAt,
                lastSentAt: new Date(),
                resendCount: 0,
                attempts: 0,
                deliveryStatus: phoneUsed ? 'QUEUED' : 'FAILED',
                deliveryChannel: phoneUsed ? 'WHATSAPP' : 'ADMIN',
                phoneUsed,
                deliveryAttempts: 0,
                nextRetryAt: new Date(),
                lastDeliveryError: phoneUsed ? undefined : 'No valid registered WhatsApp number on student record',
            });

            if (phoneUsed) {
                otpDeliveryService.kickOtp(newOtp._id.toString());
            }

            res.json({
                message: `New OTP generated successfully for ${student.firstName} ${student.lastName} (${student.admissionNumber})`,
                otp: {
                    _id: newOtp._id,
                    identifier: student.admissionNumber,
                    otp: otpCode,
                    expiresAt,
                    createdAt: newOtp.createdAt,
                    deliveryStatus: newOtp.deliveryStatus,
                    deliveryChannel: newOtp.deliveryChannel,
                    phoneUsed,
                    name: `${student.firstName} ${student.lastName}`,
                    phone: student.whatsappNumber || student.phone,
                    role: 'STUDENT',
                    cetBucket: student.cetBucket,
                }
            });
        } catch (error: any) {
            console.error('generateOtpForStudent Error:', error);
            res.status(500).json({ error: error.message || 'Failed to generate OTP' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Admin: Delete / Invalidate an OTP
    // ─────────────────────────────────────────────────────────────
    async deleteOtp(req: Request, res: Response): Promise<void> {
        try {
            const { id } = req.params;
            await Otp.findByIdAndDelete(id);
            res.json({ message: 'OTP invalidated successfully' });
        } catch (error: any) {
            res.status(500).json({ error: 'Failed to invalidate OTP' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Admin: Re-queue WhatsApp delivery for an active OTP (registered WhatsApp number only)
    // ─────────────────────────────────────────────────────────────
    async retryOtpDelivery(req: Request, res: Response): Promise<void> {
        try {
            const { id } = req.params;

            const otpDoc = await Otp.findById(id);
            if (!otpDoc) {
                res.status(404).json({ error: 'OTP record not found or expired' });
                return;
            }
            if (otpDoc.expiresAt <= new Date()) {
                res.status(400).json({ error: 'OTP has already expired. Generate a fresh OTP instead.' });
                return;
            }

            const student = await Student.findOne({ admissionNumber: otpDoc.identifier }).lean();
            const targetPhone = normalizeWhatsAppPhone(student?.whatsappNumber) || otpDoc.phoneUsed;
            if (!targetPhone) {
                res.status(400).json({ error: 'No valid registered WhatsApp number found for this student.' });
                return;
            }

            await Otp.updateOne(
                { _id: otpDoc._id },
                {
                    $set: {
                        phoneUsed: targetPhone,
                        deliveryChannel: 'WHATSAPP',
                        deliveryStatus: 'QUEUED',
                        deliveryAttempts: 0,
                        nextRetryAt: new Date(),
                        lastDeliveryError: undefined,
                    },
                }
            );

            otpDeliveryService.kickOtp(otpDoc._id.toString());
            res.json({ message: `OTP re-queued for WhatsApp delivery to ${targetPhone}.` });
        } catch (error: any) {
            console.error('retryOtpDelivery Error:', error);
            res.status(500).json({ error: 'Failed to retry OTP delivery' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Admin: Recent blocked / failed OTP login events (last 24h)
    // ─────────────────────────────────────────────────────────────
    async getOtpEvents(_req: Request, res: Response): Promise<void> {
        try {
            const events = await OtpEvent.find({ expiresAt: { $gt: new Date() } })
                .sort({ createdAt: -1 })
                .limit(50)
                .lean();
            res.json({ events });
        } catch (error: any) {
            console.error('getOtpEvents Error:', error);
            res.status(500).json({ error: 'Failed to load OTP events' });
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Meta WhatsApp Webhook Verification (GET)
    // ─────────────────────────────────────────────────────────────
    verifyWhatsAppWebhook(req: Request, res: Response): void {
        const mode = req.query['hub.mode'];
        const token = req.query['hub.verify_token'];
        const challenge = req.query['hub.challenge'];
        const expectedToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();

        if (!expectedToken) {
            res.status(503).send('WHATSAPP_WEBHOOK_VERIFY_TOKEN not configured');
            return;
        }
        if (mode === 'subscribe' && token === expectedToken) {
            res.status(200).send(String(challenge || ''));
            return;
        }
        res.sendStatus(403);
    }

    // ─────────────────────────────────────────────────────────────
    // Meta WhatsApp Delivery Status Webhook (POST)
    // ─────────────────────────────────────────────────────────────
    async receiveWhatsAppWebhook(req: Request, res: Response): Promise<void> {
        const sig = req.header('x-hub-signature-256');
        const rawBody = (req as any).rawBody as Buffer | undefined;
        if (!otpDeliveryService.verifyMetaSignature(rawBody, sig)) {
            res.sendStatus(403);
            return;
        }
        // Always acknowledge Meta quickly (within 5s) before async DB update
        res.sendStatus(200);
        otpDeliveryService.handleMetaWebhook(req.body).catch((err) => {
            console.error('[WhatsApp Webhook] Processing error:', err?.message || err);
        });
    }
}

export const authController = new AuthController();
