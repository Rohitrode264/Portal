import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { KaTeXRenderer } from '../KaTeXRenderer';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import {
  UploadCloud,
  FileText,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Image as ImageIcon,
  ArrowRight,
  RefreshCw,
  Ban,
  Unlink,
  Info,
  Sparkles,
  Table2,
} from 'lucide-react';

export interface DiagramSyncMatchedItem {
  questionId: string;
  questionNumber: number;
  pageNumber: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  diagramUrl: string;
  kind?: 'IMAGE' | 'TABLE';
  tableHtml?: string;
  tableHeaders?: string[];
  tableRows?: string[][];
  reason?: string;
}

export interface DiagramSyncSummary {
  totalImagesFound: number;
  filteredOutCount: number;
  matchedCount: number;
  uploadedCount: number;
  tablesExtractedCount?: number;
  skippedExistingCount: number;
  unmatchedCount: number;
  missingAfterCount: number;
  targetQuestionNumbers?: number[];
  errorMessage?: string;
  lastSyncedAt?: string;
  matchedItems?: DiagramSyncMatchedItem[];
}

function previewParsedQuestionNumbers(raw: string): number[] {
  if (!raw.trim()) return [];
  const out = new Set<number>();
  for (const token of raw.split(/[,\s;]+/).map((t) => t.trim().replace(/^q/i, '')).filter(Boolean)) {
    const m = token.match(/^(\d+)\s*[-–:]\s*(\d+)$/);
    if (m) {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      if (a > 0 && b >= a && b - a <= 250) {
        for (let n = a; n <= b; n++) out.add(n);
      }
    } else if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      if (n > 0) out.add(n);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export type DiagramSyncStatus = 'IDLE' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

interface DiagramSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  directoryId: string;
  directoryName: string;
  originalFileName?: string;
  totalFlagged: number;
  attachedCount: number;
  missingCount: number;
  initialStatus?: DiagramSyncStatus;
  initialProgress?: string;
  initialSummary?: DiagramSyncSummary;
  onSynced: () => void;
  onEditQuestion?: (questionId: string) => void;
  onViewMissing?: () => void;
}

export const DiagramSyncModal: React.FC<DiagramSyncModalProps> = ({
  isOpen,
  onClose,
  directoryId,
  directoryName,
  originalFileName,
  totalFlagged,
  attachedCount,
  missingCount,
  initialStatus = 'IDLE',
  initialProgress,
  initialSummary,
  onSynced,
  onEditQuestion,
  onViewMissing,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [mode, setMode] = useState<'missing_only' | 'overwrite'>('missing_only');
  const [minConfidence, setMinConfidence] = useState<'MEDIUM' | 'HIGH'>('MEDIUM');
  const [allowUnflagged, setAllowUnflagged] = useState(true);
  const [includeTables, setIncludeTables] = useState(true);
  const [questionNumbersInput, setQuestionNumbersInput] = useState('');

  const [status, setStatus] = useState<DiagramSyncStatus>(initialStatus);
  const [progress, setProgress] = useState<string>(initialProgress || '');
  const [summary, setSummary] = useState<DiagramSyncSummary | undefined>(initialSummary);
  const [coverage, setCoverage] = useState({ totalFlagged, attachedCount, missingCount });
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [showUploadForm, setShowUploadForm] = useState(initialStatus !== 'COMPLETED');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await api.get(`/directory/${directoryId}/diagram-sync`);
      const nextStatus: DiagramSyncStatus = res.data.diagramSyncStatus || 'IDLE';
      setStatus(nextStatus);
      setProgress(res.data.diagramSyncProgress || '');
      if (res.data.diagramSyncSummary) setSummary(res.data.diagramSyncSummary);
      if (res.data.coverage) setCoverage(res.data.coverage);
      return nextStatus;
    } catch {
      return status;
    }
  }, [directoryId, status]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedFile(null);
    setCoverage({ totalFlagged, attachedCount, missingCount });
    setStatus(initialStatus);
    setProgress(initialProgress || '');
    setSummary(initialSummary);
    setShowUploadForm(initialStatus !== 'COMPLETED' || !initialSummary?.uploadedCount);
    fetchStatus();
  }, [isOpen, directoryId]);

  useEffect(() => {
    if (!isOpen || status !== 'PROCESSING') return;
    const interval = setInterval(async () => {
      const next = await fetchStatus();
      if (next !== 'PROCESSING') {
        onSynced();
        if (next === 'COMPLETED') {
          setShowUploadForm(false);
          toast.success('Diagram sync completed!');
        }
      }
    }, 2500);
    return () => clearInterval(interval);
  }, [isOpen, status, fetchStatus, onSynced]);

  const handleFilePick = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      toast.error('Please select a PDF file');
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    handleFilePick(e.dataTransfer.files?.[0]);
  };

  const handleStartSync = async () => {
    if (!selectedFile) {
      toast.error('Please select the PDF file first');
      return;
    }
    const parsedTargetNums = previewParsedQuestionNumbers(questionNumbersInput);
    if (questionNumbersInput.trim() && parsedTargetNums.length === 0) {
      toast.error('Invalid question numbers. Try e.g. 166 or 12, 18, 25-30');
      return;
    }
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('pdfFile', selectedFile);
      formData.append('mode', mode);
      formData.append('minConfidence', minConfidence);
      formData.append('allowUnflagged', String(allowUnflagged));
      formData.append('includeTables', String(includeTables));
      if (questionNumbersInput.trim()) {
        formData.append('questionNumbers', questionNumbersInput.trim());
      }

      const res = await api.post(`/directory/${directoryId}/sync-diagrams`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setStatus('PROCESSING');
      setProgress(
        res.data.directory?.diagramSyncProgress ||
          'Scanning uploaded PDF for embedded diagrams & tables…'
      );
      setShowUploadForm(false);
      toast.success('Diagram & table extraction started!');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to start diagram sync');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await api.post(`/directory/${directoryId}/sync-diagrams/cancel`);
      setStatus('CANCELLED');
      setProgress('Diagram sync cancelled.');
      setShowUploadForm(true);
      toast.success('Diagram sync cancelled');
    } catch {
      toast.error('Failed to cancel sync');
    } finally {
      setCancelling(false);
    }
  };

  const handleUnlink = async (item: DiagramSyncMatchedItem) => {
    setUnlinkingId(item.questionId);
    try {
      if (item.kind === 'TABLE') {
        await api.patch(`/directory/questions/${item.questionId}`, {
          removeExtractedTable: true,
        });
      } else {
        await api.patch(`/directory/questions/${item.questionId}`, {
          diagramUrl: '',
          hasDiagram: true,
        });
      }
      setSummary((prev) =>
        prev
          ? {
              ...prev,
              matchedItems: (prev.matchedItems || []).filter(
                (x) => !(x.questionId === item.questionId && x.kind === item.kind)
              ),
              missingAfterCount:
                item.kind === 'TABLE'
                  ? prev.missingAfterCount || 0
                  : (prev.missingAfterCount || 0) + 1,
            }
          : prev
      );
      if (item.kind !== 'TABLE') {
        setCoverage((prev) => ({
          ...prev,
          attachedCount: Math.max(0, prev.attachedCount - 1),
          missingCount: prev.missingCount + 1,
        }));
      }
      onSynced();
      toast.success(
        item.kind === 'TABLE'
          ? `Removed extracted table from Q${item.questionNumber}`
          : `Unlinked diagram from Q${item.questionNumber}`
      );
    } catch {
      toast.error(item.kind === 'TABLE' ? 'Failed to remove table' : 'Failed to unlink diagram');
    } finally {
      setUnlinkingId(null);
    }
  };

  const coveragePct =
    coverage.totalFlagged > 0
      ? Math.min(
          100,
          Math.round(
            ((coverage.totalFlagged - coverage.missingCount) / coverage.totalFlagged) * 100
          )
        )
      : 100;

  const activeStep = status === 'PROCESSING' ? 2 : !showUploadForm && status === 'COMPLETED' ? 3 : 1;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Diagram Sync Studio"
      description={directoryName}
      size="lg"
    >
      <div className="space-y-5">
        {/* ── Coverage Meter + Step Pill Strip ───────────────────────── */}
        <div className="rounded-2xl bg-surface-container-low/75 border border-outline-variant/75 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Diagram Coverage
              </p>
              <p className="text-[15px] font-bold text-on-surface mt-0.5 tabular-nums">
                {Math.max(0, coverage.totalFlagged - coverage.missingCount)} of{' '}
                {coverage.totalFlagged} flagged attached
                {coverage.missingCount > 0 && (
                  <span className="ml-2 text-xs font-semibold text-warning">
                    ({coverage.missingCount} missing)
                  </span>
                )}
              </p>
            </div>
            <span className="text-lg font-extrabold font-mono text-on-surface tabular-nums">
              {coveragePct}%
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-surface-container overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500 ease-[cubic-bezier(0.2,0,0,1)]"
              style={{ width: `${coveragePct}%` }}
            />
          </div>

          {/* Minimal 3-step indicator */}
          <div className="flex items-center gap-2 pt-1 text-[11px] font-semibold overflow-x-auto no-scrollbar">
            {[
              { step: 1, label: 'Upload PDF' },
              { step: 2, label: 'Match & Upload S3' },
              { step: 3, label: 'Review Matches' },
            ].map((item, idx) => {
              const isCurrent = activeStep === item.step;
              const isDone = activeStep > item.step;
              return (
                <React.Fragment key={item.step}>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full whitespace-nowrap transition-colors ${
                      isCurrent
                        ? 'bg-primary text-on-primary'
                        : isDone
                        ? 'bg-tertiary-container text-on-tertiary-container'
                        : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    <span className="tabular-nums">{item.step}</span>
                    <span>{item.label}</span>
                  </span>
                  {idx < 2 && <ArrowRight className="w-3 h-3 text-on-surface-variant/50 shrink-0" />}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* ── STEP 2: Live Processing View ───────────────────────────── */}
        {status === 'PROCESSING' ? (
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-primary text-on-primary flex items-center justify-center mx-auto">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[16px] font-bold text-on-surface">
                Extracting &amp; Matching Diagrams
              </h3>
              <p className="text-[13px] text-on-surface-variant max-w-md mx-auto">
                {progress || 'Processing your uploaded PDF…'}
              </p>
            </div>
            <div className="max-w-sm mx-auto h-1.5 rounded-full bg-surface-container overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-primary animate-pulse" />
            </div>
            <p className="text-[11.5px] text-on-surface-variant">
              You can close this window — the sync continues safely in the background.
            </p>
            <div className="pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCancel}
                isLoading={cancelling}
                leftIcon={<Ban className="w-3.5 h-3.5" />}
              >
                Cancel Sync
              </Button>
            </div>
          </div>
        ) : showUploadForm ? (
          /* ── STEP 1: Re-upload PDF & Options ───────────────────────── */
          <div className="space-y-4">
            {status === 'FAILED' && summary?.errorMessage && (
              <div className="rounded-2xl bg-error-container/50 border border-error/30 p-3.5 flex items-start gap-2.5 text-xs text-on-surface">
                <AlertTriangle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Previous sync failed</p>
                  <p className="text-on-surface-variant mt-0.5">{summary.errorMessage}</p>
                </div>
              </div>
            )}

            {/* Drag-and-drop PDF dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer ${
                dragActive
                  ? 'border-primary bg-primary-container/25'
                  : selectedFile
                  ? 'border-emerald-500/50 bg-tertiary-container/20'
                  : 'border-outline-variant hover:border-outline bg-surface-container-low/50 hover:bg-surface-container-low'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  handleFilePick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              {selectedFile ? (
                <div className="flex items-center justify-between gap-3 text-left max-w-md mx-auto">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold text-on-surface truncate">
                        {selectedFile.name}
                      </p>
                      <p className="text-[11.5px] text-on-surface-variant tabular-nums">
                        {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to extract
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFile(null);
                    }}
                    className="w-8 h-8 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
                    title="Remove file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-surface-container text-on-surface flex items-center justify-center mx-auto">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <p className="text-[14.5px] font-bold text-on-surface">
                    Drop the chapter PDF here or click to browse
                  </p>
                  <p className="text-[12px] text-on-surface-variant max-w-sm mx-auto">
                    {originalFileName
                      ? `Re-upload "${originalFileName}" to extract embedded diagrams straight into S3.`
                      : 'We read directly from your uploaded PDF without using cached files.'}
                  </p>
                </div>
              )}
            </div>

            {/* Clean Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Scope */}
              <div className="rounded-2xl bg-surface-container-low/65 border border-outline-variant/65 p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Update Scope
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'missing_only', label: 'Missing Only' },
                      { id: 'overwrite', label: 'Replace All' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={`h-9 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                        mode === opt.id
                          ? 'bg-primary text-on-primary shadow-2xs'
                          : 'bg-surface-container-lowest border border-outline-variant/60 text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Confidence */}
              <div className="rounded-2xl bg-surface-container-low/65 border border-outline-variant/65 p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Match Sensitivity
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'MEDIUM', label: 'Balanced' },
                      { id: 'HIGH', label: 'Strict (High)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMinConfidence(opt.id)}
                      className={`h-9 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                        minConfidence === opt.id
                          ? 'bg-primary text-on-primary shadow-2xs'
                          : 'bg-surface-container-lowest border border-outline-variant/60 text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Target Question Index Filter */}
            <div className="rounded-2xl bg-surface-container-low/65 border border-outline-variant/65 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  htmlFor="target-question-index"
                  className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant"
                >
                  Target Question # (Optional)
                </label>
                {(() => {
                  const parsed = previewParsedQuestionNumbers(questionNumbersInput);
                  if (!questionNumbersInput.trim()) {
                    return (
                      <span className="text-[11px] text-on-surface-variant">
                        Blank = scan entire PDF
                      </span>
                    );
                  }
                  if (parsed.length === 0) {
                    return (
                      <span className="text-[11px] font-semibold text-error">
                        Invalid format
                      </span>
                    );
                  }
                  return (
                    <span className="text-[11px] font-semibold text-on-surface tabular-nums">
                      Targeting {parsed.length}: {parsed.slice(0, 6).map((n) => `Q${n}`).join(', ')}
                      {parsed.length > 6 ? '…' : ''}
                    </span>
                  );
                })()}
              </div>
              <input
                id="target-question-index"
                type="text"
                value={questionNumbersInput}
                onChange={(e) => setQuestionNumbersInput(e.target.value)}
                placeholder="e.g. 166 or 12, 18, 25-30 (leave blank for all)"
                className="w-full h-10 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-[13px] font-medium text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary transition-all"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex items-start gap-2.5 rounded-2xl bg-surface-container-low/50 border border-outline-variant/60 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTables}
                  onChange={(e) => setIncludeTables(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[var(--md-sys-color-primary)]"
                />
                <span className="text-[12.5px] text-on-surface-variant leading-snug">
                  <strong className="text-on-surface font-semibold">
                    Extract tables too (Probability, Match-the-Column, A–D option tables)
                  </strong>{' '}
                  — embedded table images upload to S3; vector-drawn PDF tables (including option tables A–D) are extracted directly as clean KaTeX tables.
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-2xl bg-surface-container-low/50 border border-outline-variant/60 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowUnflagged}
                  onChange={(e) => setAllowUnflagged(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[var(--md-sys-color-primary)]"
                />
                <span className="text-[12.5px] text-on-surface-variant leading-snug">
                  <strong className="text-on-surface font-semibold">
                    Also match unflagged questions
                  </strong>{' '}
                  — if a PDF diagram matches a question whose text didn&apos;t trigger &ldquo;Has Diagram&rdquo; during initial upload, attach it anyway.
                </span>
              </label>
            </div>

            {/* Transparent disclosure */}
            <div className="rounded-2xl bg-surface-container-low border border-outline-variant/60 px-3.5 py-2.5 flex items-start gap-2 text-[11.5px] text-on-surface-variant">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-on-surface-variant" />
              <span>
                Embedded diagrams are extracted and uploaded to S3 unmodified (embedded source watermarks are not removed). You can manually replace any image via <kbd className="px-1 py-0.5 rounded bg-surface-container font-mono text-[10px]">Ctrl+V</kbd> in question edit.
              </span>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-outline-variant/65">
              <div>
                {summary && (summary.matchedItems?.length || 0) > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowUploadForm(false)}
                  >
                    Back to Last Report
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="md" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleStartSync}
                  disabled={!selectedFile || submitting}
                  isLoading={submitting}
                  leftIcon={<Sparkles className="w-4 h-4" />}
                >
                  Extract &amp; Sync to S3
                </Button>
              </div>
            </div>
          </div>
        ) : (
          /* ── STEP 3: Sync Summary & Visual Review Grid ─────────────── */
          <div className="space-y-4">
            {/* KPI Strip */}
            {summary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  { label: 'Images Found', value: summary.totalImagesFound - summary.filteredOutCount, cls: 'text-on-surface' },
                  { label: 'Uploaded to S3', value: summary.uploadedCount, cls: 'text-emerald-600 dark:text-emerald-300' },
                  { label: 'Tables Extracted', value: summary.tablesExtractedCount ?? 0, cls: 'text-on-surface' },
                  { label: 'Still Missing', value: coverage.missingCount, cls: coverage.missingCount > 0 ? 'text-warning' : 'text-emerald-600 dark:text-emerald-300' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl bg-surface-container-low/75 border border-outline-variant/70 p-3.5 text-center"
                  >
                    <p className={`text-2xl font-extrabold font-mono tabular-nums leading-none ${kpi.cls}`}>
                      {kpi.value}
                    </p>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant mt-1.5">
                      {kpi.label}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Matched Diagram Thumbnails */}
            {summary?.matchedItems && summary.matchedItems.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    Matched &amp; Attached ({summary.matchedItems.length})
                  </h3>
                  <span className="text-[11px] text-on-surface-variant">
                    Review thumbnails below
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
                  {summary.matchedItems.map((item, idx) => {
                    const isTable = item.kind === 'TABLE';
                    return (
                      <div
                        key={`${item.questionId}-${item.kind || 'IMAGE'}-${idx}`}
                        className="rounded-2xl border border-outline-variant/75 bg-surface-container-lowest p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-extrabold font-mono bg-primary text-on-primary px-2 py-0.5 rounded-full tabular-nums">
                              Q{item.questionNumber}
                            </span>
                            <span className="text-[11px] font-semibold text-on-surface-variant">
                              Page {item.pageNumber}
                            </span>
                            {isTable && (
                              <Badge variant="default" size="sm">
                                <Table2 className="w-3 h-3" />
                                Table
                              </Badge>
                            )}
                            <Badge
                              variant={item.confidence === 'HIGH' ? 'green' : 'amber'}
                              size="sm"
                            >
                              {item.confidence}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-1">
                            {onEditQuestion && (
                              <button
                                type="button"
                                onClick={() => onEditQuestion(item.questionId)}
                                className="px-2 py-1 rounded-full text-[11px] font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface cursor-pointer"
                              >
                                {isTable ? 'Edit' : 'Swap'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={unlinkingId === item.questionId}
                              onClick={() => handleUnlink(item)}
                              className="p-1.5 rounded-full text-on-surface-variant hover:text-error hover:bg-error-container/60 cursor-pointer disabled:opacity-40"
                              title={isTable ? 'Remove extracted table from this question' : 'Unlink diagram from this question'}
                            >
                              {unlinkingId === item.questionId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Unlink className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {isTable ? (
                          <div className="rounded-xl bg-surface-container-low/60 p-2 border border-outline-variant/60 max-h-36 overflow-auto text-[11.5px]">
                            <KaTeXRenderer content={item.tableHtml || ''} />
                          </div>
                        ) : (
                          <div className="rounded-xl bg-white p-2 border border-outline-variant/60 flex items-center justify-center h-28">
                            <img
                              src={item.diagramUrl}
                              alt={`Q${item.questionNumber} diagram`}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        )}

                        {item.reason && (
                          <p className="text-[11px] text-on-surface-variant line-clamp-2 leading-snug">
                            {item.reason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-surface-container-low border border-outline-variant/65 p-8 text-center">
                <ImageIcon className="w-7 h-7 text-on-surface-variant mx-auto mb-2 opacity-60" />
                <p className="text-sm font-semibold text-on-surface">
                  No new diagrams were uploaded in the last run.
                </p>
                <p className="text-xs text-on-surface-variant mt-1">
                  Try Balanced sensitivity or re-upload a PDF containing embedded diagram figures.
                </p>
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between gap-2.5 flex-wrap pt-2 border-t border-outline-variant/65">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowUploadForm(true)}
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Re-sync PDF
              </Button>
              <div className="flex items-center gap-2">
                {coverage.missingCount > 0 && onViewMissing && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onViewMissing();
                    }}
                  >
                    View Missing ({coverage.missingCount})
                  </Button>
                )}
                <Button variant="primary" size="sm" onClick={onClose}>
                  Done
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
