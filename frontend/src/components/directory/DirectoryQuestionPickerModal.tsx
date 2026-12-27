import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { KaTeXRenderer } from '../KaTeXRenderer';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import {
  X,
  Search,
  FolderOpen,
  Image as ImageIcon,
  Shuffle,
  Loader2,
  Download,
  BookOpen,
  Sparkles,
} from 'lucide-react';

interface DirectoryQuestionPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  examId: string;
  examClassName?: string;
  examGroup?: string; // 'PCM' | 'PCB'
  subject: string; // 'PHYSICS' | 'CHEMISTRY' | 'MATHS' | 'BIOLOGY'
  onImported: () => void;
}

interface BankOption {
  _id: string;
  name: string;
  className: string;
  clusters: string[];
  subject: string;
  totalQuestions: number;
}

interface ChapterOption {
  name: string;
  count: number;
}

interface BankQuestionItem {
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

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export const DirectoryQuestionPickerModal: React.FC<DirectoryQuestionPickerModalProps> = ({
  isOpen,
  onClose,
  examId,
  examClassName: _examClassName,
  examGroup: _examGroup,
  subject,
  onImported,
}) => {
  // Normalize subject from exam format ('PHYSICS', 'CHEMISTRY', 'MATHS', 'BIOLOGY')
  // to directory format ('Physics', 'Chemistry', 'Mathematics', 'Biology')
  const normalizedSubject = useMemo(() => {
    const s = (subject || '').toUpperCase();
    if (s === 'PHYSICS') return 'Physics';
    if (s === 'CHEMISTRY') return 'Chemistry';
    if (s === 'MATHS' || s === 'MATHEMATICS') return 'Mathematics';
    if (s === 'BIOLOGY') return 'Biology';
    return subject;
  }, [subject]);

  const isCommonCetSubject = normalizedSubject === 'Physics' || normalizedSubject === 'Chemistry';

  const [directories, setDirectories] = useState<BankOption[]>([]);
  const [selectedDirectoryId, setSelectedDirectoryId] = useState<string>('');
  const [loadingBanks, setLoadingBanks] = useState(false);

  // Filter controls inside picker
  const [pickerClassFilter, setPickerClassFilter] = useState<string>('ALL');
  const [pickerClusterFilter, setPickerClusterFilter] = useState<string>('ALL');

  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [questions, setQuestions] = useState<BankQuestionItem[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedQIds, setSelectedQIds] = useState<Set<string>>(new Set());

  // Random picker state
  const [randomCount, setRandomCount] = useState<number>(5);

  // Import submitting
  const [importing, setImporting] = useState<boolean>(false);

  // Fetch available Question Banks matching subject with flexible class and cluster filtering
  useEffect(() => {
    if (!isOpen) return;

    const fetchBanks = async () => {
      setLoadingBanks(true);
      try {
        const params: any = {
          subject: normalizedSubject,
        };
        if (pickerClassFilter !== 'ALL') {
          params.className = pickerClassFilter;
        }
        // In MHT-CET, Physics & Chemistry syllabus is identical for both PCM and PCB.
        // We only restrict cluster for Maths (PCM) or Bio (PCB), or if user specifically sets cluster filter for other subjects.
        if (pickerClusterFilter !== 'ALL' && !isCommonCetSubject) {
          params.cluster = pickerClusterFilter;
        }

        const res = await api.get('/directory', { params });
        const banks: BankOption[] = (res.data.directories || []).filter(
          (b: any) => b.status === 'ready'
        );

        setDirectories(banks);
        if (banks.length > 0) {
          setSelectedDirectoryId(prev => (banks.some(b => b._id === prev) ? prev : banks[0]._id));
        } else {
          setSelectedDirectoryId('');
        }
      } catch (err) {
        console.error('Failed to load banks for picker:', err);
        toast.error('Failed to load question banks');
      } finally {
        setLoadingBanks(false);
      }
    };

    fetchBanks();
  }, [isOpen, normalizedSubject, pickerClassFilter, pickerClusterFilter, isCommonCetSubject]);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedQIds(new Set());
      setSearchQuery('');
      setSelectedChapter('ALL');
    }
  }, [isOpen]);

  // Fetch questions and chapters when selected directory changes
  useEffect(() => {
    if (!selectedDirectoryId) {
      setChapters([]);
      setQuestions([]);
      return;
    }

    const fetchQuestions = async () => {
      setLoadingQuestions(true);
      try {
        const res = await api.get(`/directory/${selectedDirectoryId}/questions`);
        setChapters(res.data.chapters || []);
        setQuestions(res.data.questions || []);
        setSelectedChapter('ALL');
      } catch (err) {
        console.error('Failed to load directory questions:', err);
        toast.error('Failed to load questions from bank');
      } finally {
        setLoadingQuestions(false);
      }
    };

    fetchQuestions();
  }, [selectedDirectoryId]);

  // Filtered questions based on selected chapter and search query
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (selectedChapter !== 'ALL' && q.chapter !== selectedChapter) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesText = q.questionText.toLowerCase().includes(query);
        const matchesOptions = q.options.some(opt => opt.toLowerCase().includes(query));
        const matchesChapter = q.chapter.toLowerCase().includes(query);
        if (!matchesText && !matchesOptions && !matchesChapter) return false;
      }
      return true;
    });
  }, [questions, selectedChapter, searchQuery]);

  // Toggle single question selection
  const handleToggleQuestion = (id: string) => {
    setSelectedQIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Select all in current filtered view
  const handleSelectAllInChapter = () => {
    const allFilteredIds = filteredQuestions.map(q => q._id);
    const areAllSelected = allFilteredIds.every(id => selectedQIds.has(id));

    setSelectedQIds(prev => {
      const next = new Set(prev);
      if (areAllSelected) {
        allFilteredIds.forEach(id => next.delete(id));
      } else {
        allFilteredIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // Pick Random N questions from current filtered view
  const handlePickRandom = () => {
    if (filteredQuestions.length === 0) return;
    const n = Math.min(Math.max(1, randomCount), filteredQuestions.length);

    // Shuffle and pick
    const shuffled = [...filteredQuestions].sort(() => 0.5 - Math.random());
    const picked = shuffled.slice(0, n);

    setSelectedQIds(prev => {
      const next = new Set(prev);
      picked.forEach(q => next.add(q._id));
      return next;
    });

    toast.success(`Picked ${picked.length} random questions!`);
  };

  // Import selected questions into active exam section
  const handleImport = async () => {
    if (selectedQIds.size === 0) {
      toast.error('Please select at least one question to import');
      return;
    }

    setImporting(true);
    try {
      const res = await api.post('/directory/import-to-exam', {
        examId,
        subject,
        questionIds: Array.from(selectedQIds),
      });

      toast.success(
        res.data.message || `Successfully imported ${selectedQIds.size} questions!`,
        { duration: 4000 }
      );
      onImported();
      onClose();
    } catch (err: any) {
      console.error('Import from directory failed:', err);
      toast.error(err.response?.data?.error || 'Failed to import questions');
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen) return null;

  const allFilteredSelected =
    filteredQuestions.length > 0 &&
    filteredQuestions.every(q => selectedQIds.has(q._id));

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] overflow-hidden flex items-center justify-center p-3 sm:p-5">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => { if (!importing) onClose(); }}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 10 }}
          className="relative w-full max-w-5xl h-[92vh] bg-white rounded-3xl shadow-2xl border border-gray-100 flex flex-col overflow-hidden z-10"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                  <span>Add Questions from Directory</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-100">
                    {normalizedSubject}
                  </span>
                  {isCommonCetSubject ? (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      CET Syllabus: Same for PCM & PCB
                    </span>
                  ) : (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100">
                      {normalizedSubject === 'Mathematics' ? 'PCM Exam Group' : 'PCB Exam Group'}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Import MCQs from Class 11 & Class 12 question banks directly into this paper.
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={importing}
              className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Directory & Filters Selector Bar */}
          <div className="px-6 py-3 bg-gray-50/70 border-b border-gray-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shrink-0">
            {/* Bank Dropdown */}
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500 whitespace-nowrap">
                Bank:
              </span>
              {loadingBanks ? (
                <div className="flex items-center gap-2 text-xs text-gray-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading banks...
                </div>
              ) : directories.length === 0 ? (
                <span className="text-xs font-semibold text-amber-600 truncate">
                  No Question Banks found for {normalizedSubject} under current filter.
                </span>
              ) : (
                <select
                  value={selectedDirectoryId}
                  onChange={(e) => setSelectedDirectoryId(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 flex-1 truncate"
                >
                  {directories.map(b => (
                    <option key={b._id} value={b._id}>
                      {b.name} — [{b.className}] [{b.clusters.join('/')}] ({b.totalQuestions} Qs)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Class & Cluster Filter Controls */}
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {/* Class Filter */}
              <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-xl p-1">
                <span className="text-[10px] font-bold text-gray-400 uppercase px-1">Class:</span>
                {['ALL', 'Class 11', 'Class 12'].map(cls => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setPickerClassFilter(cls)}
                    className={`px-2 py-0.5 rounded-lg text-xs font-semibold transition-all ${
                      pickerClassFilter === cls
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {cls === 'ALL' ? 'All (11 & 12)' : cls}
                  </button>
                ))}
              </div>

              {/* Cluster Filter (for non-common subjects) */}
              {!isCommonCetSubject && (
                <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-xl p-1">
                  <span className="text-[10px] font-bold text-gray-400 uppercase px-1">Group:</span>
                  {['ALL', 'PCM', 'PCB'].map(cl => (
                    <button
                      key={cl}
                      type="button"
                      onClick={() => setPickerClusterFilter(cl)}
                      className={`px-2 py-0.5 rounded-lg text-xs font-semibold transition-all ${
                        pickerClusterFilter === cl
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      {cl}
                    </button>
                  ))}
                </div>
              )}

              {/* Search Bar */}
              <div className="relative w-48">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search questions..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Split Pane: Chapter sidebar + Questions Picker */}
          <div className="flex-1 flex overflow-hidden">
            {/* Left Sidebar: Chapters list + Random picker */}
            <div className="w-64 border-r border-gray-100 flex flex-col bg-gray-50/30 shrink-0 overflow-y-auto">
              <div className="p-3 border-b border-gray-100">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block mb-2">
                  Chapters
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedChapter('ALL')}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                    selectedChapter === 'ALL'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <span>All Chapters</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                    selectedChapter === 'ALL' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                  }`}>
                    {questions.length}
                  </span>
                </button>

                <div className="mt-1 space-y-0.5">
                  {chapters.map(ch => {
                    const isSelected = selectedChapter === ch.name;
                    return (
                      <button
                        key={ch.name}
                        type="button"
                        onClick={() => setSelectedChapter(ch.name)}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-1 transition-all ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        <span className="truncate">{ch.name}</span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                        }`}>
                          {ch.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Random Picker Tool */}
              <div className="p-3 mt-auto border-t border-gray-100 bg-white">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1 mb-2">
                  <Shuffle className="w-3.5 h-3.5 text-indigo-500" /> Pick Random Questions
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={filteredQuestions.length || 50}
                    value={randomCount}
                    onChange={(e) => setRandomCount(parseInt(e.target.value, 10) || 1)}
                    className="w-16 h-8 px-2 rounded-lg border border-gray-200 text-center text-xs font-bold text-gray-900"
                  />
                  <button
                    type="button"
                    onClick={handlePickRandom}
                    disabled={filteredQuestions.length === 0}
                    className="flex-1 h-8 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <span>Pick Random</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Pane: Questions List with Checkboxes */}
            <div className="flex-1 flex flex-col overflow-hidden bg-white">
              {/* Sub-header for bulk selection */}
              <div className="px-5 py-2.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/40 shrink-0">
                <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={handleSelectAllInChapter}
                    className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>Select All in this View ({filteredQuestions.length})</span>
                </label>

                <span className="text-xs font-semibold text-gray-400">
                  {selectedQIds.size} selected
                </span>
              </div>

              {/* Questions Stream */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {loadingQuestions ? (
                  <div className="p-16 text-center">
                    <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
                    <p className="text-xs font-semibold text-gray-500">Loading questions...</p>
                  </div>
                ) : filteredQuestions.length === 0 ? (
                  <div className="p-16 text-center">
                    <FolderOpen className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-gray-600">No questions found</p>
                    <p className="text-[11px] text-gray-400 mt-1">Try switching chapters, classes, or clear the search query.</p>
                  </div>
                ) : (
                  filteredQuestions.map((q) => {
                    const isChecked = selectedQIds.has(q._id);
                    return (
                      <div
                        key={q._id}
                        onClick={() => handleToggleQuestion(q._id)}
                        className={`p-4 rounded-2xl border transition-all cursor-pointer select-none ${
                          isChecked
                            ? 'bg-indigo-50/40 border-indigo-300 shadow-xs ring-1 ring-indigo-500/20'
                            : 'bg-white border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {/* Checkbox */}
                          <div className="pt-0.5 shrink-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {}} // Handled by parent div
                              className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500 cursor-pointer"
                            />
                          </div>

                          {/* Content */}
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-black text-gray-400 bg-gray-100 px-2 py-0.5 rounded-md">
                                #{q.questionNumber}
                              </span>
                              <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                                {q.chapter}
                              </span>
                              <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                                {q.className}
                              </span>
                              {q.hasDiagram && (
                                <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3" /> Diagram
                                </span>
                              )}
                              {q.correctOptionIndex >= 0 && (
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                                  Ans: Option {OPTION_LABELS[q.correctOptionIndex]}
                                </span>
                              )}
                            </div>

                            {/* Question text with KaTeX */}
                            <div className="text-xs font-semibold text-gray-900 leading-relaxed">
                              <KaTeXRenderer content={q.questionText} />
                            </div>

                            {/* Diagram thumbnail if available */}
                            {q.hasDiagram && q.diagramUrl && (
                              <img
                                src={q.diagramUrl}
                                alt="Diagram thumbnail"
                                className="max-h-24 rounded-lg border border-gray-200 bg-white object-contain p-1"
                              />
                            )}

                            {/* 4 Options preview */}
                            <div className="grid grid-cols-2 gap-1.5 pt-1">
                              {q.options.map((opt, optIdx) => {
                                const isAns = q.correctOptionIndex === optIdx;
                                return (
                                  <div
                                    key={optIdx}
                                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 ${
                                      isAns
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                        : 'bg-gray-50/60 border-gray-100 text-gray-600'
                                    }`}
                                  >
                                    <span className="font-bold text-gray-400">
                                      ({OPTION_LABELS[optIdx]})
                                    </span>
                                    <div className="truncate">
                                      <KaTeXRenderer content={opt || '—'} inline />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Footer Action Bar */}
          <div className="px-6 py-4 border-t border-gray-100 bg-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-gray-700">
                {selectedQIds.size} Question{selectedQIds.size !== 1 ? 's' : ''} Selected
              </span>
              {selectedQIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedQIds(new Set())}
                  className="text-xs text-gray-400 hover:text-gray-700 underline font-medium"
                >
                  Clear Selection
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={importing}
                className="px-4 h-10 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing || selectedQIds.size === 0}
                className="px-5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                {importing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Importing Questions...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Import Selected ({selectedQIds.size})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
