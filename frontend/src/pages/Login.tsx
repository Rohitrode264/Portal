import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

type LoginStep = 'IDENTIFIER' | 'PASSWORD' | 'OTP' | 'FORGOT_INIT' | 'FORGOT_VERIFY';

function StaticMaterialRipples() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      <svg
        viewBox="0 0 80 64"
        className="absolute top-6 right-6 w-16 h-12 text-outline-variant/80"
        fill="currentColor"
      >
        {[0, 1, 2, 3, 4].map((col) =>
          [0, 1, 2, 3].map((row) => (
            <circle
              key={`${col}-${row}`}
              cx={8 + col * 16}
              cy={8 + row * 16}
              r="1.5"
              opacity={0.55 - col * 0.08}
            />
          ))
        )}
      </svg>

      <svg
        viewBox="0 0 380 380"
        className="absolute -bottom-24 -right-24 w-[320px] h-[320px]"
        fill="none"
      >
        <circle cx="220" cy="220" r="150" className="stroke-primary/15" strokeWidth="1.25" />
        <circle cx="220" cy="220" r="112" className="stroke-primary/20" strokeWidth="1.25" />
        <circle cx="220" cy="220" r="74" className="fill-primary-container/50 stroke-primary/25" strokeWidth="1.25" />
        <circle cx="220" cy="220" r="34" className="fill-primary/15" />
      </svg>
    </div>
  );
}

export function LoginPage() {
  const [step, setStep] = useState<LoginStep>('IDENTIFIER');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [isLoading, setIsLoading] = useState(false);
  const [userData, setUserData] = useState<{
    name?: string;
    role?: string;
    message: string;
    alreadySent?: boolean;
    deliveryWarning?: boolean;
    deliveryStatus?: string;
    cpId?: string;
  } | null>(null);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  const { login, isAuthenticated } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    const t = setInterval(() => {
      setResendCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCountdown]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    if ((step === 'OTP' || step === 'FORGOT_VERIFY') && otpRefs.current[0]) {
      otpRefs.current[0].focus();
    }
  }, [step]);

  const handleInitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) return;
    try {
      setIsLoading(true);
      setErrorMessage('');
      const res = await api.post('/auth/login-init', { identifier });
      const { nextStep, message, name, role, alreadySent, deliveryWarning, deliveryStatus, resendWaitSeconds } = res.data;
      setUserData({ name, role, message, alreadySent, deliveryWarning, deliveryStatus });
      setStep(nextStep);
      if (typeof resendWaitSeconds === 'number' && resendWaitSeconds > 0) {
        setResendCountdown(resendWaitSeconds);
      }
      if (deliveryWarning) {
        toast.error('WhatsApp delivery may be delayed — check with coordinator if not received.');
      } else if (alreadySent) {
        toast.success('An active OTP is already on its way to your WhatsApp!');
      }
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'User not found. Please check your CP ID.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotInit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) return;
    try {
      setIsLoading(true);
      setErrorMessage('');
      const res = await api.post('/auth/forgot-password-init', { identifier });
      toast.success(res.data.message);
      setUserData((prev) => ({ ...(prev || {}), message: res.data.message, cpId: res.data.cpId }));
      setStep('FORGOT_VERIFY');
      setOtp(['', '', '', '', '', '']);
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'No active account found with that ID or email.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsLoading(true);
      setErrorMessage('');
      const otpCode = otp.join('');
      if (otpCode.length !== 6) {
        toast.error('Enter a valid 6-digit verification code');
        return;
      }
      if (newPassword.length < 6) {
        toast.error('Password must be at least 6 characters');
        return;
      }
      const res = await api.post('/auth/forgot-password-verify', {
        cpId: userData?.cpId || identifier,
        otp: otpCode,
        newPassword,
      });
      toast.success(res.data.message);
      setStep('PASSWORD');
      setPassword('');
      setNewPassword('');
      setOtp(['', '', '', '', '', '']);
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Invalid or expired verification code.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setIsLoading(true);
      setErrorMessage('');
      const payload: Record<string, string> = { identifier };
      if (step === 'PASSWORD') {
        payload.password = password;
      } else if (step === 'OTP') {
        payload.otp = otp.join('');
        if (payload.otp.length !== 6) {
          toast.error('Enter a valid 6-digit OTP');
          return;
        }
      }
      const res = await api.post('/auth/login-verify', payload);
      login(res.data.user, res.data.accessToken || res.data.token, res.data.refreshToken);
      toast.success(`Welcome, ${res.data.user.name.split(' ')[0]}!`);
      navigate('/dashboard');
    } catch (error: unknown) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Invalid credentials or expired OTP.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '');
    if (digits.length > 1) {
      const newOtp = ['', '', '', '', '', ''];
      digits.slice(0, 6).split('').forEach((c, i) => { newOtp[i] = c; });
      setOtp(newOtp);
      otpRefs.current[Math.min(digits.length, 5)]?.focus();
      return;
    }

    const singleDigit = digits.slice(-1);
    const newOtp = [...otp];
    newOtp[index] = singleDigit;
    setOtp(newOtp);
    if (singleDigit && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      e.preventDefault();
      const newOtp = [...otp];
      newOtp[index - 1] = '';
      setOtp(newOtp);
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!digits) return;
    const newOtp = ['', '', '', '', '', ''];
    digits.split('').forEach((c, i) => { newOtp[i] = c; });
    setOtp(newOtp);
    otpRefs.current[Math.min(digits.length, 5)]?.focus();
  };

  const handleBack = () => {
    setErrorMessage('');
    if (step === 'FORGOT_VERIFY') setStep('FORGOT_INIT');
    else if (step === 'FORGOT_INIT') setStep('PASSWORD');
    else setStep('IDENTIFIER');
  };

  return (
    <div className="relative min-h-dvh w-full bg-surface text-on-surface flex flex-col justify-center px-4 py-8 sm:px-6 overflow-x-clip">
      {/* Subtle ambient illumination */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[520px] rounded-full bg-primary/[0.06] blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-[900px] mx-auto">
        {/* Top Utility Theme Toggle */}
        <div className="flex items-center justify-end mb-3 px-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-surface-container-lowest border border-outline-variant text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
            <span>{isDark ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        {/* Google M3 Two-Column Editorial Card */}
        <main className="relative overflow-hidden rounded-[28px] bg-surface-container-lowest border border-outline-variant shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_44px_rgba(16,24,40,0.08)]">
          <div className="h-[3px] w-full bg-transparent overflow-hidden">
            {isLoading && <div className="h-full w-full bg-primary/85 animate-pulse" />}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Left Editorial Brand Panel */}
            <div className="md:col-span-5 relative overflow-hidden bg-surface-container-low/90 border-b md:border-b-0 md:border-r border-outline-variant/70 p-6 sm:p-8 md:p-10 flex flex-col justify-between">
              <StaticMaterialRipples />

              <div className="relative z-10">
                <div className="flex items-center gap-3 mb-6 md:mb-8">
                  <img
                    src="/images/merit_logo.png"
                    alt="Merit"
                    className="w-12 h-12 rounded-xl object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-base font-bold tracking-tight text-on-surface leading-tight truncate">
                      Merit
                    </p>
                    <p className="text-[10.5px] font-semibold text-on-surface-variant uppercase tracking-wider mt-0.5 truncate">
                      By New Career Point
                    </p>
                  </div>
                </div>

                {step !== 'IDENTIFIER' && (
                  <button
                    type="button"
                    onClick={handleBack}
                    aria-label="Go back"
                    className="mb-4 w-9 h-9 rounded-full bg-surface-container-lowest border border-outline-variant flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={16} />
                  </button>
                )}

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`hdr-${step}`}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18 }}
                  >
                    <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-on-surface leading-[1.15]">
                      {step === 'IDENTIFIER' && 'Sign in'}
                      {step === 'PASSWORD' && `Hi, ${userData?.name?.split(' ')[0] || 'there'}`}
                      {step === 'OTP' && 'Check WhatsApp'}
                      {step === 'FORGOT_INIT' && 'Reset password'}
                      {step === 'FORGOT_VERIFY' && 'Verify & reset'}
                    </h1>
                    <p className="mt-2.5 text-sm text-on-surface-variant leading-relaxed">
                      {step === 'IDENTIFIER' && 'Use your CP ID or registered email to continue to Merit.'}
                      {step === 'PASSWORD' && 'Enter your password to access your account.'}
                      {step === 'OTP' && (userData?.message || 'Enter the 6-digit OTP sent to your registered WhatsApp number.')}
                      {step === 'FORGOT_INIT' && 'Enter your registered CP ID or email to receive a reset code.'}
                      {step === 'FORGOT_VERIFY' && (userData?.message || 'Enter the 6-digit code and choose a new password.')}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="hidden md:flex relative z-10 flex-col gap-2 mt-12 pt-5 border-t border-outline-variant/60">
                <p className="text-xs font-medium text-on-surface">
                  MHT-CET Tests · Question Bank · Analytics
                </p>
                <div className="flex items-center gap-2 text-xs text-on-surface-variant">
                  <ShieldCheck size={14} className="text-primary shrink-0" />
                  <span>Synced with New Career Point</span>
                </div>
              </div>
            </div>

            {/* Right Form Panel */}
            <div className="md:col-span-7 p-6 sm:p-8 md:p-10 flex flex-col justify-center">
              {userData?.deliveryWarning && step === 'OTP' && (
                <div className="mb-4 bg-warning-container border border-warning/30 text-on-warning-container text-xs p-3.5 rounded-2xl font-medium flex items-center gap-2.5">
                  <AlertCircle size={16} className="shrink-0 text-warning" />
                  <span>
                    WhatsApp delivery ran into a delay. Wait a moment, tap Resend OTP below, or ask your exam coordinator for your code.
                  </span>
                </div>
              )}

              {userData?.alreadySent && !userData?.deliveryWarning && step === 'OTP' && (
                <div className="mb-4 bg-primary-container/60 border border-primary/25 text-on-primary-container text-xs p-3.5 rounded-2xl font-medium flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-primary animate-ping shrink-0" />
                  An active OTP is already on your WhatsApp! Enter it below to continue.
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-error-container text-on-error-container text-xs font-semibold"
                >
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-error" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <AnimatePresence mode="wait">
                {step === 'IDENTIFIER' && (
                  <motion.form
                    key="f-id"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleInitLogin}
                    className="space-y-5"
                  >
                    <Input
                      label="CP ID or Email"
                      placeholder="e.g. CP20264960 or email@example.com"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      autoComplete="username"
                      autoFocus
                    />
                    <div className="flex items-center justify-end pt-2">
                      <Button
                        type="submit"
                        isLoading={isLoading}
                        disabled={!identifier.trim()}
                        className="w-full sm:w-auto sm:min-w-[132px]"
                        rightIcon={<ArrowRight size={15} />}
                      >
                        Continue
                      </Button>
                    </div>
                  </motion.form>
                )}

                {step === 'PASSWORD' && (
                  <motion.form
                    key="f-pw"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleVerifyLogin}
                    className="space-y-5"
                  >
                    <div className="relative">
                      <Input
                        label="Password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        className="pr-12"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 bottom-[5px] w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container cursor-pointer"
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                    <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStep('FORGOT_INIT')}
                        className="text-xs font-semibold text-primary hover:bg-primary/10 px-3 py-2 sm:-ml-3 rounded-full transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                      <Button
                        type="submit"
                        isLoading={isLoading}
                        disabled={!password}
                        className="w-full sm:w-auto sm:min-w-[132px]"
                        rightIcon={<ArrowRight size={15} />}
                      >
                        Sign in
                      </Button>
                    </div>
                  </motion.form>
                )}

                {step === 'OTP' && (
                  <motion.form
                    key="f-otp"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleVerifyLogin();
                    }}
                    className="space-y-6"
                  >
                    <div className="flex justify-center gap-2 sm:gap-2.5">
                      {otp.map((digit, i) => (
                        <input
                          key={i}
                          ref={(el) => { otpRefs.current[i] = el; }}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleOtpChange(i, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(i, e)}
                          onPaste={handleOtpPaste}
                          onFocus={(e) => e.target.select()}
                          className="w-11 sm:w-12 h-13 sm:h-14 text-center text-xl font-bold border border-outline-variant rounded-2xl bg-surface-container-low text-on-surface focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none transition-all"
                        />
                      ))}
                    </div>
                    <div className="space-y-3">
                      <Button
                        type="submit"
                        isLoading={isLoading}
                        disabled={otp.join('').length !== 6}
                        className="w-full"
                      >
                        Verify &amp; Sign in
                      </Button>
                      <p className="text-center text-xs text-on-surface-variant">
                        Didn&apos;t receive it?{' '}
                        {resendCountdown > 0 ? (
                          <span className="font-mono font-semibold text-on-surface-variant">
                            Resend OTP in {resendCountdown}s
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={handleInitLogin}
                            disabled={isLoading}
                            className="text-primary font-semibold hover:underline cursor-pointer disabled:opacity-50"
                          >
                            Resend OTP
                          </button>
                        )}
                      </p>
                    </div>
                  </motion.form>
                )}

                {step === 'FORGOT_INIT' && (
                  <motion.form
                    key="f-forgot-init"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleForgotInit}
                    className="space-y-5"
                  >
                    <Input
                      label="CP ID or Registered Email"
                      placeholder="e.g. CPT00001 or name@example.com"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      autoFocus
                    />
                    <div className="flex justify-end pt-2">
                      <Button
                        type="submit"
                        isLoading={isLoading}
                        disabled={!identifier.trim()}
                        className="w-full sm:w-auto"
                      >
                        Send Verification Code
                      </Button>
                    </div>
                  </motion.form>
                )}

                {step === 'FORGOT_VERIFY' && (
                  <motion.form
                    key="f-forgot-verify"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleForgotVerify}
                    className="space-y-5"
                  >
                    <div className="space-y-2">
                      <label className="block text-[13px] font-medium text-on-surface-variant">
                        6-Digit Verification Code
                      </label>
                      <div className="flex justify-center gap-2 sm:gap-2.5">
                        {otp.map((digit, i) => (
                          <input
                            key={i}
                            ref={(el) => { otpRefs.current[i] = el; }}
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={digit}
                            onChange={(e) => handleOtpChange(i, e.target.value)}
                            onKeyDown={(e) => handleOtpKeyDown(i, e)}
                            onPaste={handleOtpPaste}
                            onFocus={(e) => e.target.select()}
                            className="w-11 sm:w-12 h-13 sm:h-14 text-center text-xl font-bold border border-outline-variant rounded-2xl bg-surface-container-low text-on-surface focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none transition-all"
                          />
                        ))}
                      </div>
                    </div>

                    <Input
                      label="New Password"
                      type="password"
                      placeholder="At least 6 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />

                    <div className="space-y-3 pt-1">
                      <Button
                        type="submit"
                        isLoading={isLoading}
                        disabled={otp.join('').length !== 6 || newPassword.length < 6}
                        className="w-full"
                      >
                        Reset Password
                      </Button>
                      <p className="text-center text-xs text-on-surface-variant">
                        Didn&apos;t get code?{' '}
                        <button
                          type="button"
                          onClick={handleForgotInit}
                          className="text-primary font-semibold hover:underline cursor-pointer"
                        >
                          Resend Code
                        </button>
                      </p>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>

              <p className="mt-8 text-xs text-center text-on-surface-variant leading-relaxed">
                By continuing you agree to our{' '}
                <Link to="/terms" className="text-on-surface font-semibold hover:text-primary transition-colors">
                  Terms
                </Link>
                {' & '}
                <Link to="/privacy" className="text-on-surface font-semibold hover:text-primary transition-colors">
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
