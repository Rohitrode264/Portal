import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { KaTeXRenderer } from '../KaTeXRenderer';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import { Upload, Trash2, CheckCircle2, AlertTriangle, Eye, Loader2 } from 'lucide-react';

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
    setOptions(prev => {
      const next = [...prev];
      next[idx] = val;
      return next;
    });
  };

  // Image file upload handler using /api/upload/presign
  const handleImageUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WebP)');
      return;
    }

    setUploadingImage(true);
    try {
      // 1. Get presigned URL
      const presignRes = await api.post('/upload/presign', {
        contentType: file.type,
        fileName: file.name,
      });

      const { presignedUrl, publicUrl } = presignRes.data;

      // 2. Upload directly to S3
      const uploadRes = await fetch(presignedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type,
        },
        body: file,
      });

      if (!uploadRes.ok) {
        throw new Error('Direct upload to storage failed');
      }

      setDiagramUrl(publicUrl);
      setHasDiagram(true);
      toast.success('Diagram image uploaded successfully!');
    } catch (err: any) {
      console.error('Diagram upload failed:', err);
      // Fallback: prompt for direct image URL
      toast.error(err.response?.data?.error || err.message || 'Image upload failed. You can paste an image URL instead.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async () => {
    if (!question) return;

    if (!questionText.trim()) {
      toast.error('Question text cannot be empty');
      return;
    }

    if (options.some(opt => !opt.trim())) {
      toast.error('All 4 options must be filled out');
      return;
    }

    setSaving(true);
    try {
      const res = await api.patch(`/directory/questions/${question._id}`, {
        questionText: questionText.trim(),
        options: options.map(o => o.trim()),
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
      onClose={() => { if (!saving) onClose(); }}
      title={`Edit Question #${question.questionNumber}`}
      description="Review and update MCQ text, KaTeX formulas, answer keys, or diagram attachments."
      size="lg"
    >
      <div className="space-y-5">
        {/* Tab switch: Edit vs Live Preview */}
        <div className="flex items-center justify-between border-b border-gray-100 pb-2">
          <div className="flex items-center gap-1 bg-gray-100/70 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'edit'
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                activeTab === 'preview'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Live KaTeX Preview</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-md">
              {question.subject}
            </span>
          </div>
        </div>

        {activeTab === 'edit' ? (
          <>
            {/* Chapter field */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                Chapter
              </label>
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g. Rotational Dynamics"
                className="w-full h-10 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
              />
            </div>

            {/* Question Text */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                  Question Text (LaTeX $...$ supported)
                </label>
              </div>
              <textarea
                rows={3}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Enter question text. Wrap math in $...$ e.g. $F = ma$ or $[M^1 L^2 T^{-2}]$"
                className="w-full p-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all resize-y"
              />
            </div>

            {/* Diagram Attachment section */}
            <div className="bg-gray-50/70 border border-gray-200/70 rounded-xl p-3.5">
              <div className="flex items-center justify-between mb-2">
                <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasDiagram}
                    onChange={(e) => setHasDiagram(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500"
                  />
                  <span>Has Diagram / Figure</span>
                </label>
                {hasDiagram && !diagramUrl && (
                  <span className="text-[11px] font-semibold text-amber-600 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Diagram flagged but no image attached
                  </span>
                )}
              </div>

              {hasDiagram && (
                <div className="space-y-3 pt-2">
                  {diagramUrl ? (
                    <div className="flex items-center gap-4 bg-white p-2.5 rounded-xl border border-gray-200">
                      <img
                        src={diagramUrl}
                        alt="Question Diagram"
                        className="w-20 h-20 object-contain rounded-lg border border-gray-100 bg-gray-50"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-gray-800 truncate">{diagramUrl}</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">Attached Diagram Image</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDiagramUrl('')}
                        className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                        title="Remove image"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <label className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-dashed border-gray-300 hover:border-indigo-400 bg-white text-xs font-semibold text-gray-700 cursor-pointer transition-colors">
                        {uploadingImage ? (
                          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                        ) : (
                          <Upload className="w-4 h-4 text-gray-400" />
                        )}
                        <span>{uploadingImage ? 'Uploading...' : 'Upload Cropped Diagram'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={uploadingImage}
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              handleImageUpload(e.target.files[0]);
                            }
                          }}
                        />
                      </label>
                      <input
                        type="text"
                        placeholder="Or paste image URL"
                        value={diagramUrl}
                        onChange={(e) => setDiagramUrl(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 4 Options Grid */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                  Options & Correct Answer
                </label>
                <span className="text-[11px] text-gray-400">
                  Click radio button to select correct option
                </span>
              </div>
              <div className="space-y-2">
                {options.map((opt, idx) => {
                  const isCorrect = correctOptionIndex === idx;
                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-2 p-2 rounded-xl border transition-all ${
                        isCorrect
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : 'bg-white border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <label className="flex items-center gap-1.5 cursor-pointer px-2 shrink-0">
                        <input
                          type="radio"
                          name="correctOption"
                          checked={isCorrect}
                          onChange={() => setCorrectOptionIndex(idx)}
                          className="w-4 h-4 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold ${
                            isCorrect
                              ? 'bg-emerald-600 text-white'
                              : 'bg-gray-100 text-gray-600'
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
                        className="flex-1 h-9 px-3 rounded-lg border-none bg-transparent text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  );
                })}
              </div>
              {correctOptionIndex === -1 && (
                <p className="text-xs text-amber-600 font-medium mt-1.5 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Answer is currently not set. Please select the correct option.
                </p>
              )}
            </div>

            {/* Explanation */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                Explanation / Solution Hint (Optional)
              </label>
              <textarea
                rows={2}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="Step-by-step reasoning or formula used"
                className="w-full p-3 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all resize-y"
              />
            </div>
          </>
        ) : (
          /* Live KaTeX Preview */
          <div className="bg-gray-50/70 border border-gray-200/80 rounded-2xl p-5 space-y-4">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                {chapter || 'General'}
              </span>
              <div className="mt-2 text-sm font-medium text-gray-900 leading-relaxed">
                <KaTeXRenderer content={questionText || '*(No question text)*'} />
              </div>
            </div>

            {hasDiagram && diagramUrl && (
              <div className="my-3">
                <img
                  src={diagramUrl}
                  alt="Question Diagram Preview"
                  className="max-h-60 rounded-xl border border-gray-200 bg-white object-contain p-1 shadow-sm"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              {options.map((opt, idx) => {
                const isCorrect = correctOptionIndex === idx;
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border text-sm font-medium transition-all ${
                      isCorrect
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                        : 'bg-white border-gray-200 text-gray-800'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                        isCorrect
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {OPTION_LABELS[idx]}
                    </span>
                    <div className="flex-1 min-w-0">
                      <KaTeXRenderer content={opt || '—'} inline />
                    </div>
                    {isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                  </div>
                );
              })}
            </div>

            {explanation && (
              <div className="mt-4 p-3.5 bg-blue-50/60 border border-blue-100 rounded-xl text-xs text-blue-900 leading-relaxed">
                <p className="font-bold text-blue-950 uppercase tracking-wider mb-1">Explanation</p>
                <KaTeXRenderer content={explanation} />
              </div>
            )}
          </div>
        )}

        {/* Modal Actions */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 h-10 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-sm transition-all"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Changes...</span>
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
