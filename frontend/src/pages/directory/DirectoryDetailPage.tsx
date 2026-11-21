import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { KaTeXRenderer } from '../../components/KaTeXRenderer';
import { EditQuestionModal } from '../../components/directory/EditQuestionModal';
import type { BankQuestionData } from '../../components/directory/EditQuestionModal';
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
} from 'lucide-react';

interface DirectoryMeta {
  _id: string;
  name: string;
  originalFileName: string;
  className: string;
  clusters: string[];
  subject: string;
  totalQuestions: number;
  status: 'processing' | 'ready' | 'failed' | 'cancelled';
  progress?: string;
  errorMessage?: string;
  createdAt: string;
}

interface ChapterStat {
  name: string;
  count: number;
  hasDiagramsCount: number;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export const DirectoryDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [directory, setDirectory] = useState<DirectoryMeta | null>(null);
  const [chapters, setChapters] = useState<ChapterStat[]>([]);
  const [questions, setQuestions] = useState<BankQuestionData[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterType, setFilterType] = useState<'all' | 'diagrams' | 'missingAnswers'>('all');

  // Inline Directory Renaming
  const [isEditingName, setIsEditingName] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Question editing modal
  const [editingQuestion, setEditingQuestion] = useState<BankQuestionData | null>(null);

  // Image lightbox
  const [expandedImage, setExpandedImage] = useState<string | null>(null);

  const fetchDirectoryDetails = async () => {
    if (!id) return;
    try {
      setLoading(true);
      const res = await api.get(`/directory/${id}/questions`);
      setDirectory(res.data.directory);
      setChapters(res.data.chapters || []);
      setQuestions(res.data.questions || []);
      setNewName(res.data.directory.name);
    } catch (err: any) {
      console.error('Failed to load directory:', err);
      toast.error('Failed to load Question Bank details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDirectoryDetails();
  }, [id]);

  // Auto-poll while processing
  useEffect(() => {
    if (directory?.status !== 'processing') return;
    const interval = setInterval(() => {
      fetchDirectoryDetails();
    }, 4000);
    return () => clearInterval(interval);
  }, [directory?.status, id]);

  const [retrying, setRetrying] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const handleCancel = async () => {
    if (!id) return;
    setCancelling(true);
    try {
      const res = await api.post(`/directory/${id}/cancel`);
      toast.success(res.data.message || 'AI extraction cancelled.');
      setDirectory(res.data.directory);
      fetchDirectoryDetails();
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
      fetchDirectoryDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to retry extraction. You may re-upload the PDF from Directory.');
    } finally {
      setRetrying(false);
    }
  };

  // Handle Directory Renaming
  const handleSaveRename = async () => {
    if (!id || !newName.trim()) return;
    setRenaming(true);
    try {
      const res = await api.patch(`/directory/${id}`, { name: newName.trim() });
      setDirectory(res.data.directory);
      setIsEditingName(false);
      toast.success('Directory renamed successfully');
    } catch (err) {
      toast.error('Failed to rename directory');
    } finally {
      setRenaming(false);
    }
  };

  // Filtered questions
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      // Chapter filter
      if (selectedChapter !== 'ALL' && q.chapter !== selectedChapter) {
        return false;
      }
      // Special filter
      if (filterType === 'diagrams' && !q.hasDiagram) {
        return false;
      }
      if (filterType === 'missingAnswers' && q.correctOptionIndex >= 0) {
        return false;
      }
      // Search text
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesText = q.questionText.toLowerCase().includes(query);
        const matchesOptions = q.options.some(opt => opt.toLowerCase().includes(query));
        const matchesChapter = q.chapter.toLowerCase().includes(query);
        if (!matchesText && !matchesOptions && !matchesChapter) return false;
      }
      return true;
    });
  }, [questions, selectedChapter, filterType, searchQuery]);

  const handleQuestionSaved = (updated: BankQuestionData) => {
    setQuestions(prev => prev.map(q => q._id === updated._id ? updated : q));
  };

  const missingAnswersCount = useMemo(() => {
    return questions.filter(q => q.correctOptionIndex < 0).length;
  }, [questions]);

  const totalDiagramsCount = useMemo(() => {
    return questions.filter(q => q.hasDiagram).length;
  }, [questions]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Navigation Breadcrumbs */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/directory')}
            className="w-9 h-9 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-gray-900 transition-all shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span className="cursor-pointer hover:underline" onClick={() => navigate('/directory')}>
                Directory
              </span>
              <ChevronRight className="w-3 h-3" />
              <span>Question Bank Details</span>
            </div>
            <h1 className="text-xl font-bold text-gray-900 mt-0.5">
              Chapter-Wise Question Bank
            </h1>
          </div>
        </div>

        {/* Failed Status Notice with Retry Action */}
        {directory && directory.status === 'failed' && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-red-900">Extraction Error</p>
                <p className="text-xs text-red-700 mt-0.5">
                  {directory.errorMessage || 'AI extraction failed during processing. Click retry to resume extraction.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>Retry AI Extraction</span>
            </button>
          </div>
        )}

        {/* Cancelled Status Notice with Retry Action */}
        {directory && directory.status === 'cancelled' && (
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-3">
              <Ban className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-gray-900">Extraction Cancelled</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {directory.errorMessage || 'AI extraction was cancelled by user. Click retry to restart extraction.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>Retry AI Extraction</span>
            </button>
          </div>
        )}

        {/* Processing Status Notice with Cancel & Restart */}
        {directory && directory.status === 'processing' && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-3">
              <Loader2 className="w-5 h-5 text-amber-600 animate-spin shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-amber-900">
                  {directory.progress || 'AI is Extracting Questions...'}
                </p>
                <p className="text-xs text-amber-700 mt-0.5">
                  PDF pages are being chunked and structured. You can cancel at any time or let it complete automatically.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                className="px-3.5 py-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                title="Cancel AI extraction in progress"
              >
                {cancelling ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                )}
                <span>Cancel Extraction</span>
              </button>
              <button
                type="button"
                onClick={handleRetry}
                disabled={retrying}
                className="px-3.5 py-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-100 text-amber-800 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                title="Restart extraction from page 1"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                <span>Restart</span>
              </button>
            </div>
          </div>
        )}

        {/* Directory Header Banner */}
        {directory && (
          <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2 flex-1 min-w-0">
                {/* Editable Directory Name */}
                {isEditingName ? (
                  <div className="flex items-center gap-2 max-w-xl">
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="flex-1 h-10 px-3.5 rounded-xl border border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-base font-bold text-gray-900"
                      autoFocus
                    />
                    <button
                      onClick={handleSaveRename}
                      disabled={renaming}
                      className="px-3.5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" /> Save
                    </button>
                    <button
                      onClick={() => { setIsEditingName(false); setNewName(directory.name); }}
                      className="px-3 h-10 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50 text-xs font-semibold transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 group">
                    <h2 className="text-xl font-bold text-gray-900 truncate">
                      {directory.name}
                    </h2>
                    <button
                      onClick={() => setIsEditingName(true)}
                      className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-all"
                      title="Rename Directory"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Metadata Pills */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {directory.className}
                  </span>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-100">
                    {directory.subject}
                  </span>
                  {directory.clusters.map(cl => (
                    <span key={cl} className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
                      {cl}
                    </span>
                  ))}
                  <span className="text-xs font-medium text-gray-400 flex items-center gap-1 ml-1">
                    <FileText className="w-3.5 h-3.5" /> {directory.originalFileName}
                  </span>
                </div>
              </div>

              {/* Status and Summary Counts */}
              <div className="flex items-center gap-4 border-t md:border-t-0 md:border-l border-gray-100 pt-3 md:pt-0 md:pl-6 shrink-0">
                <div className="text-center md:text-right">
                  <p className="text-2xl font-black text-gray-900 leading-none">
                    {directory.totalQuestions}
                  </p>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mt-1">
                    Total Questions
                  </p>
                </div>
                <div className="text-center md:text-right">
                  <p className="text-2xl font-black text-indigo-600 leading-none">
                    {chapters.length}
                  </p>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mt-1">
                    Chapters
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Layout: Sidebar + Questions List */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Chapter Navigation Sidebar */}
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-indigo-600" /> Chapters ({chapters.length})
                </span>
                <span className="text-xs font-semibold text-gray-400">
                  {questions.length} MCQs
                </span>
              </div>

              {/* Chapter list */}
              <div className="space-y-1 max-h-[calc(100vh-280px)] overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() => setSelectedChapter('ALL')}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                    selectedChapter === 'ALL'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`}
                >
                  <span>All Chapters</span>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    selectedChapter === 'ALL' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                  }`}>
                    {questions.length}
                  </span>
                </button>

                {chapters.map(ch => {
                  const isSelected = selectedChapter === ch.name;
                  return (
                    <button
                      key={ch.name}
                      type="button"
                      onClick={() => setSelectedChapter(ch.name)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-all ${
                        isSelected
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <span className="truncate">{ch.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {ch.hasDiagramsCount > 0 && (
                          <span
                            className={`w-2 h-2 rounded-full ${isSelected ? 'bg-amber-300' : 'bg-amber-500'}`}
                            title={`${ch.hasDiagramsCount} questions with diagrams`}
                          />
                        )}
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                        }`}>
                          {ch.count}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Stats Panel */}
            <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400 block mb-2">
                Bank Insights
              </span>
              <div className="flex items-center justify-between text-xs py-1.5 border-b border-gray-50">
                <span className="text-gray-500 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-500" /> Has Diagrams
                </span>
                <span className="font-bold text-gray-800">{totalDiagramsCount}</span>
              </div>
              <div className="flex items-center justify-between text-xs py-1.5">
                <span className="text-gray-500 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-500" /> Missing Answer Key
                </span>
                <span className={`font-bold ${missingAnswersCount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                  {missingAnswersCount}
                </span>
              </div>
            </div>
          </div>

          {/* Questions Stream */}
          <div className="lg:col-span-3 space-y-4">
            {/* Filter & Search Bar */}
            <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
              {/* Search */}
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search in questions or options..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-gray-200 bg-gray-50/50 text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                />
              </div>

              {/* Filter pills */}
              <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                    filterType === 'all'
                      ? 'bg-gray-900 text-white shadow-sm'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  All ({questions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('diagrams')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1 transition-all ${
                    filterType === 'diagrams'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Diagrams ({totalDiagramsCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('missingAnswers')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1 transition-all ${
                    filterType === 'missingAnswers'
                      ? 'bg-red-500 text-white shadow-sm'
                      : 'bg-red-50 text-red-700 hover:bg-red-100'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Needs Answer ({missingAnswersCount})</span>
                </button>
              </div>
            </div>

            {/* Questions count feedback */}
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                Showing {filteredQuestions.length} of {questions.length} Questions
                {selectedChapter !== 'ALL' && ` in "${selectedChapter}"`}
              </span>
            </div>

            {/* Questions List */}
            {loading ? (
              <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-gray-700">Loading questions from Question Bank...</p>
              </div>
            ) : filteredQuestions.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-gray-50 flex items-center justify-center mx-auto mb-3 text-gray-400">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-gray-800">No questions found</h3>
                <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                  Try clearing your search query or switching chapter filters.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredQuestions.map((q) => {
                  return (
                    <div
                      key={q._id}
                      className="bg-white rounded-2xl border border-gray-100 hover:border-gray-200 transition-all p-5 shadow-sm space-y-4"
                    >
                      {/* Top Header of Question Card */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-gray-400 bg-gray-100 px-2.5 py-1 rounded-lg">
                            Q{q.questionNumber}
                          </span>
                          <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                            {q.chapter}
                          </span>

                          {/* Diagram Indicator */}
                          {q.hasDiagram && (
                            <span
                              className={`text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                                q.diagramUrl
                                  ? 'bg-blue-50 text-blue-700 border border-blue-100'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                              }`}
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              {q.diagramUrl ? 'Diagram Attached' : 'Diagram Required'}
                            </span>
                          )}

                          {/* Answer status */}
                          {q.correctOptionIndex === -1 ? (
                            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" /> Answer Not Set
                            </span>
                          ) : (
                            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Correct: Option {OPTION_LABELS[q.correctOptionIndex]}
                            </span>
                          )}
                        </div>

                        {/* Edit Button */}
                        <button
                          type="button"
                          onClick={() => setEditingQuestion(q)}
                          className="px-3 h-8 rounded-xl border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50/50 text-xs font-semibold text-gray-600 hover:text-indigo-600 flex items-center gap-1.5 transition-colors shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Review / Edit</span>
                        </button>
                      </div>

                      {/* Question Text with KaTeX */}
                      <div className="text-sm font-medium text-gray-900 leading-relaxed pt-1">
                        <KaTeXRenderer content={q.questionText} />
                      </div>

                      {/* Diagram Image if attached */}
                      {q.hasDiagram && q.diagramUrl && (
                        <div className="pt-1">
                          <img
                            src={q.diagramUrl}
                            alt="Question Diagram"
                            onClick={() => setExpandedImage(q.diagramUrl!)}
                            className="max-h-52 rounded-xl border border-gray-200 bg-white object-contain p-2 cursor-pointer hover:opacity-90 transition-opacity shadow-sm"
                          />
                          <p className="text-[10px] text-gray-400 font-semibold mt-1">
                            Click image to expand
                          </p>
                        </div>
                      )}

                      {/* Options Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect = q.correctOptionIndex === optIdx;
                          return (
                            <div
                              key={optIdx}
                              className={`flex items-start gap-2.5 p-3 rounded-xl border text-sm transition-all ${
                                isCorrect
                                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950 font-semibold shadow-xs'
                                  : 'bg-gray-50/60 border-gray-100 text-gray-700'
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-white border border-gray-200 text-gray-600'
                                }`}
                              >
                                {OPTION_LABELS[optIdx]}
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

                      {/* Explanation if present */}
                      {q.explanation && (
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 text-xs text-slate-700 leading-relaxed">
                          <span className="font-bold text-slate-900 block mb-1">
                            Explanation / Hint:
                          </span>
                          <KaTeXRenderer content={q.explanation} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Modal for Diagram View */}
      {expandedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setExpandedImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <button
              onClick={() => setExpandedImage(null)}
              className="absolute -top-10 right-0 text-white hover:text-gray-300 p-2 bg-white/20 rounded-full"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={expandedImage}
              alt="Expanded Diagram"
              className="max-w-full max-h-[85vh] object-contain rounded-xl bg-white shadow-2xl p-2"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}

      {/* Edit Question Modal */}
      <EditQuestionModal
        isOpen={Boolean(editingQuestion)}
        question={editingQuestion}
        onClose={() => setEditingQuestion(null)}
        onSave={handleQuestionSaved}
      />
    </DashboardLayout>
  );
};
