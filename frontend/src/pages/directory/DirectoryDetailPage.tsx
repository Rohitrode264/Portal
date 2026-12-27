import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { KaTeXRenderer } from '../../components/KaTeXRenderer';
import { EditQuestionModal } from '../../components/directory/EditQuestionModal';
import type { BankQuestionData } from '../../components/directory/EditQuestionModal';
import {
  DiagramSyncModal,
  type DiagramSyncStatus,
  type DiagramSyncSummary,
} from '../../components/directory/DiagramSyncModal';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Search,
  Pencil,
  Check,
  X,
  FileText,
  AlertTriangle,
  Image as ImageIcon,
  CheckCircle2,
  FolderOpen,
  Layers,
  ChevronRight,
  Loader2,
  RotateCcw,
  XCircle,
  Ban,
  ShieldCheck,
  Sparkles,
  Wand2,
  GitMerge,
} from 'lucide-react';

interface DirectoryQaSummary {
  totalAudited: number;
  passedCount: number;
  needsReviewCount: number;
  failedCount: number;
  missingAnswerCount: number;
  symbolIssueCount: number;
  aiSolvedCount: number;
  answerMismatchCount: number;
  autoFixedCount: number;
  lastAuditedAt?: string;
}

interface DirectoryMeta {
  _id: string;
  name: string;
  originalFileName: string;
  className: string;
  clusters: string[];
  subject: string;
  subcategory?: string;
  totalQuestions: number;
  status: 'processing' | 'ready' | 'failed' | 'cancelled';
  progress?: string;
  errorMessage?: string;
  qaStatus?: 'IDLE' | 'AUDITING' | 'COMPLETED';
  qaProgress?: string;
  qaSummary?: DirectoryQaSummary;
  diagramSyncStatus?: DiagramSyncStatus;
  diagramSyncProgress?: string;
  diagramSyncSummary?: DiagramSyncSummary;
  createdAt: string;
}

interface ChapterStat {
  name: string;
  count: number;
  hasDiagramsCount: number;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const PAGE_CHUNK = 50;

export const DirectoryDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [directory, setDirectory] = useState<DirectoryMeta | null>(null);
  const [chapters, setChapters] = useState<ChapterStat[]>([]);
  const [questions, setQuestions] = useState<BankQuestionData[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterType, setFilterType] = useState<
    'all' | 'diagrams' | 'missingAnswers' | 'qaIssues' | 'aiVerified'
  >('all');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_CHUNK);

  // Inline Directory Renaming
  const [isEditingName, setIsEditingName] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Question editing modal
  const [editingQuestion, setEditingQuestion] = useState<BankQuestionData | null>(null);
  const [showDiagramSyncModal, setShowDiagramSyncModal] = useState(false);

  // Image lightbox
  const [expandedImage, setExpandedImage] = useState<string | null>(null);

  const [retrying, setRetrying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [startingQa, setStartingQa] = useState(false);
  const [deduplicating, setDeduplicating] = useState(false);
  const [applyingFixId, setApplyingFixId] = useState<string | null>(null);

  const fetchDirectoryDetails = async (quiet = false) => {
    if (!id) return;
    try {
      if (!quiet) setLoading(true);
      const res = await api.get(`/directory/${id}/questions`);
      setDirectory(res.data.directory);
      setChapters(res.data.chapters || []);
      setQuestions(res.data.questions || []);
      setNewName(res.data.directory.name);
    } catch (err: any) {
      console.error('Failed to load directory:', err);
      if (!quiet) toast.error('Failed to load Question Bank details');
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    fetchDirectoryDetails();
  }, [id]);

  // Auto-poll while processing, running QA audit, or syncing diagrams
  useEffect(() => {
    if (
      directory?.status !== 'processing' &&
      directory?.qaStatus !== 'AUDITING' &&
      directory?.diagramSyncStatus !== 'PROCESSING'
    )
      return;
    const interval = setInterval(() => {
      fetchDirectoryDetails(true);
    }, 3500);
    return () => clearInterval(interval);
  }, [directory?.status, directory?.qaStatus, directory?.diagramSyncStatus, id]);

  // Reset pagination chunk when filters change
  useEffect(() => {
    setVisibleLimit(PAGE_CHUNK);
  }, [selectedChapter, filterType, searchQuery]);

  const handleRunQaAudit = async (mode: 'issues_only' | 'verify_all') => {
    if (!id) return;
    setStartingQa(true);
    try {
      const res = await api.post(`/directory/${id}/qa-audit`, { mode });
      toast.success(res.data.message || 'Agentic QA audit started!');
      if (res.data.directory) {
        setDirectory(res.data.directory);
      }
      fetchDirectoryDetails(true);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to start QA audit');
    } finally {
      setStartingQa(false);
    }
  };

  const handleApplyAiFix = async (questionId: string) => {
    setApplyingFixId(questionId);
    try {
      const res = await api.post(`/directory/questions/${questionId}/apply-ai-fix`);
      toast.success(res.data.message || 'Applied AI answer suggestion');
      if (res.data.question) {
        setQuestions((prev) => prev.map((q) => (q._id === questionId ? res.data.question : q)));
      }
      fetchDirectoryDetails(true);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to apply AI fix');
    } finally {
      setApplyingFixId(null);
    }
  };

  const handleDeduplicate = async () => {
    if (!id) return;
    setDeduplicating(true);
    try {
      const res = await api.post(`/directory/${id}/deduplicate`);
      const { removedCount = 0, mergedGroupsCount = 0, conflictGroupsCount = 0 } = res.data || {};
      if (removedCount > 0 && conflictGroupsCount > 0) {
        toast.success(
          `Merged ${mergedGroupsCount} duplicate group${mergedGroupsCount === 1 ? '' : 's'} (removed ${removedCount}). ${conflictGroupsCount} conflict group${conflictGroupsCount === 1 ? '' : 's'} kept for review.`
        );
      } else if (removedCount > 0) {
        toast.success(
          `Merged ${mergedGroupsCount} duplicate group${mergedGroupsCount === 1 ? '' : 's'} and removed ${removedCount} redundant cop${removedCount === 1 ? 'y' : 'ies'}.`
        );
      } else if (conflictGroupsCount > 0) {
        toast(
          `No safe auto-merges found. ${conflictGroupsCount} duplicate group${conflictGroupsCount === 1 ? '' : 's'} have conflicting answers and need manual review.`
        );
      } else {
        toast.success('Duplicate notes refreshed — no exact duplicate copies remain.');
      }
      fetchDirectoryDetails(true);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to merge duplicate questions');
    } finally {
      setDeduplicating(false);
    }
  };

  const handleCancel = async () => {
    if (!id) return;
    setCancelling(true);
    try {
      const res = await api.post(`/directory/${id}/cancel`);
      toast.success(res.data.message || 'AI extraction cancelled.');
      setDirectory(res.data.directory);
      fetchDirectoryDetails(true);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to cancel extraction');
    } finally {
      setCancelling(false);
    }
  };

  const handleRetry = async () => {
    if (!id) return;
    setRetrying(true);
    try {
      const res = await api.post(`/directory/${id}/retry`);
      toast.success(res.data.message || 'AI extraction restarted!');
      setDirectory(res.data.directory);
      fetchDirectoryDetails(true);
    } catch (err: any) {
      toast.error(
        err.response?.data?.error ||
          'Failed to retry extraction. You may re-upload the PDF from Directory.'
      );
    } finally {
      setRetrying(false);
    }
  };

  const handleSaveRename = async () => {
    if (!id || !newName.trim()) return;
    setRenaming(true);
    try {
      const res = await api.patch(`/directory/${id}`, { name: newName.trim() });
      setDirectory(res.data.directory);
      setIsEditingName(false);
      toast.success('Question bank renamed');
    } catch {
      toast.error('Failed to rename directory');
    } finally {
      setRenaming(false);
    }
  };

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (selectedChapter !== 'ALL' && q.chapter !== selectedChapter) {
        return false;
      }
      if (filterType === 'diagrams' && !q.hasDiagram) {
        return false;
      }
      if (filterType === 'missingAnswers' && q.correctOptionIndex >= 0) {
        return false;
      }
      if (
        filterType === 'qaIssues' &&
        q.qaStatus !== 'FAILED' &&
        q.qaStatus !== 'NEEDS_REVIEW'
      ) {
        return false;
      }
      if (
        filterType === 'aiVerified' &&
        q.answerSource !== 'AI_SOLVED' &&
        (q.aiSuggestedOptionIndex === null ||
          q.aiSuggestedOptionIndex === undefined ||
          q.aiSuggestedOptionIndex < 0)
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesText = q.questionText.toLowerCase().includes(query);
        const matchesOptions = q.options.some((opt) => opt.toLowerCase().includes(query));
        const matchesChapter = q.chapter.toLowerCase().includes(query);
        const matchesNumber = `q${q.questionNumber}`.includes(query);
        if (!matchesText && !matchesOptions && !matchesChapter && !matchesNumber) return false;
      }
      return true;
    });
  }, [questions, selectedChapter, filterType, searchQuery]);

  const displayedQuestions = useMemo(
    () => filteredQuestions.slice(0, visibleLimit),
    [filteredQuestions, visibleLimit]
  );

  const handleQuestionSaved = (updated: BankQuestionData) => {
    setQuestions((prev) => prev.map((q) => (q._id === updated._id ? updated : q)));
  };

  const missingAnswersCount = useMemo(
    () => questions.filter((q) => q.correctOptionIndex < 0).length,
    [questions]
  );
  const totalDiagramsCount = useMemo(
    () => questions.filter((q) => q.hasDiagram).length,
    [questions]
  );
  const qaIssuesCount = useMemo(
    () => questions.filter((q) => q.qaStatus === 'FAILED' || q.qaStatus === 'NEEDS_REVIEW').length,
    [questions]
  );
  const aiFlaggedCount = useMemo(
    () =>
      questions.filter(
        (q) =>
          q.answerSource === 'AI_SOLVED' ||
          (q.aiSuggestedOptionIndex !== null &&
            q.aiSuggestedOptionIndex !== undefined &&
            q.aiSuggestedOptionIndex >= 0)
      ).length,
    [questions]
  );
  const qaPassedCount = useMemo(
    () => questions.filter((q) => q.qaStatus === 'PASSED').length,
    [questions]
  );
  const attachedDiagramsCount = useMemo(
    () => questions.filter((q) => q.hasDiagram && Boolean(q.diagramUrl)).length,
    [questions]
  );
  const missingDiagramsCount = useMemo(
    () => questions.filter((q) => q.hasDiagram && !q.diagramUrl).length,
    [questions]
  );
  const duplicateIssuesCount = useMemo(
    () =>
      questions.filter((q) =>
        q.qaIssues?.some(
          (i) => i.code === 'DUPLICATE_QUESTION_TEXT' || i.code === 'DUPLICATE_ANSWER_CONFLICT'
        )
      ).length,
    [questions]
  );

  return (
    <DashboardLayout>
      <div className="space-y-5 animate-fade-in">
        {/* ── Breadcrumb + Top Back Bar ─────────────────────────────── */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/directory')}
            aria-label="Back to Directory"
            className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant hover:bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
              <button
                type="button"
                onClick={() => navigate('/directory')}
                className="hover:text-on-surface hover:underline cursor-pointer font-medium"
              >
                Directory
              </button>
              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              <span className="truncate">Question Bank</span>
            </div>
            <h1 className="text-[20px] sm:text-[24px] font-bold tracking-tight text-on-surface leading-tight mt-0.5">
              Chapter-Wise Question Bank
            </h1>
          </div>
        </div>

        {/* ── Status Notices (Failed / Cancelled / Processing) ──────── */}
        {directory && directory.status === 'failed' && (
          <div className="rounded-2xl bg-error-container/50 border border-error/30 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-error shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-on-surface">Extraction Error</p>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  {directory.errorMessage ||
                    'AI extraction failed during processing. Click retry to resume extraction.'}
                </p>
              </div>
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={handleRetry}
              isLoading={retrying}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Retry Extraction
            </Button>
          </div>
        )}

        {directory && directory.status === 'cancelled' && (
          <div className="card p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Ban className="w-5 h-5 text-on-surface-variant shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-on-surface">Extraction Cancelled</p>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  {directory.errorMessage ||
                    'AI extraction was cancelled by user. Click retry to restart extraction.'}
                </p>
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={handleRetry}
              isLoading={retrying}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Retry Extraction
            </Button>
          </div>
        )}

        {directory && directory.status === 'processing' && (
          <div className="rounded-2xl bg-warning-container/45 border border-amber-500/30 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Loader2 className="w-5 h-5 text-warning animate-spin shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-on-surface">
                  {directory.progress || 'AI is Extracting Questions…'}
                </p>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  PDF pages are being chunked and structured. You can cancel anytime or wait for completion.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="danger"
                size="sm"
                onClick={handleCancel}
                isLoading={cancelling}
                leftIcon={<XCircle className="w-3.5 h-3.5" />}
              >
                Cancel
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRetry}
                isLoading={retrying}
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              >
                Restart
              </Button>
            </div>
          </div>
        )}

        {/* ── Bank Overview Card ────────────────────────────────────── */}
        {directory && (
          <section className="card p-5 sm:p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-3 flex-1 min-w-0">
                {isEditingName ? (
                  <div className="flex items-center gap-2 max-w-xl flex-wrap">
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="form-input !min-h-[40px] flex-1 min-w-[200px] font-bold"
                      autoFocus
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handleSaveRename}
                      isLoading={renaming}
                      leftIcon={<Check className="w-3.5 h-3.5" />}
                    >
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setIsEditingName(false);
                        setNewName(directory.name);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 group">
                    <h2 className="text-[20px] sm:text-[22px] font-bold text-on-surface tracking-tight truncate">
                      {directory.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsEditingName(true)}
                      className="p-1.5 rounded-full text-on-surface-variant opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-surface-container hover:text-on-surface transition-all cursor-pointer"
                      title="Rename Question Bank"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Metadata */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-surface-container text-on-surface text-[11.5px] font-semibold">
                    {directory.className}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant/70 text-on-surface-variant text-[11.5px] font-semibold">
                    {directory.subject}
                  </span>
                  {directory.subcategory && (
                    <span className="px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant/70 text-on-surface-variant text-[11.5px] font-semibold">
                      {directory.subcategory}
                    </span>
                  )}
                  {directory.clusters.map((cl) => (
                    <span
                      key={cl}
                      className="px-2.5 py-1 rounded-full bg-tertiary-container/60 text-on-tertiary-container text-[11px] font-bold"
                    >
                      {cl}
                    </span>
                  ))}
                </div>

                <p className="text-[12px] text-on-surface-variant flex items-center gap-1.5 truncate">
                  <FileText className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{directory.originalFileName}</span>
                </p>
              </div>

              {/* Clean Metric Strip */}
              <div className="grid grid-cols-3 lg:flex items-center gap-3 sm:gap-5 border-t lg:border-t-0 lg:border-l border-outline-variant/70 pt-4 lg:pt-0 lg:pl-6 shrink-0">
                <div className="lg:text-right">
                  <p className="text-[22px] sm:text-[26px] font-extrabold text-on-surface leading-none tabular-nums">
                    {directory.totalQuestions}
                  </p>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant mt-1.5">
                    Questions
                  </p>
                </div>
                <div className="lg:text-right">
                  <p className="text-[22px] sm:text-[26px] font-extrabold text-on-surface leading-none tabular-nums">
                    {chapters.length}
                  </p>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant mt-1.5">
                    Chapters
                  </p>
                </div>
                <div className="lg:text-right">
                  <p className="text-[22px] sm:text-[26px] font-extrabold text-emerald-600 dark:text-emerald-300 leading-none tabular-nums">
                    {questions.length > 0
                      ? `${Math.round((qaPassedCount / questions.length) * 100)}%`
                      : '—'}
                  </p>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant mt-1.5">
                    QA Passed
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── Agentic QA Verification Bar (High-Contrast Carbon M3) ─── */}
        {directory && directory.status === 'ready' && (
          <section className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface-container-lowest">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                {directory.qaStatus === 'AUDITING' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-[14.5px] font-bold text-on-surface">
                    MCQ Quality &amp; Answer Verification
                  </h3>
                  {directory.qaStatus === 'AUDITING' ? (
                    <Badge variant="amber" size="sm" dot>
                      Running QA Agent…
                    </Badge>
                  ) : directory.qaSummary && directory.qaSummary.totalAudited > 0 ? (
                    <Badge variant="green" size="sm" dot>
                      {directory.qaSummary.passedCount}/{directory.qaSummary.totalAudited} Passed
                    </Badge>
                  ) : (
                    <Badge variant="default" size="sm">
                      Not Audited Yet
                    </Badge>
                  )}
                </div>
                <p className="text-[12.5px] text-on-surface-variant mt-1 leading-relaxed">
                  {directory.qaStatus === 'AUDITING'
                    ? directory.qaProgress ||
                      'Checking LaTeX symbols, KaTeX rendering, options, and missing answers…'
                    : 'Audits KaTeX symbols, balanced delimiters, duplicate options, missing answer keys, and verifies answer correctness.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleRunQaAudit('issues_only')}
                disabled={startingQa || deduplicating || directory.qaStatus === 'AUDITING'}
                leftIcon={<Wand2 className="w-3.5 h-3.5" />}
              >
                Audit &amp; Auto-Fix Issues
              </Button>
              {duplicateIssuesCount > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDeduplicate}
                  isLoading={deduplicating}
                  disabled={startingQa || directory.qaStatus === 'AUDITING'}
                  leftIcon={<GitMerge className="w-3.5 h-3.5" />}
                  title="Safely merge exact duplicates with matching answers and refresh false-positive notes"
                >
                  Auto-Merge Duplicates ({duplicateIssuesCount})
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleRunQaAudit('verify_all')}
                disabled={startingQa || deduplicating || directory.qaStatus === 'AUDITING'}
                leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                title="Run AI verification across all marked answers as well"
              >
                Verify All Answers
              </Button>
            </div>
          </section>
        )}

        {/* ── Diagram Extraction & S3 Sync Bar ──────────────────────── */}
        {directory && directory.status === 'ready' && (
          <section className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-surface-container-lowest">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-surface-container border border-outline-variant text-on-surface flex items-center justify-center shrink-0">
                {directory.diagramSyncStatus === 'PROCESSING' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImageIcon className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-[14.5px] font-bold text-on-surface">
                    PDF Diagram Extraction &amp; S3 Sync
                  </h3>
                  {directory.diagramSyncStatus === 'PROCESSING' ? (
                    <Badge variant="amber" size="sm" dot>
                      Syncing…
                    </Badge>
                  ) : missingDiagramsCount > 0 ? (
                    <Badge variant="amber" size="sm" dot>
                      {missingDiagramsCount} Missing Diagrams
                    </Badge>
                  ) : totalDiagramsCount > 0 ? (
                    <Badge variant="green" size="sm" dot>
                      {attachedDiagramsCount}/{totalDiagramsCount} Attached
                    </Badge>
                  ) : (
                    <Badge variant="default" size="sm">
                      No Diagrams Flagged
                    </Badge>
                  )}
                </div>
                <p className="text-[12.5px] text-on-surface-variant mt-1 leading-relaxed">
                  {directory.diagramSyncStatus === 'PROCESSING'
                    ? directory.diagramSyncProgress ||
                      'Extracting embedded images and matching them to questions…'
                    : `Re-upload the PDF to extract embedded figures, match them to questions, and upload straight to S3 (${attachedDiagramsCount} of ${totalDiagramsCount} attached).`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowDiagramSyncModal(true)}
                leftIcon={<ImageIcon className="w-3.5 h-3.5" />}
              >
                {directory.diagramSyncStatus === 'PROCESSING'
                  ? 'View Live Progress'
                  : 'Sync Diagrams from PDF'}
              </Button>
            </div>
          </section>
        )}

        {/* ── Mobile Chapter Strip (Quick Navigation below lg) ──────── */}
        {chapters.length > 0 && (
          <div className="lg:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedChapter('ALL')}
              className={`px-3.5 py-2 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all border cursor-pointer shrink-0 ${
                selectedChapter === 'ALL'
                  ? 'bg-primary text-on-primary border-primary'
                  : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant'
              }`}
            >
              All Chapters ({questions.length})
            </button>
            {chapters.map((ch) => {
              const active = selectedChapter === ch.name;
              return (
                <button
                  key={ch.name}
                  type="button"
                  onClick={() => setSelectedChapter(ch.name)}
                  className={`px-3.5 py-2 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all border cursor-pointer shrink-0 flex items-center gap-1.5 ${
                    active
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant'
                  }`}
                >
                  <span className="max-w-[180px] truncate">{ch.name}</span>
                  <span className="opacity-75 tabular-nums">({ch.count})</span>
                </button>
              );
            })}
          </div>
        )}

        {/* ── Main Content Split: Desktop Chapters Rail + Questions ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 space-y-4 sticky top-6">
            {/* Chapters Card */}
            <div className="card p-4">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant/65">
                <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-on-surface" />
                  Chapters ({chapters.length})
                </span>
                <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                  {questions.length} MCQs
                </span>
              </div>

              <div className="space-y-1 max-h-[420px] overflow-y-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedChapter('ALL')}
                  className={`w-full text-left px-3 py-2.5 rounded-2xl text-[12.5px] font-semibold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    selectedChapter === 'ALL'
                      ? 'bg-primary text-on-primary shadow-xs'
                      : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                  }`}
                >
                  <span>All Chapters</span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                      selectedChapter === 'ALL'
                        ? 'bg-on-primary/15 text-on-primary'
                        : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {questions.length}
                  </span>
                </button>

                {chapters.map((ch) => {
                  const isSelected = selectedChapter === ch.name;
                  return (
                    <button
                      key={ch.name}
                      type="button"
                      onClick={() => setSelectedChapter(ch.name)}
                      title={ch.name}
                      className={`w-full text-left px-3 py-2.5 rounded-2xl text-[12.5px] font-semibold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-primary text-on-primary shadow-xs'
                          : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                      }`}
                    >
                      <span className="line-clamp-2 leading-snug">{ch.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ch.hasDiagramsCount > 0 && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected ? 'bg-amber-300' : 'bg-amber-500'
                            }`}
                            title={`${ch.hasDiagramsCount} questions with diagrams`}
                          />
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                            isSelected
                              ? 'bg-on-primary/15 text-on-primary'
                              : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          {ch.count}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bank Insights Card */}
            <div className="card p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant block pb-2 mb-1 border-b border-outline-variant/65">
                Bank Insights
              </span>

              <div className="flex items-center justify-between text-[12.5px] py-2 border-b border-outline-variant/45">
                <span className="text-on-surface-variant flex items-center gap-2">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-500" /> Has Diagrams
                </span>
                <span className="font-bold text-on-surface tabular-nums">
                  {totalDiagramsCount}
                </span>
              </div>

              <div className="flex items-center justify-between text-[12.5px] py-2 border-b border-outline-variant/45">
                <span className="text-on-surface-variant flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-error" /> Missing Answer Key
                </span>
                <span
                  className={`font-bold tabular-nums ${
                    missingAnswersCount > 0
                      ? 'text-error'
                      : 'text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  {missingAnswersCount}
                </span>
              </div>

              <div className="flex items-center justify-between text-[12.5px] py-2 border-b border-outline-variant/45">
                <span className="text-on-surface-variant flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> QA Passed
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
                  {qaPassedCount}
                </span>
              </div>

              <div className="flex items-center justify-between text-[12.5px] py-2 border-b border-outline-variant/45">
                <span className="text-on-surface-variant flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Symbol / QA Issues
                </span>
                <span
                  className={`font-bold tabular-nums ${
                    qaIssuesCount > 0
                      ? 'text-warning'
                      : 'text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  {qaIssuesCount}
                </span>
              </div>

              {directory?.qaSummary && (
                <div className="flex items-center justify-between text-[12.5px] pt-2">
                  <span className="text-on-surface-variant flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-on-surface" /> Auto-Fixed / AI Solved
                  </span>
                  <span className="font-bold text-on-surface tabular-nums">
                    {directory.qaSummary.autoFixedCount} / {directory.qaSummary.aiSolvedCount}
                  </span>
                </div>
              )}
            </div>
          </aside>

          {/* Questions Stream */}
          <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-4">
            {/* Search & Wrapping Filter Toolbar (Zero horizontal clipping!) */}
            <div className="card p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search in questions, options, chapters, or Q#…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-10 pl-10 pr-9 rounded-full bg-surface-container-low border border-outline-variant text-[13px] font-medium text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <span className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant tabular-nums shrink-0">
                  Showing {displayedQuestions.length} of {filteredQuestions.length}
                  {filteredQuestions.length !== questions.length && ` (${questions.length} total)`}
                </span>
              </div>

              {/* Clean Multi-line Wrapping Filter Chips */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {[
                  { id: 'all' as const, label: 'All', count: questions.length, icon: null },
                  {
                    id: 'diagrams' as const,
                    label: 'Diagrams',
                    count: totalDiagramsCount,
                    icon: <ImageIcon className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'missingAnswers' as const,
                    label: 'Needs Answer',
                    count: missingAnswersCount,
                    icon: <AlertTriangle className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'qaIssues' as const,
                    label: 'QA Issues',
                    count: qaIssuesCount,
                    icon: <ShieldCheck className="w-3.5 h-3.5" />,
                  },
                  {
                    id: 'aiVerified' as const,
                    label: 'AI Solved',
                    count: aiFlaggedCount,
                    icon: <Sparkles className="w-3.5 h-3.5" />,
                  },
                ].map((tab) => {
                  const active = filterType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterType(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer border ${
                        active
                          ? 'bg-primary text-on-primary border-primary shadow-2xs'
                          : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'opacity-80' : 'text-on-surface-variant/80'
                        }`}
                      >
                        ({tab.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Questions List */}
            {loading ? (
              <div className="card p-16 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-on-surface-variant mx-auto mb-3" />
                <p className="text-sm font-semibold text-on-surface">
                  Loading questions from Question Bank…
                </p>
              </div>
            ) : filteredQuestions.length === 0 ? (
              <div className="card p-14 text-center">
                <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center mx-auto mb-3 text-on-surface-variant">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <h3 className="text-[15px] font-bold text-on-surface">No questions match filters</h3>
                <p className="text-[13px] text-on-surface-variant mt-1 max-w-sm mx-auto">
                  Try clearing your search query or switching back to All Questions.
                </p>
                {(searchQuery || filterType !== 'all' || selectedChapter !== 'ALL') && (
                  <div className="mt-4">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearchQuery('');
                        setFilterType('all');
                        setSelectedChapter('ALL');
                      }}
                    >
                      Reset Filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3.5">
                {displayedQuestions.map((q) => (
                  <article
                    key={q._id}
                    className="card p-5 sm:p-6 space-y-4 hover:border-outline/70 transition-colors"
                  >
                    {/* Top Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[12px] font-extrabold font-mono text-on-primary bg-primary px-2.5 py-1 rounded-full tabular-nums">
                          Q{q.questionNumber}
                        </span>
                        <span className="text-[12px] font-semibold text-on-surface-variant bg-surface-container px-2.5 py-1 rounded-full">
                          {q.chapter}
                        </span>

                        {q.hasDiagram && (
                          <Badge variant={q.diagramUrl ? 'blue' : 'amber'} size="sm">
                            <ImageIcon className="w-3 h-3" />
                            {q.diagramUrl ? 'Diagram' : 'Diagram Needed'}
                          </Badge>
                        )}

                        {q.correctOptionIndex === -1 ? (
                          <Badge variant="red" size="sm">
                            <AlertTriangle className="w-3 h-3" />
                            Answer Not Set
                          </Badge>
                        ) : (
                          <Badge variant="green" size="sm">
                            <CheckCircle2 className="w-3 h-3" />
                            Option {OPTION_LABELS[q.correctOptionIndex]}
                          </Badge>
                        )}

                        {q.qaStatus === 'PASSED' && (
                          <Badge variant="green" size="sm">
                            <ShieldCheck className="w-3 h-3" />
                            QA Passed
                          </Badge>
                        )}
                        {(q.qaStatus === 'NEEDS_REVIEW' || q.qaStatus === 'FAILED') && (
                          <Badge variant={q.qaStatus === 'FAILED' ? 'red' : 'amber'} size="sm">
                            <AlertTriangle className="w-3 h-3" />
                            {q.qaStatus === 'FAILED' ? 'QA Failed' : 'Needs Review'} (
                            {q.qaScore ?? 0}%)
                          </Badge>
                        )}
                        {q.answerSource === 'AI_SOLVED' && (
                          <Badge variant="default" size="sm">
                            <Sparkles className="w-3 h-3" />
                            AI Solved
                          </Badge>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingQuestion(q)}
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                        className="!min-h-[34px] !px-3.5 shrink-0"
                      >
                        Edit
                      </Button>
                    </div>

                    {/* Inline QA Issues & AI Fix Suggestion */}
                    {q.qaIssues && q.qaIssues.length > 0 && (() => {
                      const hasDupText = q.qaIssues.some(
                        (iss) => iss.code === 'DUPLICATE_QUESTION_TEXT'
                      );
                      const hasDupConflict = q.qaIssues.some(
                        (iss) => iss.code === 'DUPLICATE_ANSWER_CONFLICT'
                      );
                      return (
                        <div
                          className={`rounded-2xl p-3.5 space-y-2 border ${
                            hasDupConflict
                              ? 'bg-error-container/40 border-error/30'
                              : 'bg-warning-container/40 border-amber-500/30'
                          }`}
                        >
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <span
                              className={`text-[11px] font-bold uppercase tracking-wider ${
                                hasDupConflict ? 'text-error' : 'text-on-warning-container'
                              }`}
                            >
                              QA Audit Notes ({q.qaIssues.length})
                            </span>
                            <div className="flex items-center gap-2 flex-wrap">
                              {hasDupText && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={handleDeduplicate}
                                  isLoading={deduplicating}
                                  disabled={directory?.qaStatus === 'AUDITING'}
                                  leftIcon={<GitMerge className="w-3 h-3" />}
                                  className="!min-h-[30px] !px-3 !text-[11px]"
                                >
                                  Merge Safe Duplicates
                                </Button>
                              )}
                              {q.aiSuggestedOptionIndex !== undefined &&
                                q.aiSuggestedOptionIndex !== null &&
                                q.aiSuggestedOptionIndex >= 0 &&
                                q.aiSuggestedOptionIndex !== q.correctOptionIndex && (
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    onClick={() => handleApplyAiFix(q._id)}
                                    isLoading={applyingFixId === q._id}
                                    leftIcon={<Check className="w-3 h-3" />}
                                    className="!min-h-[30px] !px-3 !text-[11px]"
                                  >
                                    Accept AI Option {OPTION_LABELS[q.aiSuggestedOptionIndex]}
                                  </Button>
                                )}
                            </div>
                          </div>
                          <ul className="list-disc list-inside text-[12px] text-on-surface-variant space-y-0.5">
                            {q.qaIssues.map((iss, idx) => (
                              <li key={idx}>
                                <span className="font-semibold text-on-surface">
                                  [{iss.severity}]
                                </span>{' '}
                                {iss.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })()}

                    {/* Question Text with KaTeX */}
                    <div className="text-[14.5px] sm:text-[15px] font-medium text-on-surface leading-relaxed">
                      <KaTeXRenderer content={q.questionText} />
                    </div>

                    {/* Diagram Image (white matte so scanned black-ink physics diagrams stay crisp in dark mode) */}
                    {q.hasDiagram && q.diagramUrl && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedImage(q.diagramUrl!)}
                          className="group relative inline-block rounded-2xl bg-white p-2.5 border border-outline-variant hover:border-outline transition-all cursor-pointer shadow-xs"
                        >
                          <img
                            src={q.diagramUrl}
                            alt="Question Diagram"
                            className="max-h-52 object-contain rounded-lg group-hover:opacity-90 transition-opacity"
                          />
                        </button>
                        <p className="text-[11px] text-on-surface-variant font-medium mt-1.5">
                          Click diagram to enlarge
                        </p>
                      </div>
                    )}

                    {/* Options Grid (High Contrast in Light & Carbon Black Dark Mode) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, optIdx) => {
                        const isCorrect = q.correctOptionIndex === optIdx;
                        return (
                          <div
                            key={optIdx}
                            className={`flex items-start gap-3 p-3.5 rounded-2xl border text-[13.5px] transition-all ${
                              isCorrect
                                ? 'bg-tertiary-container/45 border-emerald-500/45 text-on-surface font-semibold'
                                : 'bg-surface-container-low/65 border-outline-variant/65 text-on-surface-variant'
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11.5px] font-bold shrink-0 mt-0.5 ${
                                isCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
                              }`}
                            >
                              {OPTION_LABELS[optIdx]}
                            </span>
                            <div className="flex-1 min-w-0">
                              <KaTeXRenderer
                                content={opt || '—'}
                                inline={!(opt || '').includes('merit-table-wrap')}
                              />
                            </div>
                            {isCorrect && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Explanation if present */}
                    {q.explanation && (
                      <div className="rounded-2xl bg-surface-container-low border border-outline-variant/60 p-4 text-[12.5px] text-on-surface-variant leading-relaxed">
                        <span className="font-bold text-on-surface block mb-1">
                          Explanation / Hint
                        </span>
                        <KaTeXRenderer content={q.explanation} />
                      </div>
                    )}
                  </article>
                ))}

                {/* Pagination Bar */}
                {filteredQuestions.length > displayedQuestions.length && (
                  <div className="card p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <p className="text-[12.5px] text-on-surface-variant tabular-nums">
                      Showing {displayedQuestions.length} of {filteredQuestions.length} questions
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setVisibleLimit((v) => v + PAGE_CHUNK)}
                      >
                        Load {Math.min(PAGE_CHUNK, filteredQuestions.length - displayedQuestions.length)} More
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setVisibleLimit(filteredQuestions.length)}
                      >
                        Show All ({filteredQuestions.length})
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Modal for Diagram View */}
      {expandedImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
            onClick={() => setExpandedImage(null)}
          >
            <div className="relative max-w-4xl max-h-[90vh]">
              <button
                type="button"
                onClick={() => setExpandedImage(null)}
                aria-label="Close diagram preview"
                className="absolute -top-11 right-0 text-white hover:text-zinc-300 p-2 bg-white/15 rounded-full cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={expandedImage}
                alt="Expanded Diagram"
                className="max-w-full max-h-[85vh] object-contain rounded-2xl bg-white shadow-2xl p-3"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          </div>,
          document.body
        )}

      {/* Edit Question Modal */}
      <EditQuestionModal
        isOpen={Boolean(editingQuestion)}
        question={editingQuestion}
        onClose={() => setEditingQuestion(null)}
        onSave={handleQuestionSaved}
      />

      {/* Diagram Sync Studio Modal */}
      {directory && (
        <DiagramSyncModal
          isOpen={showDiagramSyncModal}
          onClose={() => setShowDiagramSyncModal(false)}
          directoryId={directory._id}
          directoryName={directory.name}
          originalFileName={directory.originalFileName}
          totalFlagged={totalDiagramsCount}
          attachedCount={attachedDiagramsCount}
          missingCount={missingDiagramsCount}
          initialStatus={directory.diagramSyncStatus}
          initialProgress={directory.diagramSyncProgress}
          initialSummary={directory.diagramSyncSummary}
          onSynced={() => fetchDirectoryDetails(true)}
          onEditQuestion={(qId) => {
            const found = questions.find((item) => item._id === qId);
            if (found) {
              setShowDiagramSyncModal(false);
              setEditingQuestion(found);
            }
          }}
          onViewMissing={() => {
            setFilterType('diagrams');
            setSelectedChapter('ALL');
          }}
        />
      )}
    </DashboardLayout>
  );
};
