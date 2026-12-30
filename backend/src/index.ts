import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { connectDB } from './config/db';
import authRoutes from './routes/auth.routes';
import setupRoutes from './routes/setup.routes';
import teacherRoutes from './routes/teacher.routes';
import assistantRoutes from './routes/assistant.routes';
import classRoutes from './routes/class.routes';
import examRoutes from './routes/exam.routes';
import studentRoutes from './routes/student.routes';
import liveExamRoutes from './routes/liveExam.routes';
import uploadRoutes from './routes/upload.routes';
import directoryRoutes from './routes/directory.routes';
import mhtcetRoutes from './routes/mhtcet.routes';
import { seedMHTCETReferenceData } from './services/mhtcetSeeder.service';

dotenv.config();

const app = express();
app.set('trust proxy', 1); // Accurate client IPs behind EC2/nginx reverse proxy

// Security headers
app.use(helmet());

// CORS — strict allowlist when CORS_ORIGIN is configured; warn loudly otherwise so EC2 stays up
const configuredOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

if (configuredOrigins.length > 0 && !configuredOrigins.includes('*')) {
    app.use(
        cors({
            origin: (origin, callback) => {
                if (!origin || configuredOrigins.includes(origin)) {
                    callback(null, true);
                } else {
                    callback(new Error(`CORS: Origin ${origin} not allowed`));
                }
            },
            credentials: true,
        })
    );
} else {
    if (process.env.NODE_ENV === 'production') {
        console.warn('[Security] WARNING: CORS_ORIGIN is not set in production. Set it in .env to restrict origins.');
    }
    app.use(cors());
}

app.use(
    express.json({
        limit: '5mb',
        verify: (req: any, _res, buf) => {
            if (req.originalUrl && req.originalUrl.includes('/webhooks/whatsapp')) {
                req.rawBody = buf;
            }
        },
    })
);
app.use(morgan('dev')); // Log all incoming requests

// Shared-Wi-Fi-safe rate limiting:
// Strict on auth endpoints (keyed by IPv6-safe ipKeyGenerator + identifier so hall students don't collide),
// generous on normal API traffic.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
        const ipKey = ipKeyGenerator(req.ip || '127.0.0.1');
        const id = String(req.body?.identifier || req.body?.cpId || '').trim().toUpperCase();
        return `${ipKey}:${id || 'anon'}`;
    },
    message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
});

const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25000, // Handles 200+ students sharing one institute Wi-Fi NAT IP (heartbeats + saves + logins)
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health' || req.path.includes('/webhooks/whatsapp'),
});

app.use(globalLimiter);

// Routes
app.use('/api/auth/login-init', authLimiter);
app.use('/api/auth/login-verify', authLimiter);
app.use('/api/auth/forgot-password-init', authLimiter);
app.use('/api/auth/forgot-password-verify', authLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/setup', setupRoutes);
app.use('/api/teachers', teacherRoutes);
app.use('/api/assistants', assistantRoutes);
app.use('/api/classes', classRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/live-exams', liveExamRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/directory', directoryRoutes);
app.use('/api/mhtcet', mhtcetRoutes);

app.get('/health', (req, res) => {
    res.json({ status: 'OK', service: 'Portal API' });
});

import { autoEndExams } from './controllers/liveExam.controller';
import { otpDeliveryService } from './services/otpDelivery.service';

const PORT = process.env.PORT || 4000;

connectDB().then(() => {
    seedMHTCETReferenceData().catch((err) =>
        console.error('MHT-CET reference seeder error:', err)
    );
    app.listen(PORT, () => {
        console.log(`Portal Backend Server running on port ${PORT}`);
        
        // Check for exams that have reached their time limit and end them automatically every 15 seconds
        setInterval(() => {
            autoEndExams();
        }, 15000);

        // Start MongoDB-backed WhatsApp OTP delivery & retry worker (lightweight, 4s tick)
        otpDeliveryService.startWorker();
    });
});
