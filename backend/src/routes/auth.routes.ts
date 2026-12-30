import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();

router.post('/login-init', authController.loginInit);
router.post('/login-verify', authController.loginVerify);
router.post('/forgot-password-init', authController.forgotPasswordInit);
router.post('/forgot-password-verify', authController.forgotPasswordVerify);
router.post('/refresh', authController.refresh);
router.post('/logout', authenticate, authController.logout);

// Meta WhatsApp Cloud API delivery webhook (public, verified by token / optional HMAC signature)
router.get('/webhooks/whatsapp', (req, res) => authController.verifyWhatsAppWebhook(req, res));
router.post('/webhooks/whatsapp', (req, res) => authController.receiveWhatsAppWebhook(req, res));

// Admin OTP routes
router.get('/admin/otps', authenticate, requireRole(['ADMIN']), (req, res) => authController.getActiveOtps(req, res));
router.get('/admin/otp-events', authenticate, requireRole(['ADMIN']), (req, res) => authController.getOtpEvents(req, res));
router.post('/admin/otps/generate', authenticate, requireRole(['ADMIN']), (req, res) => authController.generateOtpForStudent(req, res));
router.post('/admin/otps/:id/retry', authenticate, requireRole(['ADMIN']), (req, res) => authController.retryOtpDelivery(req, res));
router.delete('/admin/otps/:id', authenticate, requireRole(['ADMIN']), (req, res) => authController.deleteOtp(req, res));

export default router;
