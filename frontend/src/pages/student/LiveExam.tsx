/* eslint-disable */
import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { useNavigate, useParams } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import {
  Loader2,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  X,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Eraser,
  HelpCircle,
  Sun,
  Moon,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { RichTextDisplay } from '../../components/RichTextDisplay';
import NoSleep from 'nosleep.js';

export function LiveExam() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isDark, toggleTheme } = useTheme();
  const { user } = useAuth();
  const [exam, setExam] = useState<any>(null);
  const [sessionData, setSessionData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [approvalStage, setApprovalStage] = useState<'waiting_coordinator' | 'verified_present'>('waiting_coordinator');
  const [activeSubject, setActiveSubject] = useState<string>('');
  const [currentQIdx, setCurrentQIdx] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [markedIds, setMarkedIds] = useState<Set<string>>(new Set());
  const [visitedIds, setVisitedIds] = useState<Set<string>>(new Set());
  const [showMobilePalette, setShowMobilePalette] = useState(false);
  const [paletteVisible, setPaletteVisible] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const sheetTouchStartY = useRef<number | null>(null);
  const [paletteSubjectFilter, setPaletteSubjectFilter] = useState<string>('ALL');
  const [collapsedSubjects, setCollapsedSubjects] = useState<Set<string>>(new Set());
  const [showRules, setShowRules] = useState(true);
  const [showTour, setShowTour] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [tourRect, setTourRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);

  // Tab tracking & dynamic strike limit
  const [warningCount, setWarningCount] = useState(0);
  const [maxStrikes, setMaxStrikes] = useState(3);
  const [isBlurred, setIsBlurred] = useState(false);
  const [isSplitScreen, setIsSplitScreen] = useState(false);
  const [watermarkOffset, setWatermarkOffset] = useState({ x: 0, y: 0, ts: '' });
  const lastViolationAtRef = useRef<number>(0);
  const hasExamLoadedRef = useRef(false);
  const isReportingRef = useRef(false);

  // Subtle moving watermark timestamp (traces screenshots/camera photos to exact student)
  useEffect(() => {
    const updateWm = () => {
      const now = new Date();
      setWatermarkOffset({
        x: Math.floor(Math.random() * 28) - 14,
        y: Math.floor(Math.random() * 24) - 12,
        ts: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      });
    };
    updateWm();
    const t = setInterval(updateWm, 25000);
    return () => clearInterval(t);
  }, []);

  // Orientation-safe screen-ratio check: catches pre-opened split-screen on Android/desktop
  // without breaking normal portrait <-> landscape rotation or browser chrome bars.
  const isLikelySplitScreenNow = useCallback(() => {
    const screenW = window.screen?.availWidth || window.screen?.width || 0;
    const screenH = window.screen?.availHeight || window.screen?.height || 0;
    if (!screenW || !screenH) return false;

    const viewW = window.visualViewport?.width || window.innerWidth;
    const viewH = window.visualViewport?.height || window.innerHeight;
    const viewArea = viewW * viewH;
    const screenArea = screenW * screenH;

    // On mobile/tablet, a legitimate full-screen browser covers ~62%+ of screen area
    // (accounting for status bar + browser address bar). Half-screen split-screen drops below ~52%.
    return viewArea / screenArea < 0.54;
  }, []);

  // Request Fullscreen gracefully on Android Chrome & desktop (skip silently on iPhone Safari)
  const requestAndroidFullscreen = useCallback(() => {
    try {
      const isIphone = /iPhone|iPod/i.test(navigator.userAgent);
      if (isIphone) return;
      const el: any = document.documentElement;
      if (!document.fullscreenElement && typeof el.requestFullscreen === 'function') {
        Promise.resolve(el.requestFullscreen()).catch(() => {});
      }
    } catch {
      // Ignore unsupported fullscreen APIs
    }
  }, []);
  
  // Use NoSleep.js for broad mobile support (works over HTTP and iOS)
  const noSleepRef = useRef<any>(null);

  useEffect(() => {
    noSleepRef.current = new NoSleep();
    return () => {
      if (noSleepRef.current) {
        noSleepRef.current.disable();
      }
    };
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      if (noSleepRef.current && !noSleepRef.current.isEnabled) {
        noSleepRef.current.enable();
      }
    } catch (err: any) {
      console.warn(`Wake Lock error: ${err.message}`);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (noSleepRef.current && noSleepRef.current.isEnabled) {
        noSleepRef.current.disable();
      }
    } catch (err) {
      console.warn('Wake Lock release failed');
    }
  }, []);

  // Heartbeat interval — 20s ± 3s jittered for low t4g.small CPU pressure & burst-free scaling
  useEffect(() => {
    if (!exam || !sessionData) return;
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;

    const ping = async () => {
      try {
        const res = await api.post(`/live-exams/${id}/heartbeat`);
        if (res.data?.ended) {
          toast.error(res.data.message || 'Your exam was concluded by the administrator.', { duration: 6000 });
          releaseWakeLock();
          navigate('/dashboard', { replace: true });
          return;
        }
      } catch (err: any) {
        if (err.response?.status === 400 && err.response?.data?.error?.includes('No active exam session')) {
          toast.error('Your exam session has ended.', { duration: 6000 });
          releaseWakeLock();
          navigate('/dashboard', { replace: true });
          return;
        }
      }
      if (!cancelled) {
        const jitterMs = Math.floor(Math.random() * 6000) - 3000; // 17s..23s
        timeoutId = setTimeout(ping, 20000 + jitterMs);
      }
    };

    const initialJitter = Math.floor(Math.random() * 4000) + 16000;
    timeoutId = setTimeout(ping, initialJitter);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [exam, sessionData, id, navigate, releaseWakeLock]);

  // Tab Switch, Blur, Split-Screen & Fullscreen-Exit Tracker (debounced 1.5s — no double-charging!)
  const handleVisibilityChange = useCallback(async (reason?: string) => {
    const isLeaving = document.hidden || Boolean(reason);
    if (isLeaving) {
      setIsBlurred(true);
      const now = Date.now();
      // Dedupe simultaneous blur + visibilitychange + fullscreenchange events within 1.5s
      if (now - lastViolationAtRef.current < 1500 || isReportingRef.current) {
        return;
      }
      lastViolationAtRef.current = now;
      isReportingRef.current = true;
      try {
        const res = await api.post(`/live-exams/${id}/tab-switch`, {
          reason: reason || (document.hidden ? 'Tab Switch / Background App' : 'Screen Focus Lost'),
        });
        if (res.data?.ignored) return;
        if (res.data?.maxTabSwitches) setMaxStrikes(res.data.maxTabSwitches);
        if (res.data?.autoSubmitted) {
          toast.error(res.data.message, { duration: 10000 });
          releaseWakeLock();
          navigate('/dashboard', { replace: true });
        } else if (typeof res.data?.warningCount === 'number') {
          setWarningCount(res.data.warningCount);
          toast.error(res.data.message, { duration: 5000, icon: '🚨' });
        }
      } catch (err) {
        console.error('Tab switch report failed', err);
      } finally {
        isReportingRef.current = false;
      }
    } else {
      setTimeout(() => {
        if (!document.hidden && !isLikelySplitScreenNow()) {
          setIsBlurred(false);
          if (sessionData?.status === 'IN_PROGRESS') {
            requestWakeLock();
          }
        }
      }, 350);
    }
  }, [id, navigate, sessionData, requestWakeLock, releaseWakeLock, isLikelySplitScreenNow]);

  useEffect(() => {
    if (!exam || !sessionData) return;

    // Immediately detect pre-opened split-screen as soon as exam loads
    if (isLikelySplitScreenNow()) {
      setIsSplitScreen(true);
    }

    const onVisibilityChange = () => handleVisibilityChange();
    document.addEventListener('visibilitychange', onVisibilityChange);

    const handleBlur = () => {
      setIsBlurred(true);
      handleVisibilityChange('Screen Focus Lost / Blur');
    };
    const handleFocus = () => {
      setTimeout(() => {
        if (!document.hidden && !isLikelySplitScreenNow()) {
          setIsBlurred(false);
          if (sessionData?.status === 'IN_PROGRESS') {
            requestWakeLock();
          }
        }
      }, 350);
    };
    const handleResize = () => {
      if (isLikelySplitScreenNow()) {
        if (!isSplitScreen) {
          setIsSplitScreen(true);
          handleVisibilityChange('Split-screen / Window Resize Detected');
        }
      } else {
        setIsSplitScreen(false);
      }
    };
    const handleFullscreenChange = () => {
      const isIphone = /iPhone|iPod/i.test(navigator.userAgent);
      if (!isIphone && hasExamLoadedRef.current && !showRules && !document.fullscreenElement) {
        handleVisibilityChange('Exited Fullscreen Mode');
      }
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [exam, sessionData, handleVisibilityChange, isSplitScreen, requestWakeLock, isLikelySplitScreenNow, showRules]);


  useEffect(() => {
    startExam();
  }, [id]);

  const startExam = async () => {
    try {
      const res = await api.post(`/live-exams/${id}/start`);
      if (res.status === 202 || res.data.waitingApproval) {
        setWaitingApproval(true);
        // Distinguish which stage the student is in based on the backend message
        if (res.data.message?.includes('Verified present')) {
          setApprovalStage('verified_present');
        } else {
          setApprovalStage('waiting_coordinator');
        }
        setTimeout(startExam, 5000); // Poll again in 5s
      } else {
        setWaitingApproval(false);
        setExam(res.data.exam);
        if (res.data.exam?.sections?.length > 0 && !activeSubject) {
          setActiveSubject(res.data.exam.sections[0].subject);
        }
        setSessionData(res.data.session);

        if (res.data.session?.status === 'IN_PROGRESS') {
          requestWakeLock();
        }

        setWarningCount(res.data.session.tabSwitchCount || 0);
        setMaxStrikes(res.data.session.maxTabSwitches || res.data.exam.maxTabSwitches || 3);
        hasExamLoadedRef.current = true;
        setTimeLeft(res.data.exam.remainingSeconds ?? res.data.exam.duration * 60);
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to start exam');
      navigate('/dashboard', { replace: true });
    } finally {
      setLoading(false);
    }
  };

  // Timer Countdown
  useEffect(() => {
    if (timeLeft === null) return;
    if (timeLeft <= 0) {
      handleFinalSubmit(true);
      return;
    }
    const timer = setInterval(() => setTimeLeft(prev => prev! - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft]);

  const TOUR_STEPS = [
    {
      selectors: ['[data-tour="header-status"]'],
      title: 'Timer & Anti-Cheat Credits',
      description:
        'Keep an eye on your countdown timer and 5/5 security credits here. Switching tabs or apps deducts 1 credit.',
    },
    {
      selectors: ['[data-tour="subjects"]'],
      title: 'Switch Subjects Anytime',
      description:
        'Tap any subject pill to jump between sections and see how many questions you have answered.',
    },
    {
      selectors: ['[data-tour="palette-btn"]', '[data-tour="desktop-palette"]'],
      title: 'Question Palette',
      description:
        'Tap All Qs (or Q#) to open the full numbered grid and jump straight to any question.',
    },
    {
      selectors: ['[data-tour="review-btn"]'],
      title: 'Mark for Review',
      description:
        'Unsure about an answer? Tap Review to bookmark the question so you can easily revisit it later.',
    },
    {
      selectors: ['[data-tour="bottom-bar"]'],
      title: 'Thumb Navigation Controls',
      description:
        'Use Previous, Clear, Mark & Next, and Save & Next right at the bottom. Tap Submit when you finish.',
    },
  ];

  // Measure target element for the active interactive tour step
  useEffect(() => {
    if (!showTour || showRules || isBlurred || isSplitScreen || waitingApproval) {
      setTourRect(null);
      return;
    }

    const measure = () => {
      const step = TOUR_STEPS[tourStep];
      if (!step) return;
      for (const selector of step.selectors) {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            setTourRect({
              top: r.top,
              left: r.left,
              width: r.width,
              height: r.height,
            });
            return;
          }
        }
      }
      setTourRect(null);
    };

    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [showTour, tourStep, showRules, isBlurred, isSplitScreen, waitingApproval, activeSubject, currentQIdx, viewMode]);

  useEffect(() => {
    if (showMobilePalette) {
      setSheetDragY(0);
      const raf = requestAnimationFrame(() => setPaletteVisible(true));
      return () => cancelAnimationFrame(raf);
    } else {
      setPaletteVisible(false);
    }
  }, [showMobilePalette]);

  const closeMobilePalette = useCallback(() => {
    setPaletteVisible(false);
    setSheetDragY(0);
    setTimeout(() => {
      setShowMobilePalette(false);
    }, 240);
  }, []);

  const toggleCollapseSubject = (subject: string) => {
    setCollapsedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(subject)) next.delete(subject);
      else next.add(subject);
      return next;
    });
  };

  // Scroll guard for touch devices
  const isScrolling = useRef(false);
  useEffect(() => {
    let scrollTimeout: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      isScrolling.current = true;
      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => {
        isScrolling.current = false;
      }, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchmove', onScroll, { passive: true });
    
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchmove', onScroll);
      clearTimeout(scrollTimeout);
    };
  }, []);

  const handleAnswerSelect = async (questionId: string, selectedOption: string) => {
    // Optimistic immutable UI update
    setSessionData((prev: any) => {
      if (!prev) return prev;
      const existingIdx = prev.answers.findIndex((a: any) => a.questionId === questionId);
      const nextAnswers =
        existingIdx >= 0
          ? prev.answers.map((a: any, idx: number) =>
              idx === existingIdx ? { ...a, selectedOption } : a
            )
          : [...prev.answers, { questionId, selectedOption }];
      return { ...prev, answers: nextAnswers };
    });

    // API Call
    try {
      await api.post(`/live-exams/${id}/answer`, { questionId, selectedOption });
    } catch (error) {
      toast.error('Failed to save answer. Connection issue.');
    }
  };

  const handleClearAnswer = async (questionId: string) => {
    setSessionData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        answers: prev.answers.filter((a: any) => a.questionId !== questionId),
      };
    });

    try {
      await api.post(`/live-exams/${id}/answer`, { questionId, selectedOption: null });
    } catch (error) {
      toast.error('Failed to clear answer.');
    }
  };

  const toggleMarkForReview = (questionId: string) => {
    setMarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  const handleSelectSubject = (subject: string) => {
    setActiveSubject(subject);
    setCurrentQIdx(0);
    setShowMobilePalette(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Track visited questions automatically in single-question mode
  useEffect(() => {
    if (!exam || !activeSubject) return;
    const sec = exam.sections.find((s: any) => s.subject === activeSubject);
    const q = sec?.questions?.[currentQIdx];
    if (q?._id) {
      setVisitedIds((prev) => {
        if (prev.has(q._id)) return prev;
        const next = new Set(prev);
        next.add(q._id);
        return next;
      });
    }
  }, [exam, activeSubject, currentQIdx]);

  // Keyboard navigation in Single Question CBT mode
  useEffect(() => {
    if (!exam || showRules || showSubmitModal || isBlurred || isSplitScreen || waitingApproval) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (viewMode !== 'single') return;
      const sec = exam.sections.find((s: any) => s.subject === activeSubject);
      if (!sec) return;
      if (e.key === 'ArrowRight' && currentQIdx < sec.questions.length - 1) {
        setCurrentQIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft' && currentQIdx > 0) {
        setCurrentQIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exam, activeSubject, currentQIdx, viewMode, showRules, showSubmitModal, isBlurred, isSplitScreen, waitingApproval]);

  const handleFinalSubmit = async (auto = false) => {
    if (!auto) {
      setShowSubmitModal(true);
      return;
    }
    await executeSubmit();
  };

  const executeSubmit = async () => {
    setSubmitting(true);
    setShowSubmitModal(false);
    try {
      const res = await api.post(`/live-exams/${id}/submit`);
      toast.success(res.data.message || 'Exam submitted!');
      setSubmitting(false);
      releaseWakeLock();
      navigate('/dashboard', { replace: true });
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to submit exam');
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm">
          {/* Brand header */}
          <div className="flex items-center justify-center gap-2.5 mb-8">
            <img src="/images/merit_logo.png" alt="Merit Logo" className="w-8 h-8 rounded-lg object-contain shadow-xs bg-white p-0.5" />
            <div className="text-left">
              <p className="text-xs font-black text-gray-900 leading-none tracking-tight">Merit</p>
              <p className="text-[9px] text-gray-500 font-bold leading-tight uppercase tracking-wider mt-0.5">By New Career Point · Exam Lobby</p>
            </div>
          </div>

          {/* Step Indicator */}
          <div className="flex items-center justify-center gap-0 mb-10">
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 bg-blue-600 border-blue-600 text-white animate-pulse">
                1
              </div>
              <p className="text-[10px] mt-1.5 font-medium text-blue-600">Check-in</p>
            </div>
            <div className="w-16 h-0.5 mb-4 bg-gray-200" />
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 bg-white border-gray-200 text-gray-400">
                2
              </div>
              <p className="text-[10px] mt-1.5 font-medium text-gray-400">Exam launch</p>
            </div>
            <div className="w-16 h-0.5 mb-4 bg-gray-200" />
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 bg-white border-gray-200 text-gray-400">
                3
              </div>
              <p className="text-[10px] mt-1.5 font-medium text-gray-400">Answering</p>
            </div>
          </div>

          {/* Status Card */}
          <div className="bg-white border border-blue-200 rounded-2xl p-6 text-center shadow-sm bg-gradient-to-b from-blue-50/40 to-white">
            <div className="flex justify-center mb-4">
              <div className="relative">
                <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center border border-blue-100 shadow-inner">
                  <Loader2 size={26} className="text-blue-600 animate-spin" />
                </div>
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-blue-500 rounded-full border-2 border-white animate-pulse" />
              </div>
            </div>
            <h2 className="text-base font-bold text-gray-900 mb-1.5">Verifying Session & Device...</h2>
            <p className="text-xs text-gray-500 leading-relaxed font-medium">
              Connecting securely to the exam lobby. Please hold on while we verify your attendance and session status.
            </p>
            <div className="flex items-center justify-center gap-2 mt-5 pt-4 border-t border-gray-100/80">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
              </span>
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Establishing Secure Lock…</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (waitingApproval) {
    const isVerified = approvalStage === 'verified_present';
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-6 relative">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle color theme"
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="fixed top-4 right-4 z-50 w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant hover:bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shadow-xs"
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="w-full max-w-sm">

          {/* Brand header */}
          <div className="flex items-center justify-center gap-2.5 mb-8">
            <img src="/images/merit_logo.png" alt="Merit Logo" className="w-8 h-8 rounded-lg object-contain shadow-xs bg-white p-0.5" />
            <div className="text-left">
              <p className="text-xs font-black text-gray-900 leading-none tracking-tight">Merit</p>
              <p className="text-[9px] text-gray-500 font-bold leading-tight uppercase tracking-wider mt-0.5">By New Career Point · Exam Lobby</p>
            </div>
          </div>

          {/* Step Indicator */}
          <div className="flex items-center justify-center gap-0 mb-10">
            {/* Step 1 */}
            <div className="flex flex-col items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${
                isVerified
                  ? 'bg-green-500 border-green-500 text-white'
                  : 'bg-blue-600 border-blue-600 text-white animate-pulse'
              }`}>
                {isVerified ? <CheckCircle2 size={14} /> : '1'}
              </div>
              <p className={`text-[10px] mt-1.5 font-medium ${isVerified ? 'text-green-600' : 'text-blue-600'}`}>Check-in</p>
            </div>

            {/* Connector */}
            <div className={`w-16 h-0.5 mb-4 ${isVerified ? 'bg-green-400' : 'bg-gray-200'}`} />

            {/* Step 2 */}
            <div className="flex flex-col items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${
                isVerified
                  ? 'bg-blue-600 border-blue-600 text-white animate-pulse'
                  : 'bg-white border-gray-200 text-gray-400'
              }`}>
                {isVerified ? '2' : '2'}
              </div>
              <p className={`text-[10px] mt-1.5 font-medium ${isVerified ? 'text-blue-600' : 'text-gray-400'}`}>Exam launch</p>
            </div>

            {/* Connector */}
            <div className="w-16 h-0.5 mb-4 bg-gray-200" />

            {/* Step 3 */}
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 bg-white border-gray-200 text-gray-400">
                3
              </div>
              <p className="text-[10px] mt-1.5 font-medium text-gray-400">Answering</p>
            </div>
          </div>

          {/* Status Card */}
          <div className={`bg-surface-container-lowest border rounded-2xl p-6 text-center shadow-sm ${
            isVerified ? 'border-emerald-500/40' : 'border-outline-variant'
          }`}>
            {/* Animated icon */}
            <div className="flex justify-center mb-4">
              {isVerified ? (
                <div className="relative">
                  <div className="w-14 h-14 bg-green-50 rounded-full flex items-center justify-center border border-green-100 shadow-inner">
                    <CheckCircle2 size={26} className="text-green-600" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-blue-500 rounded-full border-2 border-white animate-pulse" />
                </div>
              ) : (
                <div className="relative">
                  <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center border border-blue-100 shadow-inner">
                    <Clock size={26} className="text-blue-600 animate-pulse" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-500 rounded-full border-2 border-white animate-pulse" />
                </div>
              )}
            </div>

            <h2 className="text-base font-bold text-gray-900 mb-1.5">
              {isVerified ? 'You\'re Verified — Hang Tight!' : 'Awaiting Check-in & Verification'}
            </h2>
            <p className="text-xs text-gray-500 leading-relaxed font-medium">
              {isVerified
                ? 'The invigilator has marked you present. The exam paper will unlock automatically once attendance is complete.'
                : 'Please show your ID or admission number to your room coordinator. Once marked present, your paper will unlock.'}
            </p>

            {/* Live pulse indicator */}
            <div className="flex items-center justify-center gap-2 mt-5 pt-4 border-t border-gray-100/80">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
              </span>
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Live Sync · Checking every 5s…</span>
            </div>
          </div>

          <p className="text-[10px] text-gray-300 text-center mt-6">
            Do not close this window or switch apps.
          </p>
        </div>
      </div>
    );
  }

  if (!exam) return null;

  return (
    <div 
      className="min-h-screen bg-surface flex flex-col select-none [-webkit-touch-callout:none] [-webkit-user-select:none] [user-select:none] relative"
      onCopy={e => e.preventDefault()}
      onCut={e => e.preventDefault()}
      onPaste={e => e.preventDefault()}
      onContextMenu={e => e.preventDefault()}
    >
      {/* ── Rules Modal Overlay (Google Design Standard) ── */}
      {showRules && createPortal(
        <div className="fixed inset-0 z-[200] bg-gray-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
            <div className="bg-blue-600 px-6 py-5 flex items-center gap-3">
              <ShieldAlert className="text-white" size={24} />
              <h2 className="text-lg font-black text-white tracking-tight">Exam Rules & Guidelines</h2>
            </div>
            <div className="p-6 overflow-y-auto max-h-[60vh] space-y-5">
              <p className="text-sm text-gray-600 font-medium leading-relaxed">
                Please read the following instructions carefully before starting your exam. Violation of these rules will result in immediate penalties.
              </p>
              
                <div className="bg-red-50 border border-red-100 rounded-2xl p-4 flex gap-3 shadow-sm">
                <div className="mt-0.5"><AlertTriangle size={18} className="text-red-500" /></div>
                <div>
                  <h3 className="text-sm font-bold text-red-800 uppercase tracking-tight mb-1">Violation Credits System</h3>
                  <p className="text-xs text-red-700 leading-relaxed font-medium">
                    You have exactly <strong>{maxStrikes} violation credit{maxStrikes === 1 ? '' : 's'}</strong>. Every time you leave the exam screen, switch tabs, exit fullscreen, open another app, or trigger split-screen, 1 credit is deducted. 
                    <strong> On violation #{maxStrikes}, your test auto-submits immediately.</strong>
                  </p>
                </div>
              </div>

              <div className="space-y-4 pt-2">
                <div className="flex gap-3 items-start">
                  <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-inner">1</div>
                  <p className="text-xs text-gray-700 font-medium leading-relaxed"><strong>Turn ON Do Not Disturb:</strong> Silence calls and WhatsApp popups before starting so accidental notifications don&apos;t cost a strike.</p>
                </div>
                <div className="flex gap-3 items-start">
                  <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-inner">2</div>
                  <p className="text-xs text-gray-700 font-medium leading-relaxed"><strong>No Tab Switching or Floating Apps:</strong> Leaving this tab, pulling down overlays, or opening AI assistants triggers an instant security strike and hides the question.</p>
                </div>
                <div className="flex gap-3 items-start">
                  <div className="w-6 h-6 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-inner">3</div>
                  <p className="text-xs text-gray-700 font-medium leading-relaxed"><strong>Stay Online &amp; Fullscreen:</strong> Going offline for over 40s or exiting fullscreen is logged and flagged live to the invigilator. Options are shuffled uniquely per student.</p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-amber-50 border border-amber-200 rounded-xl">
                  <div className="w-6 h-6 rounded-full bg-amber-200 text-amber-800 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-inner">4</div>
                  <p className="text-xs text-amber-900 font-medium leading-relaxed"><strong>Turn Off Auto-Rotate:</strong> Lock your phone&apos;s screen rotation before starting. Each screen also carries a faint watermark tied to your ID.</p>
                </div>
              </div>
            </div>
            <div className="p-5 border-t border-gray-100 bg-gray-50 flex justify-end">
              <button
                onClick={() => {
                  setShowRules(false);
                  requestWakeLock();
                  requestAndroidFullscreen();
                  setTourStep(0);
                  setShowTour(true);
                }}
                className="bg-blue-600 text-white px-6 py-2.5 rounded-xl font-bold text-sm hover:bg-blue-700 hover:shadow-md transition-all flex items-center gap-2"
              >
                <CheckCircle2 size={18} /> I Understand, Start Exam
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Translucent Student Identity Watermark (deters screenshots / photo leaks) ── */}
      {!showRules && user && createPortal(
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[45] pointer-events-none overflow-hidden select-none opacity-[0.065] dark:opacity-[0.08]"
        >
          <div
            className="w-[150%] h-[150%] -ml-[25%] -mt-[25%] flex flex-wrap items-center justify-around gap-y-20 gap-x-12 -rotate-[24deg] transition-transform duration-1000"
            style={{ transform: `translate(${watermarkOffset.x}px, ${watermarkOffset.y}px) rotate(-24deg)` }}
          >
            {Array.from({ length: 18 }).map((_, idx) => (
              <span
                key={idx}
                className="font-mono font-bold text-[12px] sm:text-[13px] tracking-widest text-on-surface whitespace-nowrap uppercase"
              >
                {user.cpId} · {user.name} · {watermarkOffset.ts}
              </span>
            ))}
          </div>
        </div>,
        document.body
      )}

      {/* ── Security Overlay Redesign (Opaque Shield hides question immediately!) ── */}
      {(isBlurred || isSplitScreen) && createPortal(
        <div className="fixed inset-0 z-[100] bg-surface flex flex-col items-center justify-center p-6 text-center select-none">
          <div className="bg-surface-container-lowest border border-outline-variant shadow-2xl rounded-3xl p-8 max-w-lg w-full flex flex-col items-center">
            <div className="w-20 h-20 bg-error-container rounded-full flex items-center justify-center mb-6 border border-error/25 animate-pulse">
              <AlertTriangle className="text-error" size={40} />
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight mb-3 text-on-surface uppercase">
              {isSplitScreen ? 'Split-Screen Detected' : 'Screen Focus Lost'}
            </h2>
            <p className="text-sm text-on-surface-variant max-w-md leading-relaxed font-semibold mb-8">
              {isSplitScreen
                ? 'Please exit split-screen / resize mode and open the exam in full screen to continue.'
                : 'Leaving the exam screen, exiting fullscreen, or opening overlays is strictly prohibited. Your action has been logged.'}
            </p>
            <div className="bg-error-container/60 border border-error/30 px-6 py-4 rounded-2xl w-full text-center">
              <p className="text-xs font-bold text-error uppercase tracking-widest mb-1">Violation Strike</p>
              <p className="text-2xl font-black text-error font-mono">{warningCount} / {maxStrikes}</p>
              <p className="text-[11px] text-error/85 font-bold uppercase tracking-wider mt-1">Auto-submit on violation #{maxStrikes}</p>
            </div>
            {!isSplitScreen && (
              <button
                type="button"
                onClick={() => {
                  requestAndroidFullscreen();
                  if (!document.hidden && !isLikelySplitScreenNow()) {
                    setIsBlurred(false);
                  }
                }}
                className="mt-5 px-5 h-10 rounded-full bg-primary text-on-primary text-xs font-bold cursor-pointer"
              >
                Return to Exam
              </button>
            )}
          </div>
        </div>,
        document.body
      )}


      {/* ── Mobile-First Sticky Header & Subject Strip ──────────────────── */}
      <header className="bg-white border-b border-outline-variant sticky top-0 z-50 w-full">
        {/* Row 1: Title + Credits + Timer + Submit */}
        <div className="w-full px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/images/merit_logo.png"
              alt="Merit"
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg object-contain shrink-0"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
            <h1 className="text-[13px] sm:text-[15px] font-bold text-on-surface tracking-tight truncate">
              {exam.title}
            </h1>
            <span className="hidden md:inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-md bg-surface-container text-on-surface-variant shrink-0">
              {exam.group}
            </span>
          </div>

          <div data-tour="header-status" className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-8 h-8 rounded-lg bg-surface-container border border-outline-variant hover:bg-surface-container-high flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shrink-0"
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            {(() => {
              const creditsLeft = Math.max(0, maxStrikes - warningCount);
              return (
                <div
                  title="Remaining anti-cheat credits"
                  className={`px-2 sm:px-2.5 h-8 rounded-lg flex items-center gap-1 text-[11px] sm:text-xs font-semibold border ${
                    creditsLeft >= Math.max(2, maxStrikes - 1)
                      ? 'bg-tertiary-container text-on-tertiary-container border-tertiary/35'
                      : creditsLeft >= 2
                      ? 'bg-warning-container text-on-warning-container border-warning/35'
                      : 'bg-error-container text-on-error-container border-error/35 animate-pulse'
                  }`}
                >
                  {creditsLeft >= Math.max(2, maxStrikes - 1) ? (
                    <ShieldCheck size={13} />
                  ) : (
                    <ShieldAlert size={13} />
                  )}
                  <span className="font-mono tabular-nums">{creditsLeft}/{maxStrikes}</span>
                </div>
              );
            })()}

            <div className="bg-surface-container-highest text-on-surface px-2.5 sm:px-3 h-8 rounded-lg flex items-center gap-1.5 font-mono font-bold text-xs sm:text-sm tabular-nums">
              <Clock size={13} className={timeLeft! < 300 ? 'text-error animate-pulse' : 'text-on-surface-variant'} />
              <span className={timeLeft! < 300 ? 'text-error' : ''}>
                {Math.floor(timeLeft! / 60).toString().padStart(2, '0')}:{(timeLeft! % 60).toString().padStart(2, '0')}
              </span>
            </div>

            <button
              onClick={() => handleFinalSubmit(false)}
              disabled={submitting}
              className="bg-primary hover:brightness-110 active:scale-[0.98] text-on-primary px-2.5 sm:px-4 h-8 rounded-lg font-semibold text-xs sm:text-sm transition-all disabled:opacity-50 cursor-pointer"
            >
              {submitting ? '...' : 'Submit'}
            </button>
          </div>
        </div>

        {/* Row 2: Full-Width Subject Band */}
        <div className="w-full px-3 sm:px-6 border-t border-outline-variant bg-surface-container-low flex items-center justify-between gap-2 py-1.5 sm:py-2">
          <div
            data-tour="subjects"
            className={`w-full md:w-auto py-0.5 ${
              exam.sections.length === 3
                ? 'grid grid-cols-3 gap-1.5 md:flex md:items-center'
                : exam.sections.length === 2
                ? 'grid grid-cols-2 gap-1.5 md:flex md:items-center'
                : 'flex items-center gap-1.5 overflow-x-auto no-scrollbar'
            }`}
          >
            {exam.sections.map((section: any) => {
              const isActive = activeSubject === section.subject;
              const answeredCount = section.questions.filter((q: any) =>
                sessionData.answers.some((a: any) => a.questionId === q._id && a.selectedOption)
              ).length;
              const totalCount = section.questions.length;
              const isCompleted = answeredCount === totalCount && totalCount > 0;

              return (
                <button
                  key={section.subject}
                  onClick={() => handleSelectSubject(section.subject)}
                  className={`px-2 sm:px-3.5 h-8 rounded-lg font-semibold text-[11px] sm:text-xs whitespace-nowrap transition-all flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer min-w-0 ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-white text-on-surface-variant border border-outline-variant active:bg-surface-container'
                  }`}
                >
                  <span className="truncate">{section.subject}</span>
                  {isCompleted ? (
                    <CheckCircle2 size={12} className={`shrink-0 ${isActive ? 'text-emerald-400' : 'text-on-tertiary-container'}`} />
                  ) : (
                    <span
                      className={`text-[10px] px-1 sm:px-1.5 py-0.5 rounded font-mono tabular-nums shrink-0 ${
                        isActive ? 'bg-primary/15 text-on-primary-container' : 'bg-surface-container text-on-surface-variant'
                      }`}
                    >
                      {answeredCount}/{totalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Single vs All Questions toggle (tablet/desktop only) */}
          <div className="hidden md:flex items-center p-0.5 rounded-lg bg-surface-container border border-outline-variant shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`px-2.5 h-7 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'single' ? 'bg-white text-on-surface shadow-2xs' : 'text-on-surface-variant'
              }`}
            >
              <LayoutGrid size={13} />
              <span>Single</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-2.5 h-7 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'all' ? 'bg-white text-on-surface shadow-2xs' : 'text-on-surface-variant'
              }`}
            >
              <List size={13} />
              <span>All</span>
            </button>
          </div>
        </div>
      </header>

      {/* ── Main CBT Workspace ──────────────────────────────────────────── */}
      {(() => {
        const sectionIdx = exam.sections.findIndex((s: any) => s.subject === activeSubject);
        const section = exam.sections[sectionIdx];
        if (!section) return null;

        const questions: any[] = section.questions || [];
        const safeIdx = Math.min(currentQIdx, Math.max(0, questions.length - 1));
        const currentQ = questions[safeIdx];
        const isLastSection = sectionIdx === exam.sections.length - 1;

        const answeredInSec = questions.filter((q: any) =>
          sessionData.answers.some((a: any) => a.questionId === q._id && a.selectedOption)
        ).length;
        const progressPct = questions.length > 0 ? Math.round((answeredInSec / questions.length) * 100) : 0;

        const renderQuestionContent = (q: any, idx: number) => {
          const answer = sessionData.answers.find((a: any) => a.questionId === q._id);
          const isMarked = markedIds.has(q._id);

          return (
            <div
              key={q._id}
              className="bg-white sm:rounded-2xl sm:border sm:border-outline-variant px-3.5 py-4 sm:p-7 sm:shadow-2xs"
            >
              {/* Question Meta Strip */}
              <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-outline-variant">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMobilePalette(true)}
                    className="lg:cursor-default px-2.5 py-1 rounded-lg bg-primary-container text-primary font-mono font-bold text-xs sm:text-sm flex items-center gap-1"
                  >
                    <span>Q{idx + 1}</span>
                    {viewMode === 'single' && (
                      <span className="text-on-surface-variant font-normal">/ {questions.length}</span>
                    )}
                  </button>
                  <span className="text-[11px] sm:text-xs font-mono font-semibold text-on-surface-variant bg-surface-container px-2 py-1 rounded-lg">
                    +{q.marks} / -{q.negativeMarks}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-tour="review-btn"
                    onClick={() => toggleMarkForReview(q._id)}
                    className={`px-2.5 h-8 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isMarked
                        ? 'bg-warning-container border-warning/35 text-on-warning-container'
                        : 'bg-white border-outline-variant text-on-surface-variant active:bg-surface-container'
                    }`}
                  >
                    <Bookmark size={13} className={isMarked ? 'fill-[#D97706]' : ''} />
                    <span>{isMarked ? 'Marked' : 'Review'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTourStep(0);
                      setShowTour(true);
                    }}
                    className="w-8 h-8 rounded-lg bg-white border border-outline-variant active:bg-surface-container text-on-surface-variant hover:text-on-surface flex items-center justify-center cursor-pointer"
                    title="Exam interface tour"
                    aria-label="Exam interface tour"
                  >
                    <HelpCircle size={14} />
                  </button>
                </div>
              </div>

              {/* Question Stem (Edge-to-Edge on Mobile) */}
              <div className="text-on-surface text-[15.5px] sm:text-[17px] leading-[1.65] font-normal mb-5 overflow-x-auto break-words">
                <RichTextDisplay html={q.text} />
              </div>

              {/* Diagrams */}
              {q.diagramUrl && !(q.diagramUrls && q.diagramUrls.includes(q.diagramUrl)) && (
                <div className="mb-5 flex justify-center">
                  <img
                    src={q.diagramUrl}
                    alt="Question diagram"
                    onClick={() => setExpandedImage(q.diagramUrl)}
                    className="max-h-60 sm:max-h-72 w-auto max-w-full object-contain rounded-xl border border-outline-variant bg-white cursor-zoom-in p-1.5"
                  />
                </div>
              )}
              {q.diagramUrls && q.diagramUrls.length > 0 && (
                <div className="mb-5 grid gap-2.5 grid-cols-1 sm:grid-cols-2">
                  {q.diagramUrls.map((url: string) => (
                    <div key={url} className="flex justify-center">
                      <img
                        src={url}
                        alt="Question diagram"
                        onClick={() => setExpandedImage(url)}
                        className="max-h-60 sm:max-h-72 w-auto max-w-full object-contain rounded-xl border border-outline-variant bg-white cursor-zoom-in p-1.5"
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Thumb-Friendly Full-Width Options */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 sm:gap-3">
                {q.options.map((opt: string, optIndex: number) => {
                  const letter = String.fromCharCode(65 + optIndex);
                  const isSelected = answer?.selectedOption === letter;

                  return (
                    <button
                      key={optIndex}
                      onClick={(e) => {
                        if (isScrolling.current) {
                          e.preventDefault();
                          return;
                        }
                        handleAnswerSelect(q._id, letter);
                      }}
                      className={`min-h-[52px] px-3.5 py-3 rounded-xl text-left border transition-all active:scale-[0.99] flex items-center gap-3 cursor-pointer ${
                        isSelected
                          ? 'bg-primary-container border-primary text-on-surface ring-1 ring-primary'
                          : 'bg-surface-container-low border-outline-variant hover:border-outline active:bg-surface-container text-on-surface'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 transition-colors font-mono ${
                          isSelected
                            ? 'bg-primary text-on-primary'
                            : 'bg-white text-on-surface-variant border border-outline-variant'
                        }`}
                      >
                        {letter}
                      </span>
                      <div className="text-[14.5px] sm:text-[15.5px] leading-snug text-left flex-1 min-w-0 overflow-x-auto break-words">
                        <RichTextDisplay html={opt} />
                      </div>
                    </button>
                  );
                })}
              </div>

              {viewMode === 'all' && answer && (
                <div className="mt-3 flex justify-end">
                  <button
                    onClick={() => handleClearAnswer(q._id)}
                    className="text-xs font-medium text-on-surface-variant hover:text-on-error-container transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Eraser size={13} /> Clear selection
                  </button>
                </div>
              )}
            </div>
          );
        };

        if (viewMode === 'all') {
          return (
            <main className="w-full sm:px-6 sm:py-5 space-y-2 sm:space-y-4 pb-8">
              {questions.map((q: any, i: number) => renderQuestionContent(q, i))}
              <div className="px-3.5 pt-2 flex items-center justify-end">
                {isLastSection ? (
                  <button
                    onClick={() => handleFinalSubmit(false)}
                    disabled={submitting}
                    className="w-full sm:w-auto text-sm font-semibold text-white px-6 h-11 rounded-xl bg-primary hover:brightness-110 transition-all cursor-pointer"
                  >
                    {submitting ? 'Submitting...' : 'Review & Submit Exam'}
                  </button>
                ) : (
                  <button
                    onClick={() => handleSelectSubject(exam.sections[sectionIdx + 1].subject)}
                    className="w-full sm:w-auto text-sm font-semibold text-on-primary px-6 h-11 rounded-xl bg-primary hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Next: {exam.sections[sectionIdx + 1].subject}</span>
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </main>
          );
        }

        // Single-Question Mobile-First CBT Mode
        const currentAnswer = currentQ
          ? sessionData.answers.find((a: any) => a.questionId === currentQ._id)
          : null;

        const totalAllQ = exam.sections.reduce((acc: number, s: any) => acc + (s.questions?.length || 0), 0);
        const answeredAllQ = exam.sections.reduce(
          (acc: number, s: any) =>
            acc +
            (s.questions || []).filter((q: any) =>
              sessionData.answers.some((a: any) => a.questionId === q._id && a.selectedOption)
            ).length,
          0
        );
        const markedAllQ = exam.sections.reduce(
          (acc: number, s: any) =>
            acc + (s.questions || []).filter((q: any) => markedIds.has(q._id)).length,
          0
        );
        const unmarkedAllQ = Math.max(0, totalAllQ - answeredAllQ);

        const paletteSections =
          paletteSubjectFilter === 'ALL'
            ? exam.sections
            : exam.sections.filter((s: any) => s.subject === paletteSubjectFilter);

        const paletteContent = (
          <div className="flex flex-col h-full justify-between gap-4">
            <div className="space-y-3.5 min-h-0 flex-1 flex flex-col">
              {/* M3 Sheet Header */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2 className="text-[15px] font-semibold text-on-surface tracking-tight">
                  Questions
                </h2>
                <span className="text-xs font-medium text-primary bg-primary-container px-2.5 py-1 rounded-full">
                  {answeredAllQ} of {totalAllQ} answered
                </span>
              </div>

              {/* Clean Inline Dot Legend (No heavy box) */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-on-surface-variant px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                  <span>Saved ({answeredAllQ})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <span>Marked ({markedAllQ})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-outline-variant" />
                  <span>Left ({unmarkedAllQ})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full ring-2 ring-primary bg-white" />
                  <span>Current</span>
                </div>
              </div>

              {/* M3 Tonal Filter Pills */}
              {exam.sections.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                  <button
                    type="button"
                    onClick={() => setPaletteSubjectFilter('ALL')}
                    className={`px-3.5 h-8 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      paletteSubjectFilter === 'ALL'
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                    }`}
                  >
                    All
                  </button>
                  {exam.sections.map((s: any) => (
                    <button
                      key={s.subject}
                      type="button"
                      onClick={() => setPaletteSubjectFilter(s.subject)}
                      className={`px-3.5 h-8 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        paletteSubjectFilter === s.subject
                          ? 'bg-primary-container text-on-primary-container'
                          : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                      }`}
                    >
                      {s.subject}
                    </button>
                  ))}
                </div>
              )}

              {/* Airy M3 Subject Sections & Question Tiles */}
              <div className="space-y-4 max-h-[52vh] lg:max-h-[calc(100vh-300px)] overflow-y-auto px-0.5 pt-1">
                {paletteSections.map((sec: any) => {
                  const secQs: any[] = sec.questions || [];
                  const secSaved = secQs.filter((q: any) =>
                    sessionData.answers.some((a: any) => a.questionId === q._id && a.selectedOption)
                  ).length;
                  const secMarked = secQs.filter((q: any) => markedIds.has(q._id)).length;
                  const isSecActive = sec.subject === activeSubject;
                  const isCollapsed = paletteSubjectFilter === 'ALL' && collapsedSubjects.has(sec.subject);

                  return (
                    <div key={sec.subject} className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (paletteSubjectFilter === 'ALL') toggleCollapseSubject(sec.subject);
                        }}
                        className="w-full flex items-center justify-between gap-2 sticky top-0 bg-white/95 backdrop-blur-xs py-1 z-10 cursor-pointer"
                      >
                        <span className={`text-xs font-semibold tracking-wide uppercase ${isSecActive ? 'text-primary' : 'text-on-surface-variant'}`}>
                          {sec.subject}
                        </span>
                        <span className="text-[11px] font-medium text-on-surface-variant">
                          {secSaved}/{secQs.length} saved
                          {secMarked > 0 ? ` · ${secMarked} marked` : ''}
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2.5 p-0.5">
                          {secQs.map((q: any, idx: number) => {
                            const isAns = sessionData.answers.some(
                              (a: any) => a.questionId === q._id && a.selectedOption
                            );
                            const isMarked = markedIds.has(q._id);
                            const isCurrent = isSecActive && idx === safeIdx;
                            const isVisited = visitedIds.has(q._id);

                            let btnCls = 'bg-surface border-transparent text-on-surface-variant';
                            if (isMarked && isAns) {
                              btnCls = 'bg-primary border-primary text-on-primary';
                            } else if (isMarked) {
                              btnCls = 'bg-warning-container border-warning/35 text-on-warning-container';
                            } else if (isAns) {
                              btnCls = 'bg-emerald-600 border-emerald-600 text-white';
                            } else if (isVisited) {
                              btnCls = 'bg-surface-container-high border-transparent text-on-surface';
                            }

                            return (
                              <button
                                key={q._id}
                                type="button"
                                onClick={() => {
                                  setActiveSubject(sec.subject);
                                  setCurrentQIdx(idx);
                                  closeMobilePalette();
                                }}
                                className={`h-10 rounded-xl border font-mono text-xs font-semibold transition-transform active:scale-95 cursor-pointer ${btnCls} ${
                                  isCurrent ? 'ring-2 ring-offset-2 ring-primary' : ''
                                }`}
                              >
                                {idx + 1}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                closeMobilePalette();
                handleFinalSubmit(false);
              }}
              disabled={submitting}
              className="w-full h-11 rounded-full bg-primary hover:brightness-110 text-on-primary text-sm font-semibold transition-colors cursor-pointer shrink-0"
            >
              Finish &amp; Submit Exam
            </button>
          </div>
        );

        return (
          <main className="flex-1 w-full flex bg-white sm:bg-surface">
            {/* Full-Bleed Mobile / Full-Width Desktop Question Workspace */}
            <div className="flex-1 min-w-0 sm:px-6 lg:px-8 sm:py-5 flex flex-col justify-between pb-20 sm:pb-6">
              {/* Thin Progress Bar */}
              <div className="w-full h-0.5 bg-outline-variant sm:hidden">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex-1">
                {currentQ && renderQuestionContent(currentQ, safeIdx)}
              </div>

              {/* Fixed Mobile Thumb Action Bar / Desktop Inline Action Bar */}
              {currentQ && (() => {
                const hasSelection = Boolean(currentAnswer?.selectedOption);
                const isFirstOverall = sectionIdx === 0 && safeIdx === 0;
                const isLastOverall = isLastSection && safeIdx >= questions.length - 1;

                const goPrev = () => {
                  if (safeIdx > 0) {
                    setCurrentQIdx((i) => Math.max(0, i - 1));
                  } else if (sectionIdx > 0) {
                    const prevSec = exam.sections[sectionIdx - 1];
                    setActiveSubject(prevSec.subject);
                    setCurrentQIdx(Math.max(0, (prevSec.questions?.length || 1) - 1));
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                };

                const goNext = () => {
                  if (safeIdx < questions.length - 1) {
                    setCurrentQIdx((i) => Math.min(questions.length - 1, i + 1));
                  } else if (!isLastSection) {
                    handleSelectSubject(exam.sections[sectionIdx + 1].subject);
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                };

                const handleSaveAndNext = async () => {
                  if (hasSelection && currentAnswer?.selectedOption) {
                    try {
                      await api.post(`/live-exams/${id}/answer`, {
                        questionId: currentQ._id,
                        selectedOption: currentAnswer.selectedOption,
                      });
                    } catch {
                      toast.error('Failed to save answer. Connection issue.');
                      return;
                    }
                  }
                  if (isLastOverall) {
                    handleFinalSubmit(false);
                  } else {
                    goNext();
                  }
                };

                return (
                  <div data-tour="bottom-bar" className="fixed bottom-0 inset-x-0 z-40 sm:static sm:mt-4 bg-white/95 backdrop-blur-md sm:bg-white border-t sm:border border-outline-variant sm:rounded-2xl px-3 sm:px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:py-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        disabled={isFirstOverall}
                        onClick={goPrev}
                        className="h-11 w-10 sm:w-auto sm:px-3.5 rounded-xl border border-outline-variant bg-white active:bg-surface-container disabled:opacity-35 text-xs sm:text-sm font-semibold text-on-surface flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        aria-label="Previous question"
                      >
                        <ChevronLeft size={18} />
                        <span className="hidden sm:inline">Previous</span>
                      </button>

                      <button
                        type="button"
                        disabled={!hasSelection}
                        onClick={() => handleClearAnswer(currentQ._id)}
                        className="h-11 w-10 sm:w-auto sm:px-3.5 rounded-xl border border-outline-variant bg-white active:bg-error-container disabled:opacity-35 text-xs sm:text-sm font-semibold text-on-surface-variant flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        aria-label="Clear selection"
                      >
                        <Eraser size={16} />
                        <span className="hidden sm:inline">Clear</span>
                      </button>

                      <button
                        type="button"
                        data-tour="palette-btn"
                        onClick={() => (showMobilePalette ? closeMobilePalette() : setShowMobilePalette(true))}
                        className="lg:hidden h-11 w-11 rounded-xl border border-outline-variant bg-white active:bg-surface-container text-primary flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="Open question palette"
                        title="All Questions"
                      >
                        <LayoutGrid size={17} />
                      </button>
                    </div>

                    {isLastOverall ? (
                      <button
                        type="button"
                        onClick={handleSaveAndNext}
                        disabled={submitting}
                        className="flex-1 sm:flex-initial h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <CheckCircle2 size={17} />
                        <span>Submit Exam</span>
                      </button>
                    ) : safeIdx >= questions.length - 1 && !isLastSection ? (
                      <button
                        type="button"
                        onClick={handleSaveAndNext}
                        className="flex-1 sm:flex-initial h-11 px-4 sm:px-5 rounded-xl bg-primary hover:brightness-110 active:scale-[0.99] text-on-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
                      >
                        <span className="truncate">
                          Next: {exam.sections[sectionIdx + 1].subject}
                        </span>
                        <ChevronRight size={17} className="shrink-0" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSaveAndNext}
                        className="flex-1 sm:flex-initial h-11 px-5 rounded-xl bg-primary hover:brightness-110 active:scale-[0.99] text-on-primary text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <span>Next</span>
                        <ChevronRight size={17} />
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Desktop Right Question Palette */}
            <aside data-tour="desktop-palette" className="hidden lg:flex flex-col w-[280px] xl:w-[310px] shrink-0 border-l border-outline-variant bg-white p-5">
              {paletteContent}
            </aside>

            {/* Mobile Rubber-Band Pull-Up Bottom-Sheet Question Palette */}
            {showMobilePalette &&
              createPortal(
                <div
                  className={`fixed inset-0 z-[100] lg:hidden flex items-end transition-colors duration-250 ${
                    paletteVisible ? 'bg-black/50 backdrop-blur-[1px]' : 'bg-black/0'
                  }`}
                  onClick={closeMobilePalette}
                >
                  <div
                    style={{
                      transform: paletteVisible
                        ? `translateY(${sheetDragY}px)`
                        : 'translateY(100%)',
                      transition: isDraggingSheet
                        ? 'none'
                        : 'transform 340ms cubic-bezier(0.22, 1.18, 0.36, 1)',
                    }}
                    className="w-full bg-white rounded-t-3xl px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl max-h-[85vh] flex flex-col will-change-transform"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Draggable Rubber-Band Handle */}
                    <div
                      className="w-full py-2 -mt-1 mb-1 flex justify-center touch-none cursor-grab active:cursor-grabbing"
                      onTouchStart={(e) => {
                        sheetTouchStartY.current = e.touches[0].clientY;
                        setIsDraggingSheet(true);
                      }}
                      onTouchMove={(e) => {
                        if (sheetTouchStartY.current === null) return;
                        const delta = e.touches[0].clientY - sheetTouchStartY.current;
                        if (delta >= 0) {
                          setSheetDragY(delta);
                        } else {
                          // Rubber-band resistance when pulling upward past open position
                          setSheetDragY(-Math.pow(Math.abs(delta), 0.72));
                        }
                      }}
                      onTouchEnd={() => {
                        setIsDraggingSheet(false);
                        sheetTouchStartY.current = null;
                        if (sheetDragY > 90) {
                          closeMobilePalette();
                        } else {
                          setSheetDragY(0);
                        }
                      }}
                    >
                      <div className="w-11 h-1.5 rounded-full bg-outline-variant" />
                    </div>
                    {paletteContent}
                  </div>
                </div>,
                document.body
              )}
          </main>
        );
      })()}
      
      {expandedImage && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setExpandedImage(null);
          }}
        >
          <button
            type="button"
            aria-label="Close image"
            className="fixed top-4 right-4 z-[10000] text-white hover:text-gray-200 p-2.5 bg-black/70 hover:bg-black/90 rounded-full border border-white/20 shadow-lg cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setExpandedImage(null);
            }}
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={expandedImage}
            alt="Expanded view"
            className="max-w-full max-h-[85vh] object-contain bg-white rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>,
        document.body
      )}

      {showSubmitModal && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-blue-50 text-blue-600 mb-4 mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-[17px] font-bold text-gray-900 text-center mb-1.5 tracking-tight">Submit Exam?</h3>
            
            {(() => {
              const totalQ = exam.sections.reduce((acc: number, s: any) => acc + s.questions.length, 0);
              const attemptedQ = sessionData.answers.filter((a: any) => a.selectedOption).length;
              const unattemptedQ = totalQ - attemptedQ;

              return (
                <div className="bg-gray-50 rounded-xl p-4 mb-6 border border-gray-100 space-y-2">
                  <div className="flex justify-between text-[13px] font-bold text-gray-700">
                    <span>Total Questions:</span>
                    <span className="font-mono">{totalQ}</span>
                  </div>
                  <div className="flex justify-between text-[13px] font-bold text-emerald-600">
                    <span>Attempted:</span>
                    <span className="font-mono">{attemptedQ}</span>
                  </div>
                  <div className="flex justify-between text-[13px] font-bold text-amber-600">
                    <span>Unattempted:</span>
                    <span className="font-mono">{unattemptedQ}</span>
                  </div>
                </div>
              );
            })()}

            <p className="text-[13px] text-gray-500 text-center mb-6 leading-relaxed">
              Are you sure you want to submit your exam? You won&apos;t be able to change your answers after submitting.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowSubmitModal(false)}
                className="flex-1 py-2.5 rounded-xl font-bold text-[13px] text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                onClick={executeSubmit}
                className="flex-1 py-2.5 rounded-xl font-bold text-[13px] text-white bg-blue-600 hover:bg-blue-700 transition-colors flex items-center justify-center gap-2"
                disabled={submitting}
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Yes, Submit'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Interactive Session Guided Tour (Skippable) ─────────────────── */}
      {showTour && !showRules && !isBlurred && !isSplitScreen && createPortal(
        (() => {
          const step = TOUR_STEPS[tourStep];
          if (!step) return null;
          const isLastStep = tourStep === TOUR_STEPS.length - 1;
          const showAbove = tourRect
            ? tourRect.top + tourRect.height / 2 > window.innerHeight * 0.55
            : false;

          return (
            <div className="fixed inset-0 z-[150] pointer-events-auto">
              {/* Backdrop / Spotlight */}
              {tourRect ? (
                <div
                  className="fixed rounded-xl ring-2 ring-primary transition-all duration-200 pointer-events-none"
                  style={{
                    top: Math.max(4, tourRect.top - 4),
                    left: Math.max(4, tourRect.left - 4),
                    width: tourRect.width + 8,
                    height: tourRect.height + 8,
                    boxShadow: '0 0 0 9999px rgba(17, 17, 24, 0.68)',
                  }}
                />
              ) : (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-[1px]" />
              )}

              {/* Click-blocker outside tooltip */}
              <div
                className="fixed inset-0"
                onClick={() => setShowTour(false)}
              />

              {/* Mobile-First Tour Card */}
              <div
                onClick={(e) => e.stopPropagation()}
                style={
                  tourRect
                    ? showAbove
                      ? { bottom: Math.max(16, window.innerHeight - tourRect.top + 14) }
                      : { top: Math.min(window.innerHeight - 210, tourRect.top + tourRect.height + 14) }
                    : { top: '50%', transform: 'translateY(-50%)' }
                }
                className="fixed left-1/2 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[340px] bg-white rounded-2xl border border-outline-variant p-4 shadow-2xl z-[151]"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-primary bg-primary-container px-2 py-0.5 rounded-md">
                    Step {tourStep + 1} / {TOUR_STEPS.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTour(false)}
                    className="text-xs font-semibold text-on-surface-variant hover:text-on-surface px-2 py-1 rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
                  >
                    Skip tour
                  </button>
                </div>

                <h3 className="text-[15px] font-bold text-on-surface mb-1">
                  {step.title}
                </h3>
                <p className="text-xs text-on-surface-variant leading-relaxed mb-4">
                  {step.description}
                </p>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {TOUR_STEPS.map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 rounded-full transition-all ${
                          idx === tourStep
                            ? 'w-4 bg-primary'
                            : 'w-1.5 bg-outline-variant'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {tourStep > 0 && (
                      <button
                        type="button"
                        onClick={() => setTourStep((s) => Math.max(0, s - 1))}
                        className="h-9 px-3 rounded-xl border border-outline-variant text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
                      >
                        Back
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isLastStep) {
                          setShowTour(false);
                        } else {
                          setTourStep((s) => s + 1);
                        }
                      }}
                      className="h-9 px-4 rounded-xl bg-primary hover:brightness-110 text-on-primary text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {isLastStep ? 'Got it' : 'Next'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })(),
        document.body
      )}
    </div>
  );
}
