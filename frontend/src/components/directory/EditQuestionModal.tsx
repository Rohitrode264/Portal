import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from '../ui/Modal';
import { KaTeXRenderer } from '../KaTeXRenderer';
import { api } from '../../lib/api';
import { extractImageFromDataTransfer, uploadDiagramToS3 } from '../../lib/uploadDiagram';
import toast from 'react-hot-toast';
import {
  Upload,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Loader2,
  ClipboardPaste,
} from 'lucide-react';

export interface QaIssueItem {
  code: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  field: string;
  message: string;
  autoFixed?: boolean;
}

export interface BankQuestionData {
  _id: string;
  directoryId: string;
  questionNumber: number;
  className: string;
  clusters: string[];
  subject: string;
  chapter: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  hasDiagram: boolean;
  diagramUrl?: string;
  qaStatus?: 'UNCHECKED' | 'PASSED' | 'NEEDS_REVIEW' | 'FAILED';
  qaScore?: number;
  qaIssues?: QaIssueItem[];
  answerSource?: 'PDF_KEY' | 'AI_SOLVED' | 'TEACHER_EDITED' | 'UNSET';
  aiSuggestedOptionIndex?: number | null;
  aiVerificationNote?: string;
  qaCheckedAt?: string;
}

interface EditQuestionModalProps {
  isOpen: boolean;
  question: BankQuestionData | null;
  onClose: () => void;
  onSave: (updatedQuestion: BankQuestionData) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export const EditQuestionModal: React.FC<EditQuestionModalProps> = ({
  isOpen,
  question,
  onClose,
  onSave,
}) => {
  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(-1);
  const [explanation, setExplanation] = useState('');
  const [chapter, setChapter] = useState('');
  const [hasDiagram, setHasDiagram] = useState(false);
  const [diagramUrl, setDiagramUrl] = useState('');
  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  useEffect(() => {
    if (question) {
      setQuestionText(question.questionText || '');
      const opts = [...(question.options || [])];
      while (opts.length < 4) opts.push('');
      setOptions(opts.slice(0, 4));
      setCorrectOptionIndex(question.correctOptionIndex ?? -1);
      setExplanation(question.explanation || '');
      setChapter(question.chapter || '');
      setHasDiagram(Boolean(question.hasDiagram));
      setDiagramUrl(question.diagramUrl || '');
      setActiveTab('edit');
    }
  }, [question, isOpen]);

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => {
      const next = [...prev];
      next[idx] = val;
      return next;
    });
  };

  const handleImageUpload = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please select or paste an image (PNG, JPG, WebP)');
      return;
    }

    setUploadingImage(true);
    const toastId = toast.loading('Uploading diagram to S3…');
    try {
      const publicUrl = await uploadDiagramToS3(file);
      setDiagramUrl(publicUrl);
      setHasDiagram(true);
      toast.success('Diagram uploaded to S3!', { id: toastId });
    } catch (err: any) {
      console.error('Diagram upload failed:', err);
      toast.error(
        err.response?.data?.error ||
          err.message ||
          'Image upload failed. You can paste an image URL instead.',
        { id: toastId }
      );
    } finally {
      setUploadingImage(false);
    }
  }, []);

  // Allow Ctrl+V / Cmd+V anywhere inside the modal (when in Edit tab) to paste a screenshot directly to S3
  useEffect(() => {
    if (!isOpen || activeTab !== 'edit') return;

    const handleGlobalPaste = (e: ClipboardEvent) => {
      const imageFile = extractImageFromDataTransfer(e.clipboardData);
      if (!imageFile) return;

      e.preventDefault();
      e.stopPropagation();
      handleImageUpload(imageFile);
    };

    window.addEventListener('paste', handleGlobalPaste, true);
    return () => window.removeEventListener('paste', handleGlobalPaste, true);
  }, [isOpen, activeTab, handleImageUpload]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    const imageFile = extractImageFromDataTransfer(e.dataTransfer);
    if (imageFile) {
      handleImageUpload(imageFile);
    }
  };

  const handleSave = async () => {
    if (!question) return;

    if (!questionText.trim()) {
      toast.error('Question text cannot be empty');
      return;
    }

    if (options.some((opt) => !opt.trim())) {
      toast.error('All 4 options must be filled out');
      return;
    }

    setSaving(true);
    try {
      const res = await api.patch(`/directory/questions/${question._id}`, {
        questionText: questionText.trim(),
        options: options.map((o) => o.trim()),
        correctOptionIndex,
        explanation: explanation.trim(),
        chapter: chapter.trim() || 'General',
        hasDiagram,
        diagramUrl: diagramUrl.trim() || undefined,
      });

      toast.success('Question updated successfully');
      onSave(res.data.question);
      onClose();
    } catch (err: any) {
      console.error('Failed to update question:', err);
      toast.error(err.response?.data?.error || 'Failed to update question');
    } finally {
      setSaving(false);
    }
  };

  if (!question) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Edit Question #${question.questionNumber}`}
      description="Review MCQ text, LaTeX formulas, answer key, or paste/upload a diagram."
      size="lg"
    >
      <div className="space-y-5">
        {/* Tab switch: Edit vs Live Preview */}
        <div className="flex items-center justify-between border-b border-outline-variant/70 pb-3 gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-surface-container p-1 rounded-full">
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'edit'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'preview'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Live KaTeX Preview</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {question.qaStatus && question.qaStatus !== 'UNCHECKED' && (
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                  question.qaStatus === 'PASSED'
                    ? 'bg-tertiary-container text-on-tertiary-container'
                    : question.qaStatus === 'NEEDS_REVIEW'
                    ? 'bg-warning-container text-on-warning-container'
                    : 'bg-error-container text-on-error-container'
                }`}
              >
                QA: {question.qaStatus} ({question.qaScore ?? 100}%)
              </span>
            )}
            <span className="text-xs font-bold text-on-surface-variant bg-surface-container px-2.5 py-1 rounded-full">
              {question.subject}
            </span>
          </div>
        </div>

        {/* Pending QA Issues Banner inside Modal */}
        {question.qaIssues && question.qaIssues.length > 0 && (
          <div className="bg-warning-container/45 border border-amber-500/30 rounded-2xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-on-warning-container flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Agentic QA Findings ({question.qaIssues.length})
              </span>
              {question.aiSuggestedOptionIndex !== undefined &&
                question.aiSuggestedOptionIndex !== null &&
                question.aiSuggestedOptionIndex >= 0 && (
                  <button
                    type="button"
                    onClick={() => setCorrectOptionIndex(question.aiSuggestedOptionIndex!)}
                    className="text-[11px] font-bold px-3 py-1 rounded-full bg-primary text-on-primary hover:brightness-110 cursor-pointer"
                  >
                    Use AI Option {OPTION_LABELS[question.aiSuggestedOptionIndex]}
                  </button>
                )}
            </div>
            <ul className="list-disc list-inside text-[11.5px] text-on-surface-variant space-y-0.5">
              {question.qaIssues.map((iss, idx) => (
                <li key={idx}>
                  <span className="font-semibold text-on-surface">[{iss.severity}]</span>{' '}
                  {iss.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {activeTab === 'edit' ? (
          <>
            {/* Chapter field */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                Chapter
              </label>
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g. Rotational Dynamics"
                className="form-input"
              />
            </div>

            {/* Question Text */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                Question Text (LaTeX $...$ supported)
              </label>
              <textarea
                rows={3}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Enter question text. Wrap math in $...$ e.g. $F = ma$ or $6300 \ \text{\AA}$"
                className="w-full p-3.5 rounded-2xl border border-outline-variant bg-surface-container-low text-sm font-medium text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all resize-y"
              />
            </div>

            {/* Diagram Attachment section with Copy-Paste & Drag-Drop to S3 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border p-4 transition-all ${
                isDraggingOver
                  ? 'border-primary bg-primary-container/35'
                  : 'bg-surface-container-low/75 border-outline-variant/75'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasDiagram}
                    onChange={(e) => setHasDiagram(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--md-sys-color-primary)]"
                  />
                  <span>Has Diagram / Figure</span>
                </label>

                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant">
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Press Ctrl+V anywhere here to paste screenshot to S3</span>
                </span>
              </div>

              {hasDiagram && (
                <div className="space-y-3 pt-2">
                  {diagramUrl && (
                    <div className="flex items-center gap-4 bg-surface-container-lowest p-3 rounded-2xl border border-outline-variant">
                      <img
                        src={diagramUrl}
                        alt="Question Diagram"
                        className="w-20 h-20 object-contain rounded-xl border border-outline-variant/60 bg-white p-1 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-on-surface truncate">
                          {diagramUrl}
                        </p>
                        <p className="text-[11px] text-on-surface-variant mt-0.5">
                          Paste a new screenshot (Ctrl+V) or upload to replace
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDiagramUrl('')}
                        className="p-2 text-on-surface-variant hover:text-error hover:bg-error-container/60 rounded-full transition-colors cursor-pointer shrink-0"
                        title="Remove image"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <label className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border border-dashed border-outline-variant hover:border-primary bg-surface-container-lowest text-xs font-semibold text-on-surface cursor-pointer transition-colors">
                      {uploadingImage ? (
                        <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      ) : (
                        <Upload className="w-4 h-4 text-on-surface-variant" />
                      )}
                      <span>
                        {uploadingImage
                          ? 'Uploading to S3…'
                          : diagramUrl
                          ? 'Upload / Drop Replacement'
                          : 'Upload, Drop, or Ctrl+V Screenshot'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingImage}
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) {
                            handleImageUpload(e.target.files[0]);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                    <input
                      type="text"
                      placeholder="Or paste image URL"
                      value={diagramUrl}
                      onChange={(e) => setDiagramUrl(e.target.value)}
                      className="flex-1 h-10 px-3.5 rounded-2xl border border-outline-variant bg-surface-container-lowest text-xs font-medium text-on-surface placeholder:text-on-surface-variant/55 focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              )}

              {!hasDiagram && (
                <p className="text-[11.5px] text-on-surface-variant mt-1">
                  Check the box above—or paste an image directly with Ctrl+V—to attach a diagram to S3.
                </p>
              )}
            </div>

            {/* 4 Options Grid */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Options &amp; Correct Answer
                </label>
                <span className="text-[11px] text-on-surface-variant">
                  Select radio button for correct answer
                </span>
              </div>
              <div className="space-y-2">
                {options.map((opt, idx) => {
                  const isCorrect = correctOptionIndex === idx;
                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-2 p-2.5 rounded-2xl border transition-all ${
                        isCorrect
                          ? 'bg-tertiary-container/45 border-emerald-500/45'
                          : 'bg-surface-container-low/65 border-outline-variant/75 hover:border-outline'
                      }`}
                    >
                      <label className="flex items-center gap-2 cursor-pointer px-1.5 shrink-0">
                        <input
                          type="radio"
                          name="correctOption"
                          checked={isCorrect}
                          onChange={() => setCorrectOptionIndex(idx)}
                          className="w-4 h-4 accent-emerald-600"
                        />
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                            isCorrect
                              ? 'bg-emerald-600 text-white'
                              : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
                          }`}
                        >
                          {OPTION_LABELS[idx]}
                        </span>
                      </label>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => handleOptionChange(idx, e.target.value)}
                        placeholder={`Option ${OPTION_LABELS[idx]} (e.g. $4.5 \\times 10^5$)`}
                        className="flex-1 h-9 px-3 rounded-xl border-none bg-transparent text-sm font-medium text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
              {correctOptionIndex === -1 && (
                <p className="text-xs text-warning font-medium mt-1.5 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Answer is currently not set. Please select the correct option.
                </p>
              )}
            </div>

            {/* Explanation */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
                Explanation / Solution Hint (Optional)
              </label>
              <textarea
                rows={2}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="Step-by-step reasoning or formula used"
                className="w-full p-3.5 rounded-2xl border border-outline-variant bg-surface-container-low text-sm font-medium text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all resize-y"
              />
            </div>
          </>
        ) : (
          /* Live KaTeX Preview */
          <div className="bg-surface-container-low/75 border border-outline-variant rounded-2xl p-5 space-y-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface bg-surface-container px-2.5 py-1 rounded-full">
                {chapter || 'General'}
              </span>
              <div className="mt-3 text-sm font-medium text-on-surface leading-relaxed">
                <KaTeXRenderer content={questionText || '*(No question text)*'} />
              </div>
            </div>

            {hasDiagram && diagramUrl && (
              <div className="my-3 inline-block rounded-2xl bg-white p-2 border border-outline-variant">
                <img
                  src={diagramUrl}
                  alt="Question Diagram Preview"
                  className="max-h-60 object-contain rounded-lg"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              {options.map((opt, idx) => {
                const isCorrect = correctOptionIndex === idx;
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-2.5 p-3 rounded-2xl border text-sm font-medium transition-all ${
                      isCorrect
                        ? 'bg-tertiary-container/45 border-emerald-500/45 text-on-surface font-semibold'
                        : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                        isCorrect
                          ? 'bg-emerald-600 text-white'
                          : 'bg-surface-container border border-outline-variant text-on-surface-variant'
                      }`}
                    >
                      {OPTION_LABELS[idx]}
                    </span>
                    <div className="flex-1 min-w-0">
                      <KaTeXRenderer content={opt || '—'} inline />
                    </div>
                    {isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    )}
                  </div>
                );
              })}
            </div>

            {explanation && (
              <div className="mt-4 p-3.5 bg-surface-container-lowest border border-outline-variant rounded-2xl text-xs text-on-surface-variant leading-relaxed">
                <p className="font-bold text-on-surface uppercase tracking-wider mb-1">
                  Explanation
                </p>
                <KaTeXRenderer content={explanation} />
              </div>
            )}
          </div>
        )}

        {/* Modal Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-outline-variant/70">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 h-10 rounded-full border border-outline-variant text-sm font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || uploadingImage}
            className="px-5 h-10 rounded-full bg-primary hover:brightness-110 disabled:opacity-50 text-on-primary text-sm font-semibold flex items-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Changes…</span>
              </>
            ) : (
              <span>Save Question</span>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
};
