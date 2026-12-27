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

// Admin OTP routes
router.get('/admin/otps', authenticate, requireRole(['ADMIN']), (req, res) => authController.getActiveOtps(req, res));
router.post('/admin/otps/generate', authenticate, requireRole(['ADMIN']), (req, res) => authController.generateOtpForStudent(req, res));
router.delete('/admin/otps/:id', authenticate, requireRole(['ADMIN']), (req, res) => authController.deleteOtp(req, res));

export default router;
