import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { RichTextDisplay } from '../RichTextDisplay';
import { DiscussionReportPrintModal } from './DiscussionReportPrintModal';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  BarChart3,
  PenTool,
  Undo2,
  Trash2,
  Maximize2,
  Minimize2,
  Sun,
  Moon,
  CheckCircle2,
  Printer,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  AlertTriangle,
  Minus,
  Plus,
  Table2,
  Presentation,
  ArrowUpDown,
  Lock,
  Image as ImageIcon,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react';

export interface DiscussionQuestionStat {
  _id: string;
  paperIndex: number;
  subject: string;
  text: string;
  options: string[];
  correctAnswer: 'A' | 'B' | 'C' | 'D';
  marks: number;
  negativeMarks: number;
  diagramUrl?: string;
  diagramUrls?: string[];
  totalAttended: number;
  attemptedCount: number;
  attemptRatePct: number;
  skippedCount: number;
  skippedPct: number;
  correctCount: number;
  wrongCount: number;
  accuracyPct: number;
  accuracyAmongAttemptedPct: number;
  wrongPct: number;
  optionCounts: { A: number; B: number; C: number; D: number };
  topTrapOption: 'A' | 'B' | 'C' | 'D' | null;
  topTrapCount: number;
  topTrapPct: number;
  difficultyBucket: 'HARD' | 'MEDIUM' | 'EASY';
}

export interface DiscussionAnalyticsData {
  exam: {
    _id: string;
    title: string;
    className: string;
    group: string;
    duration: number;
    scheduledAt?: string;
    status: string;
  };
  summary: {
    totalAttended: number;
    totalQuestions: number;
    avgAccuracyPct: number;
    hardCount: number;
    mediumCount: number;
    easyCount: number;
    needsDiscussionCount: number;
  };
  questions: DiscussionQuestionStat[];
}

type SortKey =
  | 'hardest'
  | 'most_wrong'
  | 'most_skipped'
  | 'lowest_attempt'
  | 'top_trap'
  | 'easiest'
  | 'paper_order';

type BucketFilter = 'ALL' | 'NEEDS_DISC' | 'HARD' | 'MEDIUM' | 'EASY' | 'UNDISCUSSED';
type ViewMode = 'slides' | 'table';

interface ClassroomDiscussionModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: DiscussionAnalyticsData | null;
  onOpenPrint?: () => void;
}

const OPTION_LETTERS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
const SUBJECT_LABELS: Record<string, string> = {
  PHYSICS: 'Physics',
  CHEMISTRY: 'Chemistry',
  MATHS: 'Maths',
  BIOLOGY: 'Biology',
};
const SORT_LABELS: Record<SortKey, string> = {
  hardest: 'Hardest First (% Right)',
  most_wrong: 'Most Wrong Count',
  most_skipped: 'Most Skipped First',
  lowest_attempt: 'Lowest Attempt Rate',
  top_trap: 'Biggest Trap %',
  easiest: 'Easiest First (% Right)',
  paper_order: 'Paper Order (Q1 → QN)',
};

const PEN_COLORS = ['#ef4444', '#2563eb', '#16a34a'];
const FONT_SCALES = [
  { label: 'S', qClass: 'text-[16px]', optClass: 'text-[14.5px]' },
  { label: 'M', qClass: 'text-[19px] sm:text-[21px]', optClass: 'text-[16px] sm:text-[17px]' },
  { label: 'L', qClass: 'text-[22px] sm:text-[26px]', optClass: 'text-[18px] sm:text-[20px]' },
  { label: 'XL', qClass: 'text-[26px] sm:text-[31px]', optClass: 'text-[20px] sm:text-[23px]' },
];

type Stroke = { color: string; points: Array<{ x: number; y: number }> };

export const ClassroomDiscussionModal: React.FC<ClassroomDiscussionModalProps> = ({
  isOpen,
  onClose,
  data,
  onOpenPrint,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('slides');
  const [sortBy, setSortBy] = useState<SortKey>('hardest');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentIdx, setCurrentIdx] = useState(0);

  // Strict privacy defaults for projector: BOTH answer & class stats start HIDDEN
  const [showAnswer, setShowAnswer] = useState(false);
  const [revealStatsToStudents, setRevealStatsToStudents] = useState(false);
  // Table View (Teacher Private Matrix) also keeps answer key hidden until toggled
  const [showTableAnswers, setShowTableAnswers] = useState(false);
  const [maskTableStats, setMaskTableStats] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [fontScaleIdx, setFontScaleIdx] = useState(1);
  const [boardDark, setBoardDark] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [showPrintReport, setShowPrintReport] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Lightweight Whiteboard Pen Overlay
  const [penActive, setPenActive] = useState(false);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const drawingRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);

  // Local "Mark Discussed" checklist (saved per exam in localStorage — zero DB writes)
  const storageKey = data ? `merit_discussed_${data.exam._id}` : '';
  const [discussedIds, setDiscussedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !storageKey) return;
    try {
      const saved = localStorage.getItem(storageKey);
      setDiscussedIds(saved ? new Set(JSON.parse(saved)) : new Set());
    } catch {
      setDiscussedIds(new Set());
    }
    setViewMode('slides');
    setCurrentIdx(0);
    setShowAnswer(false);
    setRevealStatsToStudents(false);
    setShowTableAnswers(false);
    setMaskTableStats(false);
    setMobileFiltersOpen(false);
    setShowPrintReport(false);
    setPenActive(false);
    setStrokes([]);
  }, [isOpen, storageKey]);

  const toggleDiscussed = useCallback(
    (qId: string) => {
      setDiscussedIds((prev) => {
        const next = new Set(prev);
        if (next.has(qId)) next.delete(qId);
        else next.add(qId);
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
          } catch {
            // ignore storage quota errors
          }
        }
        return next;
      });
    },
    [storageKey]
  );

  const subjects = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.questions.map((q) => q.subject)));
  }, [data]);

  const filteredQuestions = useMemo(() => {
    if (!data) return [];
    const list = data.questions.filter((q) => {
      if (subjectFilter !== 'ALL' && q.subject !== subjectFilter) return false;
      if (bucketFilter === 'NEEDS_DISC' && !(q.totalAttended > 0 && q.accuracyPct < 50)) return false;
      if (bucketFilter === 'HARD' && q.difficultyBucket !== 'HARD') return false;
      if (bucketFilter === 'MEDIUM' && q.difficultyBucket !== 'MEDIUM') return false;
      if (bucketFilter === 'EASY' && q.difficultyBucket !== 'EASY') return false;
      if (bucketFilter === 'UNDISCUSSED' && discussedIds.has(q._id)) return false;
      if (searchQuery.trim()) {
        const term = searchQuery.trim().toLowerCase().replace(/^q/i, '');
        const matchNum = String(q.paperIndex) === term || `q${q.paperIndex}`.includes(searchQuery.trim().toLowerCase());
        const matchText = (q.text || '').toLowerCase().includes(searchQuery.trim().toLowerCase());
        if (!matchNum && !matchText) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'hardest':
          return a.accuracyPct - b.accuracyPct || b.wrongCount - a.wrongCount || a.paperIndex - b.paperIndex;
        case 'most_wrong':
          return b.wrongCount - a.wrongCount || a.accuracyPct - b.accuracyPct || a.paperIndex - b.paperIndex;
        case 'most_skipped':
          return b.skippedCount - a.skippedCount || b.skippedPct - a.skippedPct || a.paperIndex - b.paperIndex;
        case 'lowest_attempt':
          return a.attemptRatePct - b.attemptRatePct || b.skippedCount - a.skippedCount || a.paperIndex - b.paperIndex;
        case 'top_trap':
          return b.topTrapPct - a.topTrapPct || b.topTrapCount - a.topTrapCount || a.accuracyPct - b.accuracyPct;
        case 'easiest':
          return b.accuracyPct - a.accuracyPct || a.paperIndex - b.paperIndex;
        case 'paper_order':
        default:
          return a.paperIndex - b.paperIndex;
      }
    });
    return sorted;
  }, [data, subjectFilter, bucketFilter, searchQuery, sortBy, discussedIds]);

  const safeIdx = Math.min(currentIdx, Math.max(0, filteredQuestions.length - 1));
  const currentQ = filteredQuestions[safeIdx] || null;

  // Reset reveal & drawings when moving between questions (so teacher controls every slide!)
  useEffect(() => {
    setShowAnswer(false);
    setStrokes([]);
  }, [currentQ?._id]);

  // Keep index valid when filters shrink the list
  useEffect(() => {
    if (currentIdx >= filteredQuestions.length && filteredQuestions.length > 0) {
      setCurrentIdx(0);
    }
  }, [filteredQuestions.length, currentIdx]);

  // Fullscreen sync
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Keyboard & wireless presenter clicker shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'Escape') {
        if (expandedImage) setExpandedImage(null);
        else if (showPrintReport) setShowPrintReport(false);
        else if (!document.fullscreenElement) onClose();
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (viewMode === 'table') {
        if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          setShowTableAnswers((v) => !v);
        }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        setCurrentIdx((i) => Math.min(Math.max(0, filteredQuestions.length - 1), i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'r' || e.key === 'R' || e.key === ' ') {
        e.preventDefault();
        setShowAnswer((v) => !v);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setRevealStatsToStudents((v) => !v);
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setPenActive((v) => !v);
      } else if ((e.key === 'm' || e.key === 'M') && currentQ) {
        e.preventDefault();
        toggleDiscussed(currentQ._id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, viewMode, filteredQuestions.length, currentQ, expandedImage, showPrintReport, toggleDiscussed, toggleFullscreen, onClose]);

  // Draw strokes on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;

    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * rect.width, stroke.points[0].y * rect.height);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * rect.width, stroke.points[i].y * rect.height);
      }
      ctx.stroke();
    }
  }, [strokes, penActive, sidebarOpen, fontScaleIdx, viewMode, currentQ?._id]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / Math.max(1, rect.width),
      y: (e.clientY - rect.top) / Math.max(1, rect.height),
    };
  };

  if (!isOpen || !data) return null;

  const scale = FONT_SCALES[fontScaleIdx];
  const boardBg = boardDark ? 'bg-[#09090b] text-zinc-100' : 'bg-[#ffffff] text-zinc-950';
  const chromeBg = boardDark
    ? 'bg-[#111113] border-zinc-800 text-zinc-100'
    : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const cardBg = boardDark
    ? 'bg-[#141417] border-zinc-800'
    : 'bg-white border-zinc-200';
  const mutedText = boardDark ? 'text-zinc-400' : 'text-zinc-500';
  const chipIdle = boardDark
    ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
    : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-100';
  const chipActive = boardDark
    ? 'bg-white border-white text-black'
    : 'bg-zinc-950 border-zinc-950 text-white';

  const openQuestionInSlides = (idx: number) => {
    setCurrentIdx(idx);
    setPenActive(false);
    setViewMode('slides');
  };

  const resetFilters = () => {
    setSubjectFilter('ALL');
    setBucketFilter('ALL');
    setSearchQuery('');
  };

  const activeFilterCount =
    (subjectFilter !== 'ALL' ? 1 : 0) +
    (bucketFilter !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const filterSummary = [
    subjectFilter === 'ALL' ? 'All Subjects' : SUBJECT_LABELS[subjectFilter] || subjectFilter,
    bucketFilter === 'ALL'
      ? 'All Levels'
      : bucketFilter === 'NEEDS_DISC'
      ? '<50% Right'
      : bucketFilter === 'UNDISCUSSED'
      ? 'Not Discussed'
      : bucketFilter,
    searchQuery.trim() ? `Search: "${searchQuery.trim()}"` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const handleSlideTouchStart = (e: React.TouchEvent) => {
    if (penActive || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleSlideTouchEnd = (e: React.TouchEvent) => {
    if (penActive || !touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (dx < 0) {
      setCurrentIdx((i) => Math.min(Math.max(0, filteredQuestions.length - 1), i + 1));
    } else {
      setCurrentIdx((i) => Math.max(0, i - 1));
    }
  };

  const diagrams = currentQ
    ? Array.from(new Set([...(currentQ.diagramUrl ? [currentQ.diagramUrl] : []), ...(currentQ.diagramUrls || [])])).filter(Boolean)
    : [];

  return createPortal(
    <div
      ref={stageContainerRef}
      className={`fixed inset-0 z-[1200] flex flex-col ${boardBg} transition-colors duration-200`}
    >
      {/* ── Row 1: Spacious Top App Bar (Mobile & Desktop tailored) ── */}
      <header className={`border-b shrink-0 ${chromeBg}`}>
        <div className="min-h-[56px] sm:min-h-[60px] px-3 sm:px-6 py-2 flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Left: Sidebar Toggle (Slides) + Exam Title */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            {viewMode === 'slides' && (
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${chipIdle}`}
                title={sidebarOpen ? 'Hide question queue' : 'Show question queue & filters'}
                aria-label={sidebarOpen ? 'Hide question queue' : 'Show question queue'}
              >
                {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[14px] sm:text-[15px] font-bold leading-tight truncate">
                  {data.exam.title}
                </h2>
                <span
                  className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border shrink-0 ${
                    viewMode === 'table'
                      ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25'
                      : revealStatsToStudents
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                      : boardDark
                      ? 'bg-zinc-900 text-zinc-400 border-zinc-800'
                      : 'bg-zinc-100 text-zinc-600 border-zinc-200'
                  }`}
                >
                  <Lock size={10} />
                  {viewMode === 'table'
                    ? 'Teacher Only'
                    : revealStatsToStudents
                    ? 'Stats Visible'
                    : 'Private Mode'}
                </span>
              </div>
              <p className={`text-[11px] sm:text-[11.5px] truncate mt-0.5 ${mutedText}`}>
                {data.exam.className} · {discussedIds.size}/{data.summary.totalQuestions} done
                <span className="hidden sm:inline"> · {data.exam.group} · {data.summary.totalAttended} attended</span>
              </p>
            </div>
          </div>

          {/* Center (Desktop md+): 2-Format Segmented Switcher */}
          <div
            className={`hidden md:inline-flex items-center p-1 rounded-full border shrink-0 ${
              boardDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-200/70 border-zinc-200'
            }`}
            role="tablist"
            aria-label="Discussion format"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'slides'}
              onClick={() => setViewMode('slides')}
              className={`h-8 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'slides'
                  ? chipActive
                  : boardDark
                  ? 'text-zinc-400 hover:text-zinc-200'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Presentation size={14} />
              <span>Slides</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'table'}
              onClick={() => {
                setPenActive(false);
                setSidebarOpen(false);
                setViewMode('table');
              }}
              className={`h-8 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? chipActive
                  : boardDark
                  ? 'text-zinc-400 hover:text-zinc-200'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Table2 size={14} />
              <span>Table</span>
            </button>
          </div>

          {/* Right: Utility Icons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowPrintReport(true)}
              className={`h-9 px-2.5 lg:px-3.5 rounded-full border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-xs font-bold ${chipIdle}`}
              title="Print Detailed Report / Matrix PDF"
              aria-label="Print Detailed Discussion Report"
            >
              <Printer size={15} />
              <span className="hidden lg:inline">Print Report</span>
            </button>
            <button
              type="button"
              onClick={() => setBoardDark((v) => !v)}
              className={`h-9 w-9 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${chipIdle}`}
              title={boardDark ? 'Switch to Light Board' : 'Switch to Dark Board'}
              aria-label="Toggle board theme"
            >
              {boardDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`hidden md:flex h-9 w-9 rounded-full border items-center justify-center cursor-pointer transition-colors ${chipIdle}`}
              title="Toggle fullscreen (F)"
              aria-label="Toggle fullscreen"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <div className={`hidden sm:block w-px h-5 mx-0.5 ${boardDark ? 'bg-zinc-800' : 'bg-zinc-300'}`} />
            <button
              type="button"
              onClick={onClose}
              className={`h-9 w-9 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${chipIdle}`}
              title="Exit discussion (Esc)"
              aria-label="Close discussion"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Mobile Full-Width Format Switcher (< md) */}
        <div
          className={`md:hidden px-3 pb-2.5 flex items-center gap-2`}
        >
          <div
            className={`w-full grid grid-cols-2 p-1 rounded-full border ${
              boardDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-200/70 border-zinc-200'
            }`}
            role="tablist"
            aria-label="Discussion format"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'slides'}
              onClick={() => setViewMode('slides')}
              className={`h-8 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'slides'
                  ? chipActive
                  : boardDark
                  ? 'text-zinc-400'
                  : 'text-zinc-600'
              }`}
            >
              <Presentation size={14} />
              <span>Slides</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'table'}
              onClick={() => {
                setPenActive(false);
                setSidebarOpen(false);
                setViewMode('table');
              }}
              className={`h-8 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'table'
                  ? chipActive
                  : boardDark
                  ? 'text-zinc-400'
                  : 'text-zinc-600'
              }`}
            >
              <Table2 size={14} />
              <span>Table</span>
            </button>
          </div>
        </div>

        {/* ── Row 2: Dedicated Mode Toolbar (Scrollable single-line on phones, full inline on desktop) ── */}
        {viewMode === 'slides' ? (
          <div
            className={`px-3 sm:px-6 py-2 border-t flex items-center justify-between gap-2 overflow-x-auto no-scrollbar ${
              boardDark ? 'border-zinc-800/80 bg-[#0d0d0f]' : 'border-zinc-200/80 bg-white'
            }`}
          >
            {/* Left: Quick Sort + Progress */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="relative inline-flex items-center">
                <ArrowUpDown size={13} className={`absolute left-3 pointer-events-none ${mutedText}`} />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  aria-label="Sort questions"
                  className={`h-8 sm:h-9 pl-8 pr-7 rounded-full border text-xs font-semibold outline-none cursor-pointer ${
                    boardDark
                      ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                  }`}
                >
                  <option value="hardest">Hardest First</option>
                  <option value="most_wrong">Most Wrong</option>
                  <option value="most_skipped">Most Skipped</option>
                  <option value="lowest_attempt">Lowest Attempt Rate</option>
                  <option value="top_trap">Biggest Trap %</option>
                  <option value="easiest">Easiest First</option>
                  <option value="paper_order">Paper Order (Q1 → QN)</option>
                </select>
              </div>
              <span className={`hidden sm:inline text-xs font-mono font-semibold tabular-nums px-1.5 ${mutedText}`}>
                {filteredQuestions.length > 0 ? safeIdx + 1 : 0} / {filteredQuestions.length}
              </span>
            </div>

            {/* Right: Projector Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Font Scale (Desktop/Tablet) */}
              <div
                className={`hidden sm:inline-flex items-center rounded-full border p-0.5 ${
                  boardDark ? 'border-zinc-800 bg-zinc-900' : 'border-zinc-200 bg-zinc-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFontScaleIdx((i) => Math.max(0, i - 1))}
                  disabled={fontScaleIdx === 0}
                  className="w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  title="Smaller text"
                >
                  <Minus size={13} />
                </button>
                <span className="text-[11px] font-bold font-mono px-1.5 w-7 text-center">{scale.label}</span>
                <button
                  type="button"
                  onClick={() => setFontScaleIdx((i) => Math.min(FONT_SCALES.length - 1, i + 1))}
                  disabled={fontScaleIdx === FONT_SCALES.length - 1}
                  className="w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  title="Larger text (projector)"
                >
                  <Plus size={13} />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRevealStatsToStudents((v) => !v)}
                className={`h-8 sm:h-9 px-3 sm:px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  revealStatsToStudents ? 'bg-emerald-600 border-emerald-600 text-white' : chipIdle
                }`}
                title="Show or hide class attempt rate, accuracy & option poll (S)"
              >
                <BarChart3 size={13.5} />
                <span>{revealStatsToStudents ? 'Stats On' : 'Stats'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAnswer((v) => !v)}
                className={`h-8 sm:h-9 px-3 sm:px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  showAnswer ? chipActive : chipIdle
                }`}
                title="Show or hide correct answer (R or Space)"
              >
                {showAnswer ? <EyeOff size={13.5} /> : <Eye size={13.5} />}
                <span>{showAnswer ? 'Hide Ans' : 'Answer'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPenActive((v) => !v)}
                className={`h-8 sm:h-9 px-3 sm:px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  penActive ? 'bg-red-600 border-red-600 text-white' : chipIdle
                }`}
                title="Draw / circle on question (P)"
              >
                <PenTool size={13.5} />
                <span className="hidden sm:inline">Pen</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`px-3 sm:px-6 py-2.5 border-t space-y-2.5 ${
              boardDark ? 'border-zinc-800/80 bg-[#0d0d0f]' : 'border-zinc-200/80 bg-white'
            }`}
          >
            {/* Compact Mobile Top Bar for Table View */}
            <div className="flex items-center gap-2 md:hidden">
              <div className="relative flex-1 min-w-0">
                <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Q# or text…"
                  className={`h-9 w-full pl-8 pr-3 rounded-full border text-xs outline-none ${
                    boardDark
                      ? 'bg-zinc-900 border-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className={`h-9 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  mobileFiltersOpen || activeFilterCount > 0 ? chipActive : chipIdle
                }`}
              >
                <SlidersHorizontal size={13.5} />
                <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTableAnswers((v) => !v)}
                className={`h-9 w-9 rounded-full border inline-flex items-center justify-center shrink-0 cursor-pointer ${
                  showTableAnswers ? 'bg-emerald-600 border-emerald-600 text-white' : chipIdle
                }`}
                title="Show/Hide Answer Keys"
                aria-label="Toggle answer keys"
              >
                {showTableAnswers ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>

            {/* Collapsible Mobile Filters Drawer / Always-Visible Desktop Filter Row */}
            <div className={`${mobileFiltersOpen ? 'flex' : 'hidden'} md:flex flex-wrap items-center justify-between gap-2.5`}>
              {/* Left: Search (desktop) + Sort + Subject + Bucket */}
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                <div className="relative hidden md:block">
                  <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Q# or text…"
                    className={`h-9 w-48 lg:w-52 pl-8 pr-3 rounded-full border text-xs outline-none ${
                      boardDark
                        ? 'bg-zinc-900 border-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                    }`}
                  />
                </div>

                <div className="relative inline-flex items-center w-full sm:w-auto">
                  <ArrowUpDown size={13} className={`absolute left-3 pointer-events-none ${mutedText}`} />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    aria-label="Sort table"
                    className={`h-9 w-full sm:w-auto pl-8 pr-8 rounded-full border text-xs font-semibold outline-none cursor-pointer ${
                      boardDark
                        ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                    }`}
                  >
                    <option value="hardest">Hardest First (% Right)</option>
                    <option value="most_wrong">Most Wrong Count</option>
                    <option value="most_skipped">Most Skipped First</option>
                    <option value="lowest_attempt">Lowest Attempt Rate</option>
                    <option value="top_trap">Biggest Trap %</option>
                    <option value="easiest">Easiest First (% Right)</option>
                    <option value="paper_order">Paper Order (Q1 → QN)</option>
                  </select>
                </div>

                <div className={`w-px h-5 hidden lg:block ${boardDark ? 'bg-zinc-800' : 'bg-zinc-200'}`} />

                <div className="flex items-center gap-1 flex-wrap">
                  {['ALL', ...subjects].map((subj) => (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => setSubjectFilter(subj)}
                      className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                        subjectFilter === subj ? chipActive : chipIdle
                      }`}
                    >
                      {subj === 'ALL' ? 'All Subjects' : SUBJECT_LABELS[subj] || subj}
                    </button>
                  ))}
                </div>

                <select
                  value={bucketFilter}
                  onChange={(e) => setBucketFilter(e.target.value as BucketFilter)}
                  aria-label="Filter by difficulty"
                  className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold outline-none cursor-pointer ${
                    boardDark
                      ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                  }`}
                >
                  <option value="ALL">All Questions ({data.summary.totalQuestions})</option>
                  <option value="NEEDS_DISC">&lt;50% Right ({data.summary.needsDiscussionCount})</option>
                  <option value="HARD">Hard ({data.summary.hardCount})</option>
                  <option value="MEDIUM">Medium ({data.summary.mediumCount})</option>
                  <option value="EASY">Easy ({data.summary.easyCount})</option>
                  <option value="UNDISCUSSED">Not Discussed Yet</option>
                </select>
              </div>

              {/* Right: Table Privacy Controls */}
              <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setMaskTableStats((v) => !v)}
                  className={`h-9 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    maskTableStats ? chipActive : chipIdle
                  }`}
                  title="Quickly hide class stats"
                >
                  <BarChart3 size={14} />
                  <span>{maskTableStats ? 'Show Stats' : 'Hide Stats'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTableAnswers((v) => !v)}
                  className={`h-9 px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    showTableAnswers ? 'bg-emerald-600 border-emerald-600 text-white' : chipIdle
                  }`}
                  title="Show or hide correct answer keys (R)"
                >
                  {showTableAnswers ? <EyeOff size={14} /> : <Eye size={14} />}
                  <span>{showTableAnswers ? 'Hide Answers' : 'Show Answers'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* ── Main Content: Either Full-Width Teacher Table / Mobile Cards OR Slide Presentation Stage ── */}
      {viewMode === 'table' ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Summary Strip (Swipeable row on mobile, 6-col grid on md+) */}
          <div
            className={`px-3 sm:px-6 py-2.5 sm:py-3 border-b flex overflow-x-auto gap-2 md:grid md:grid-cols-6 shrink-0 no-scrollbar ${
              boardDark ? 'border-zinc-800/70 bg-[#101012]' : 'border-zinc-200/80 bg-zinc-50/70'
            }`}
          >
            {[
              { label: 'Showing', value: `${filteredQuestions.length}/${data.summary.totalQuestions}`, tone: '' },
              { label: 'Attended', value: String(data.summary.totalAttended), tone: '' },
              { label: 'Avg Acc.', value: maskTableStats ? 'Hidden' : `${data.summary.avgAccuracyPct}%`, tone: '' },
              { label: '<50% Right', value: maskTableStats ? '—' : String(data.summary.needsDiscussionCount), tone: 'text-amber-600 dark:text-amber-400' },
              { label: 'Hard (<40%)', value: maskTableStats ? '—' : String(data.summary.hardCount), tone: 'text-red-600 dark:text-red-400' },
              { label: 'Discussed', value: `${discussedIds.size}/${data.summary.totalQuestions}`, tone: 'text-emerald-600 dark:text-emerald-400' },
            ].map((item) => (
              <div
                key={item.label}
                className={`rounded-xl border px-3 py-1.5 sm:py-2 min-w-[104px] md:min-w-0 shrink-0 ${cardBg}`}
              >
                <p className={`text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap ${mutedText}`}>
                  {item.label}
                </p>
                <p className={`text-[15px] sm:text-[16px] font-extrabold font-mono tabular-nums mt-0.5 ${item.tone}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          {/* Question Analytics Content: Card List on Mobile (<md), Full Table Matrix on Desktop (md+) */}
          <div className="flex-1 overflow-auto">
            {filteredQuestions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-3 p-8">
                <p className="text-base font-bold">No questions match these filters.</p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className={`px-4 h-9 rounded-full border text-xs font-semibold cursor-pointer ${chipIdle}`}
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <>
                {/* Mobile Analytics Cards (< md) */}
                <div className="md:hidden p-3 space-y-3 pb-8">
                  {filteredQuestions.map((q, idx) => {
                    const done = discussedIds.has(q._id);
                    const hasDiagram = Boolean(q.diagramUrl || (q.diagramUrls && q.diagramUrls.length > 0));
                    const bucketClass =
                      q.difficultyBucket === 'HARD'
                        ? 'bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/25'
                        : q.difficultyBucket === 'MEDIUM'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';

                    return (
                      <div
                        key={`m-${q._id}`}
                        className={`rounded-2xl border p-3.5 space-y-3 ${cardBg} ${done ? 'opacity-70' : ''}`}
                      >
                        {/* Top row */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-zinc-500/12 shrink-0">
                              Q{q.paperIndex}
                            </span>
                            <span className={`text-[11px] font-semibold truncate ${mutedText}`}>
                              {SUBJECT_LABELS[q.subject] || q.subject}
                            </span>
                            <span className={`text-[10px] font-mono shrink-0 ${mutedText}`}>
                              +{q.marks}/−{q.negativeMarks}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!maskTableStats && (
                              <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] font-bold tabular-nums ${bucketClass}`}>
                                {q.accuracyPct}%
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleDiscussed(q._id)}
                              className={`h-7 w-7 rounded-full border inline-flex items-center justify-center cursor-pointer ${
                                done ? 'bg-emerald-600 border-emerald-600 text-white' : chipIdle
                              }`}
                              aria-label="Toggle discussed"
                            >
                              <CheckCircle2 size={13} />
                            </button>
                          </div>
                        </div>

                        {/* Question Preview */}
                        <div className="text-[13px] leading-snug line-clamp-3 overflow-hidden">
                          <RichTextDisplay html={q.text} />
                        </div>
                        {hasDiagram && (
                          <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${mutedText}`}>
                            <ImageIcon size={11} /> Includes diagram
                          </span>
                        )}

                        {/* 3 Metric Tiles */}
                        {!maskTableStats && (
                          <>
                            <div className="grid grid-cols-3 gap-2">
                              <div className={`rounded-xl border px-2.5 py-1.5 text-center ${boardDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                                <p className={`text-[9.5px] uppercase font-bold ${mutedText}`}>Attempted</p>
                                <p className="font-mono text-xs font-extrabold tabular-nums mt-0.5">
                                  {q.attemptRatePct}%
                                </p>
                                <p className={`font-mono text-[9.5px] ${mutedText}`}>
                                  {q.attemptedCount}/{q.totalAttended}
                                </p>
                              </div>
                              <div className={`rounded-xl border px-2.5 py-1.5 text-center ${boardDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                                <p className={`text-[9.5px] uppercase font-bold ${mutedText}`}>Wrong</p>
                                <p className="font-mono text-xs font-extrabold text-red-600 dark:text-red-400 tabular-nums mt-0.5">
                                  {q.wrongCount}
                                </p>
                                <p className={`font-mono text-[9.5px] ${mutedText}`}>{q.wrongPct}%</p>
                              </div>
                              <div className={`rounded-xl border px-2.5 py-1.5 text-center ${boardDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                                <p className={`text-[9.5px] uppercase font-bold ${mutedText}`}>Skipped</p>
                                <p className="font-mono text-xs font-extrabold tabular-nums mt-0.5">
                                  {q.skippedCount}
                                </p>
                                <p className={`font-mono text-[9.5px] ${mutedText}`}>{q.skippedPct}%</p>
                              </div>
                            </div>

                            {/* 4-Option Mini Split Bars */}
                            <div className="grid grid-cols-4 gap-1.5">
                              {OPTION_LETTERS.map((letter) => {
                                const count = q.optionCounts[letter] || 0;
                                const pct = q.totalAttended > 0 ? Math.round((count / q.totalAttended) * 100) : 0;
                                const isAns = showTableAnswers && letter === q.correctAnswer;
                                const isTrap = !isAns && q.topTrapOption === letter && q.topTrapPct >= 25;
                                return (
                                  <div key={letter} className="text-center">
                                    <div
                                      className={`h-6 rounded-md relative overflow-hidden border flex items-end justify-center ${
                                        isAns
                                          ? 'border-emerald-500/70 bg-emerald-500/10'
                                          : isTrap
                                          ? 'border-amber-500/60 bg-amber-500/10'
                                          : boardDark
                                          ? 'border-zinc-800 bg-zinc-900'
                                          : 'border-zinc-200 bg-zinc-100'
                                      }`}
                                    >
                                      <div
                                        className={`w-full ${
                                          isAns
                                            ? 'bg-emerald-500/45'
                                            : isTrap
                                            ? 'bg-amber-500/45'
                                            : boardDark
                                            ? 'bg-zinc-600'
                                            : 'bg-zinc-400/70'
                                        }`}
                                        style={{ height: `${Math.max(count > 0 ? 14 : 0, pct)}%` }}
                                      />
                                    </div>
                                    <p
                                      className={`text-[10px] font-mono mt-0.5 tabular-nums ${
                                        isAns
                                          ? 'font-extrabold text-emerald-600 dark:text-emerald-400'
                                          : isTrap
                                          ? 'font-bold text-amber-600 dark:text-amber-400'
                                          : mutedText
                                      }`}
                                    >
                                      {letter}: {pct}%
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}

                        {/* Card Footer */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-200/60 dark:border-zinc-800/70">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {showTableAnswers && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[10.5px] font-extrabold">
                                Key: {q.correctAnswer}
                              </span>
                            )}
                            {!maskTableStats && q.topTrapOption && q.topTrapCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold font-mono">
                                Trap: {q.topTrapOption} ({q.topTrapPct}%)
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => openQuestionInSlides(idx)}
                            className={`h-8 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 ${chipActive}`}
                          >
                            Present <ArrowUpRight size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Full Matrix Table (md+) */}
                <div className="hidden md:block">
                <table className="w-full min-w-[1040px] border-collapse text-left">
                <thead
                  className={`sticky top-0 z-10 text-[11px] font-bold uppercase tracking-wider border-b ${
                    boardDark
                      ? 'bg-[#141417] border-zinc-800 text-zinc-400'
                      : 'bg-zinc-100 border-zinc-200 text-zinc-600'
                  }`}
                >
                  <tr>
                    <th className="py-3 pl-5 pr-3 w-20">
                      <button
                        type="button"
                        onClick={() => setSortBy('paper_order')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Q#
                      </button>
                    </th>
                    <th className="py-3 px-3 w-24">Subject</th>
                    <th className="py-3 px-3 min-w-[260px] max-w-[380px]">Question Preview</th>
                    <th className="py-3 px-3 w-28 text-right">
                      <button
                        type="button"
                        onClick={() => setSortBy('lowest_attempt')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Attempted
                      </button>
                    </th>
                    <th className="py-3 px-3 w-32 text-right">
                      <button
                        type="button"
                        onClick={() => setSortBy(sortBy === 'hardest' ? 'easiest' : 'hardest')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Accuracy
                      </button>
                    </th>
                    <th className="py-3 px-3 w-20 text-right">
                      <button
                        type="button"
                        onClick={() => setSortBy('most_wrong')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Wrong
                      </button>
                    </th>
                    <th className="py-3 px-3 w-24 text-right">
                      <button
                        type="button"
                        onClick={() => setSortBy('most_skipped')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Skipped
                      </button>
                    </th>
                    <th className="py-3 px-3 w-52">Option Split (A · B · C · D)</th>
                    <th className="py-3 px-3 w-32">
                      <button
                        type="button"
                        onClick={() => setSortBy('top_trap')}
                        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        Top Trap
                      </button>
                    </th>
                    {showTableAnswers && (
                      <th className="py-3 px-2 w-14 text-center">Key</th>
                    )}
                    <th className="py-3 px-2 w-20 text-center">Done</th>
                    <th className="py-3 pl-2 pr-5 w-28 text-right">Slide</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${boardDark ? 'divide-zinc-800/70' : 'divide-zinc-200/80'}`}>
                  {filteredQuestions.map((q, idx) => {
                    const done = discussedIds.has(q._id);
                    const hasDiagram = Boolean(q.diagramUrl || (q.diagramUrls && q.diagramUrls.length > 0));
                    const bucketClass =
                      q.difficultyBucket === 'HARD'
                        ? 'bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/25'
                        : q.difficultyBucket === 'MEDIUM'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';

                    return (
                      <tr
                        key={q._id}
                        className={`transition-colors align-top ${
                          boardDark ? 'hover:bg-zinc-900/70' : 'hover:bg-zinc-50'
                        } ${done ? 'opacity-65' : ''}`}
                      >
                        {/* Q# */}
                        <td className="py-3.5 pl-5 pr-3">
                          <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-full bg-zinc-500/10 inline-block">
                            Q{q.paperIndex}
                          </span>
                          <p className={`text-[10px] font-mono mt-1 ${mutedText}`}>
                            +{q.marks}/−{q.negativeMarks}
                          </p>
                        </td>

                        {/* Subject */}
                        <td className="py-3.5 px-3">
                          <span className={`text-xs font-semibold ${mutedText}`}>
                            {SUBJECT_LABELS[q.subject] || q.subject}
                          </span>
                        </td>

                        {/* Question Preview */}
                        <td className="py-3.5 px-3 max-w-[380px]">
                          <div className="text-[12.5px] leading-snug line-clamp-2 overflow-hidden">
                            <RichTextDisplay html={q.text} />
                          </div>
                          {hasDiagram && (
                            <span className={`inline-flex items-center gap-1 mt-1.5 text-[10.5px] font-semibold ${mutedText}`}>
                              <ImageIcon size={11} /> Includes diagram
                            </span>
                          )}
                        </td>

                        {/* Attempted */}
                        <td className="py-3.5 px-3 text-right">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          ) : (
                            <div>
                              <span className="font-mono text-xs font-bold tabular-nums">
                                {q.attemptRatePct}%
                              </span>
                              <p className={`text-[10.5px] font-mono tabular-nums ${mutedText}`}>
                                {q.attemptedCount}/{q.totalAttended}
                              </p>
                              <div className={`w-full h-1.5 rounded-full mt-1.5 overflow-hidden ${boardDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                                <div
                                  className="h-full bg-blue-500 rounded-full"
                                  style={{ width: `${Math.min(100, q.attemptRatePct)}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Accuracy */}
                        <td className="py-3.5 px-3 text-right">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          ) : (
                            <div className="inline-flex flex-col items-end">
                              <span className={`px-2 py-0.5 rounded-full border font-mono text-[11.5px] font-bold tabular-nums ${bucketClass}`}>
                                {q.accuracyPct}%
                              </span>
                              <p className={`text-[10.5px] font-mono mt-1 tabular-nums ${mutedText}`}>
                                {q.correctCount} right
                              </p>
                            </div>
                          )}
                        </td>

                        {/* Wrong */}
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          ) : (
                            <>
                              <span className="text-xs font-bold text-red-600 dark:text-red-400">
                                {q.wrongCount}
                              </span>
                              <p className={`text-[10.5px] ${mutedText}`}>{q.wrongPct}%</p>
                            </>
                          )}
                        </td>

                        {/* Skipped */}
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          ) : (
                            <>
                              <span className="text-xs font-bold">{q.skippedCount}</span>
                              <p className={`text-[10.5px] ${mutedText}`}>{q.skippedPct}%</p>
                            </>
                          )}
                        </td>

                        {/* Option Split */}
                        <td className="py-3.5 px-3">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>Hidden</span>
                          ) : (
                            <div className="grid grid-cols-4 gap-1.5">
                              {OPTION_LETTERS.map((letter) => {
                                const count = q.optionCounts[letter] || 0;
                                const pct = q.totalAttended > 0 ? Math.round((count / q.totalAttended) * 100) : 0;
                                const isAns = showTableAnswers && letter === q.correctAnswer;
                                const isTrap = !isAns && q.topTrapOption === letter && q.topTrapPct >= 25;
                                return (
                                  <div
                                    key={letter}
                                    title={`Option ${letter}: ${count} students (${pct}%)`}
                                    className="text-center"
                                  >
                                    <div
                                      className={`h-6 rounded-md relative overflow-hidden border flex items-end justify-center ${
                                        isAns
                                          ? 'border-emerald-500/70 bg-emerald-500/10'
                                          : isTrap
                                          ? 'border-amber-500/60 bg-amber-500/10'
                                          : boardDark
                                          ? 'border-zinc-800 bg-zinc-900'
                                          : 'border-zinc-200 bg-zinc-100'
                                      }`}
                                    >
                                      <div
                                        className={`w-full ${
                                          isAns
                                            ? 'bg-emerald-500/45'
                                            : isTrap
                                            ? 'bg-amber-500/45'
                                            : boardDark
                                            ? 'bg-zinc-600'
                                            : 'bg-zinc-400/70'
                                        }`}
                                        style={{ height: `${Math.max(count > 0 ? 12 : 0, pct)}%` }}
                                      />
                                    </div>
                                    <p
                                      className={`text-[10px] font-mono mt-0.5 tabular-nums ${
                                        isAns
                                          ? 'font-extrabold text-emerald-600 dark:text-emerald-400'
                                          : isTrap
                                          ? 'font-bold text-amber-600 dark:text-amber-400'
                                          : mutedText
                                      }`}
                                    >
                                      {letter}:{pct}%
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>

                        {/* Top Trap */}
                        <td className="py-3.5 px-3">
                          {maskTableStats ? (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          ) : q.topTrapOption && q.topTrapCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-bold font-mono whitespace-nowrap">
                              Opt {q.topTrapOption} · {q.topTrapPct}%
                            </span>
                          ) : (
                            <span className={`text-xs ${mutedText}`}>—</span>
                          )}
                        </td>

                        {/* Answer Key */}
                        {showTableAnswers && (
                          <td className="py-3.5 px-2 text-center">
                            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-emerald-600 text-white font-mono text-xs font-extrabold">
                              {q.correctAnswer}
                            </span>
                          </td>
                        )}

                        {/* Discussed */}
                        <td className="py-3.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => toggleDiscussed(q._id)}
                            className={`h-8 w-8 rounded-full border inline-flex items-center justify-center cursor-pointer transition-colors ${
                              done
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : chipIdle
                            }`}
                            title={done ? 'Marked discussed' : 'Mark as discussed'}
                          >
                            <CheckCircle2 size={14} />
                          </button>
                        </td>

                        {/* Jump to Slide */}
                        <td className="py-3.5 pl-2 pr-5 text-right">
                          <button
                            type="button"
                            onClick={() => openQuestionInSlides(idx)}
                            className={`h-8 px-3 rounded-full border text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${chipIdle}`}
                            title={`Open Q${q.paperIndex} in Slides View`}
                          >
                            Present <ArrowUpRight size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* ── Slide Presentation Split: Overlay Drawer (mobile) / Docked Sidebar (md+) + Stage ── */
        <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {sidebarOpen && (
          <>
          {/* Mobile Backdrop */}
          <div
            className="fixed inset-0 z-[1215] bg-black/45 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className={`fixed inset-y-0 left-0 z-[1220] md:static w-[84vw] max-w-[320px] md:w-72 lg:w-80 border-r shadow-2xl md:shadow-none flex flex-col shrink-0 min-h-0 ${chromeBg}`}>
            <div className={`px-3 py-2.5 border-b flex items-center justify-between md:hidden ${boardDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
              <span className="text-xs font-bold uppercase tracking-wider">Question Queue</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className={`h-8 w-8 rounded-full border flex items-center justify-center cursor-pointer ${chipIdle}`}
                aria-label="Close queue"
              >
                <X size={15} />
              </button>
            </div>
            <div className={`p-3 space-y-2.5 border-b ${boardDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
              {/* Search */}
              <div className="relative">
                <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Jump Q# or search…"
                  className={`w-full h-8 pl-8 pr-3 rounded-full border text-xs outline-none ${
                    boardDark
                      ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
                      : 'bg-white border-zinc-200 text-zinc-900'
                  }`}
                />
              </div>

              {/* Multiple Sort Modes */}
              <div>
                <label className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${mutedText}`}>
                  Sort Questions By
                </label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className={`w-full h-8 px-2.5 rounded-lg border text-xs font-semibold outline-none cursor-pointer ${
                    boardDark
                      ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
                      : 'bg-white border-zinc-200 text-zinc-900'
                  }`}
                >
                  <option value="hardest">Hardest First (Lowest % Right)</option>
                  <option value="most_wrong">Most Wrong Count</option>
                  <option value="most_skipped">Most Skipped First</option>
                  <option value="lowest_attempt">Lowest Attempt Rate</option>
                  <option value="top_trap">Biggest Trap (Wrong Option %)</option>
                  <option value="easiest">Easiest First (Highest % Right)</option>
                  <option value="paper_order">Paper Order (Q1 → QN)</option>
                </select>
              </div>

              {/* Subject Filter */}
              <div className="flex flex-wrap gap-1">
                {['ALL', ...subjects].map((subj) => (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => setSubjectFilter(subj)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer ${
                      subjectFilter === subj ? chipActive : chipIdle
                    }`}
                  >
                    {subj === 'ALL' ? 'All' : SUBJECT_LABELS[subj] || subj}
                  </button>
                ))}
              </div>

              {/* Accuracy / Status Filter */}
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'NEEDS_DISC', label: '<50% Right' },
                    { id: 'HARD', label: 'Hard' },
                    { id: 'UNDISCUSSED', label: 'Left' },
                  ] as Array<{ id: BucketFilter; label: string }>
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBucketFilter(b.id)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer ${
                      bucketFilter === b.id ? chipActive : chipIdle
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Question List (stats shown ONLY when teacher enables Reveal Stats, keeping projector private!) */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredQuestions.map((q, idx) => {
                const active = idx === safeIdx;
                const done = discussedIds.has(q._id);
                return (
                  <button
                    key={q._id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      if (window.innerWidth < 768) setSidebarOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? chipActive
                        : boardDark
                        ? 'border-transparent hover:bg-zinc-900 text-zinc-200'
                        : 'border-transparent hover:bg-white text-zinc-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold shrink-0">Q{q.paperIndex}</span>
                      <span className={`truncate text-[11px] ${active ? 'opacity-80' : mutedText}`}>
                        {SUBJECT_LABELS[q.subject] || q.subject}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {revealStatsToStudents && q.totalAttended > 0 && (
                        <span className="font-mono text-[10.5px] font-bold opacity-85">
                          {Math.round(q.accuracyPct)}%
                        </span>
                      )}
                      {done && <CheckCircle2 size={13} className="text-emerald-500" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
          </>
        )}

        {/* Presentation Canvas Area (relative wrapper holds pen canvas accurately) */}
        <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
        <main
          onTouchStart={handleSlideTouchStart}
          onTouchEnd={handleSlideTouchEnd}
          className="flex-1 min-w-0 overflow-y-auto p-3.5 sm:p-8 lg:p-10"
        >
          {!currentQ ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2">
              <p className="text-base font-bold">No questions match this filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSubjectFilter('ALL');
                  setBucketFilter('ALL');
                  setSearchQuery('');
                }}
                className={`px-4 h-9 rounded-full border text-xs font-semibold cursor-pointer ${chipIdle}`}
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="max-w-5xl mx-auto space-y-6 pb-20">
              {/* Slide Metadata */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-3.5 py-1 rounded-full font-mono font-extrabold text-sm ${chipActive}`}>
                    Q{currentQ.paperIndex}
                  </span>
                  <span className={`px-3 py-1 rounded-full border text-xs font-bold ${chipIdle}`}>
                    {SUBJECT_LABELS[currentQ.subject] || currentQ.subject}
                  </span>
                  <span className={`text-xs font-mono font-semibold ${mutedText}`}>
                    +{currentQ.marks} / −{currentQ.negativeMarks}
                  </span>
                  {revealStatsToStudents && currentQ.totalAttended > 0 && (
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold border ${
                        currentQ.difficultyBucket === 'HARD'
                          ? 'bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/30'
                          : currentQ.difficultyBucket === 'MEDIUM'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {currentQ.accuracyPct}% right · {currentQ.attemptRatePct}% attempted · {currentQ.skippedCount} skipped
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => toggleDiscussed(currentQ._id)}
                  className={`h-8 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    discussedIds.has(currentQ._id)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : chipIdle
                  }`}
                  title="Mark question as discussed (Shortcut: M)"
                >
                  <CheckCircle2 size={13} />
                  {discussedIds.has(currentQ._id) ? 'Discussed' : 'Mark Discussed'}
                </button>
              </div>

              {/* Question Stem */}
              <div className={`rounded-2xl sm:rounded-3xl border p-4 sm:p-8 leading-relaxed font-medium ${cardBg} ${scale.qClass}`}>
                <RichTextDisplay html={currentQ.text} />

                {diagrams.length > 0 && (
                  <div className="mt-5 flex flex-wrap justify-center gap-4">
                    {diagrams.map((url, idx) => (
                      <img
                        key={idx}
                        src={url}
                        alt={`Q${currentQ.paperIndex} diagram`}
                        onClick={() => setExpandedImage(url)}
                        className="max-h-80 max-w-full object-contain rounded-2xl bg-white p-2 border border-zinc-200 cursor-zoom-in"
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Top Trap Alert (only visible when teacher explicitly turns ON Reveal Stats) */}
              {revealStatsToStudents &&
                currentQ.totalAttended > 0 &&
                currentQ.topTrapOption &&
                currentQ.topTrapPct >= 25 && (
                  <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-amber-800 dark:text-amber-200">
                    <AlertTriangle size={16} className="shrink-0" />
                    <span>
                      Common trap: <strong>{currentQ.topTrapPct}% ({currentQ.topTrapCount} students)</strong> picked Option ({currentQ.topTrapOption})
                      {showAnswer ? ` — correct answer is Option (${currentQ.correctAnswer}).` : '.'}
                    </span>
                  </div>
                )}

              {/* 4 Options with Optional Live Poll Bars */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {currentQ.options.map((opt, idx) => {
                  const letter = OPTION_LETTERS[idx];
                  const isCorrect = showAnswer && letter === currentQ.correctAnswer;
                  const count = currentQ.optionCounts[letter] || 0;
                  const pct =
                    currentQ.totalAttended > 0
                      ? Math.round((count / currentQ.totalAttended) * 100)
                      : 0;
                  const isTopTrap =
                    revealStatsToStudents &&
                    currentQ.topTrapOption === letter &&
                    currentQ.topTrapPct >= 25;

                  return (
                    <div
                      key={letter}
                      className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 transition-all ${
                        isCorrect
                          ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                          : isTopTrap
                          ? 'border-amber-500/60 bg-amber-500/5'
                          : cardBg
                      }`}
                    >
                      {/* Poll Progress Fill (hidden until Reveal Stats is explicitly turned ON) */}
                      {revealStatsToStudents && currentQ.totalAttended > 0 && (
                        <div
                          className={`absolute inset-y-0 left-0 transition-all duration-500 pointer-events-none ${
                            isCorrect
                              ? 'bg-emerald-500/20'
                              : isTopTrap
                              ? 'bg-amber-500/15'
                              : boardDark
                              ? 'bg-white/8'
                              : 'bg-zinc-900/6'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      )}

                      <div className="relative flex items-start gap-3">
                        <span
                          className={`w-8 h-8 rounded-full font-mono font-extrabold text-sm flex items-center justify-center shrink-0 mt-0.5 ${
                            isCorrect
                              ? 'bg-emerald-600 text-white'
                              : boardDark
                              ? 'bg-zinc-800 text-zinc-200'
                              : 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          {letter}
                        </span>
                        <div className={`flex-1 min-w-0 font-medium ${scale.optClass}`}>
                          <RichTextDisplay html={opt || '—'} />
                        </div>
                        {revealStatsToStudents && currentQ.totalAttended > 0 && (
                          <span className="font-mono text-xs font-bold shrink-0 mt-1 tabular-nums">
                            {pct}% ({count})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          </main>

          {/* Optional Whiteboard Pen Drawing Layer (locked cleanly to slide stage, never covers header/footer) */}
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              if (!penActive) return;
              drawingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              const pt = getNormalizedPoint(e);
              setStrokes((prev) => [...prev, { color: penColor, points: [pt] }]);
            }}
            onPointerMove={(e) => {
              if (!penActive || !drawingRef.current) return;
              const pt = getNormalizedPoint(e);
              setStrokes((prev) => {
                if (prev.length === 0) return prev;
                const copy = [...prev];
                const last = copy[copy.length - 1];
                copy[copy.length - 1] = { ...last, points: [...last.points, pt] };
                return copy;
              });
            }}
            onPointerUp={() => {
              drawingRef.current = false;
            }}
            onPointerCancel={() => {
              drawingRef.current = false;
            }}
            className={`absolute inset-0 w-full h-full z-[1205] touch-none ${
              penActive ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
            }`}
          />
        </div>
      </div>
      )}

      {/* Pen Floating Palette (Slides View only) */}
      {viewMode === 'slides' && penActive && (
        <div className={`fixed bottom-16 right-5 z-[1210] rounded-full border px-3 py-1.5 shadow-xl flex items-center gap-2 ${chromeBg}`}>
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setPenColor(c)}
              className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                penColor === c ? 'scale-125 ring-2 ring-offset-1 ring-zinc-400' : ''
              }`}
              style={{ background: c }}
              title="Pen color"
            />
          ))}
          <button
            type="button"
            onClick={() => setStrokes((s) => s.slice(0, -1))}
            disabled={strokes.length === 0}
            className="w-7 h-7 rounded-full hover:bg-zinc-500/15 flex items-center justify-center disabled:opacity-35 cursor-pointer"
            title="Undo stroke"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => setStrokes([])}
            disabled={strokes.length === 0}
            className="w-7 h-7 rounded-full hover:bg-red-500/15 text-red-500 flex items-center justify-center disabled:opacity-35 cursor-pointer"
            title="Clear ink"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}

      {/* ── Bottom Slide Navigation Bar (Slides View only, safe-area aware) ─────────────────────── */}
      {viewMode === 'slides' && (
      <footer className={`border-t px-3 sm:px-6 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2.5 shrink-0 ${chromeBg}`}>
        <button
          type="button"
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          disabled={safeIdx <= 0}
          className={`h-10 px-3.5 sm:px-4 rounded-full border text-xs sm:text-sm font-bold inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer shrink-0 ${chipIdle}`}
        >
          <ChevronLeft size={16} />
          <span>Prev</span>
        </button>

        <div className="flex items-center gap-3 text-xs font-mono font-bold tabular-nums min-w-0">
          <span className="whitespace-nowrap">
            {filteredQuestions.length > 0 ? safeIdx + 1 : 0} / {filteredQuestions.length}
          </span>
          <span className={`hidden md:inline font-sans font-medium ${mutedText}`}>
            Keys: ←/→ navigate · R answer · S stats · P pen · M discussed
          </span>
          <span className={`sm:hidden font-sans font-medium text-[10.5px] truncate ${mutedText}`}>
            Swipe ←/→
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCurrentIdx((i) => Math.min(Math.max(0, filteredQuestions.length - 1), i + 1))}
          disabled={safeIdx >= filteredQuestions.length - 1}
          className={`h-10 px-4 sm:px-5 rounded-full border text-xs sm:text-sm font-bold inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer shrink-0 ${chipActive}`}
        >
          <span>Next</span>
          <ChevronRight size={16} />
        </button>
      </footer>
      )}

      {/* Detailed Discussion Report Print Modal (Teacher/Admin Only) */}
      <DiscussionReportPrintModal
        isOpen={showPrintReport}
        onClose={() => setShowPrintReport(false)}
        data={data}
        filteredQuestions={filteredQuestions}
        sortLabel={SORT_LABELS[sortBy]}
        filterSummary={filterSummary}
        discussedIds={discussedIds}
        onOpenPaperPrint={
          onOpenPrint
            ? () => {
                setShowPrintReport(false);
                onOpenPrint();
              }
            : undefined
        }
      />

      {/* Image Lightbox */}
      {expandedImage && (
        <div
          className="fixed inset-0 z-[1250] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setExpandedImage(null)}
        >
          <img
            src={expandedImage}
            alt="Enlarged diagram"
            className="max-w-full max-h-[90vh] object-contain bg-white rounded-2xl p-2"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>,
    document.body
  );
};
