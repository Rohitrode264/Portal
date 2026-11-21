import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { UploadBankModal } from '../../components/directory/UploadBankModal';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import {
  FolderOpen,
  UploadCloud,
  Search,
  FileText,
  AlertTriangle,
  Loader2,
  Trash2,
  Pencil,
  ChevronRight,
  BookOpen,
  RotateCcw,
  XCircle,
  Ban,
} from 'lucide-react';

interface QuestionBankItem {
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
  updatedAt: string;
}

export const DirectoryPage: React.FC = () => {
  const navigate = useNavigate();

  const [directories, setDirectories] = useState<QuestionBankItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);

  // Filters
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedCluster, setSelectedCluster] = useState<string>('ALL');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState<string>('');

  // Delete modal state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Retry state
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [retryTargetDirId, setRetryTargetDirId] = useState<string | null>(null);

  const fetchDirectories = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const params: any = {};
      if (selectedClass !== 'ALL') params.className = selectedClass;
      if (selectedCluster !== 'ALL') params.cluster = selectedCluster;
      if (selectedSubject !== 'ALL') params.subject = selectedSubject;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await api.get('/directory', { params });
      setDirectories(res.data.directories || []);
    } catch (err) {
      console.error('Failed to fetch directories:', err);
      if (!quiet) toast.error('Failed to load Question Banks');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [selectedClass, selectedCluster, selectedSubject, searchQuery]);

  useEffect(() => {
    fetchDirectories();
  }, [fetchDirectories]);

  // Auto-poll if any directory is in 'processing' status
  useEffect(() => {
    const hasProcessing = directories.some(d => d.status === 'processing');
    if (!hasProcessing) return;

    const interval = setInterval(() => {
      fetchDirectories(true);
    }, 5000);

    return () => clearInterval(interval);
  }, [directories, fetchDirectories]);

  // Handle Directory Renaming
  const handleRenameSubmit = async (id: string) => {
    if (!renameValue.trim()) return;
    try {
      const res = await api.patch(`/directory/${id}`, { name: renameValue.trim() });
      setDirectories(prev =>
        prev.map(d => (d._id === id ? { ...d, name: res.data.directory.name } : d))
      );
      setRenamingId(null);
      toast.success('Directory renamed');
    } catch (err) {
      toast.error('Failed to rename directory');
    }
  };

  // Handle Directory Deletion
  const handleDeleteConfirm = async () => {
    if (!deletingId) return;
    setDeleting(true);
    try {
      await api.delete(`/directory/${deletingId}`);
      setDirectories(prev => prev.filter(d => d._id !== deletingId));
      toast.success('Question bank deleted');
      setDeletingId(null);
    } catch (err) {
      toast.error('Failed to delete question bank');
    } finally {
      setDeleting(false);
    }
  };

  // Handle Retry Extraction
  const handleRetryExtraction = async (id: string, replacementFile?: File) => {
    setRetryingId(id);
    try {
      let res;
      if (replacementFile) {
        const formData = new FormData();
        formData.append('pdfFile', replacementFile);
        res = await api.post(`/directory/${id}/retry`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        res = await api.post(`/directory/${id}/retry`);
      }

      toast.success(res.data.message || 'AI extraction restarted!');
      setDirectories(prev =>
        prev.map(d => (d._id === id ? { ...d, status: 'processing', errorMessage: undefined } : d))
      );
    } catch (err: any) {
      console.error('Retry extraction failed:', err);
      const errorMsg = err.response?.data?.error || err.message || 'Retry failed';
      if (errorMsg.includes('not cached') || errorMsg.includes('re-upload') || errorMsg.includes('upload the PDF again')) {
        toast.error('Original PDF was not cached on the server. Please select the PDF file to retry.');
        setRetryTargetDirId(id);
        fileInputRef.current?.click();
      } else {
        toast.error(errorMsg);
      }
    } finally {
      setRetryingId(null);
    }
  };

  // Handle Cancel Extraction
  const handleCancelExtraction = async (id: string) => {
    setCancellingId(id);
    try {
      const res = await api.post(`/directory/${id}/cancel`);
      toast.success(res.data.message || 'AI extraction cancelled.');
      setDirectories(prev =>
        prev.map(d =>
          d._id === id
            ? { ...d, status: 'cancelled', progress: undefined, errorMessage: 'Extraction was cancelled by user.' }
            : d
        )
      );
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to cancel extraction');
    } finally {
      setCancellingId(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0] && retryTargetDirId) {
      handleRetryExtraction(retryTargetDirId, e.target.files[0]);
    }
    // reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
    setRetryTargetDirId(null);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Top Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight">
              Question Bank Directory
            </h1>
            <p className="text-xs font-semibold text-gray-400 mt-1">
              Upload multi-chapter textbooks or single notes. AI extracts questions with KaTeX formulas and answer keys.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="px-4 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Upload Question Bank</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex flex-col md:flex-row items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by directory name or file name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-gray-200 bg-gray-50/50 text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            />
          </div>

          {/* Filter Selectors */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* Class Filter */}
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="h-10 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All Classes</option>
              <option value="Class 11">Class 11</option>
              <option value="Class 12">Class 12</option>
              <option value="Class 11 & 12 (Comprehensive)">Class 11 & 12</option>
            </select>

            {/* Cluster Filter */}
            <select
              value={selectedCluster}
              onChange={(e) => setSelectedCluster(e.target.value)}
              className="h-10 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All Clusters</option>
              <option value="PCM">PCM</option>
              <option value="PCB">PCB</option>
            </select>

            {/* Subject Filter */}
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="h-10 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All Subjects</option>
              <option value="Physics">Physics</option>
              <option value="Chemistry">Chemistry</option>
              <option value="Mathematics">Mathematics</option>
              <option value="Biology">Biology</option>
            </select>
          </div>
        </div>

        {/* Directory Grid */}
        {loading ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-16 text-center shadow-sm">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
            <p className="text-sm font-semibold text-gray-700">Loading Question Banks...</p>
          </div>
        ) : directories.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-16 text-center shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-4">
              <FolderOpen className="w-7 h-7" />
            </div>
            <h2 className="text-base font-bold text-gray-900">No Question Banks Found</h2>
            <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
              Get started by uploading your first MHT-CET textbook or chapter PDF. The system will automatically chunk, extract, and index all MCQs.
            </p>
            <button
              onClick={() => setShowUploadModal(true)}
              className="mt-5 px-4 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-all"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload PDF Bank</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {directories.map((dir) => {
              const isRenamingThis = renamingId === dir._id;

              return (
                <div
                  key={dir._id}
                  className="bg-white rounded-2xl border border-gray-100 hover:border-indigo-200 transition-all p-5 shadow-sm flex flex-col justify-between group hover:shadow-md"
                >
                  <div className="space-y-3">
                    {/* Top Badges & Actions */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100">
                          {dir.className}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-100">
                          {dir.subject}
                        </span>
                        {dir.clusters.map(c => (
                          <span
                            key={c}
                            className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100"
                          >
                            {c}
                          </span>
                        ))}
                      </div>

                      {/* Delete action */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingId(dir._id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-all"
                        title="Delete Question Bank"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Directory Title (with inline rename) */}
                    <div>
                      {isRenamingThis ? (
                        <div className="flex items-center gap-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="flex-1 h-8 px-2.5 rounded-lg border border-indigo-300 text-xs font-semibold text-gray-900 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameSubmit(dir._id)}
                            className="px-2 h-8 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="px-2 h-8 rounded-lg border border-gray-200 text-gray-500 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 group/title">
                          <h3
                            onClick={() => {
                              if (dir.status === 'ready') navigate(`/directory/${dir._id}`);
                            }}
                            className={`text-sm font-bold text-gray-900 truncate flex-1 ${
                              dir.status === 'ready' ? 'cursor-pointer hover:text-indigo-600' : ''
                            }`}
                            title={dir.name}
                          >
                            {dir.name}
                          </h3>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingId(dir._id);
                              setRenameValue(dir.name);
                            }}
                            className="opacity-0 group-hover/title:opacity-100 p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-all"
                            title="Rename"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <p className="text-[11px] text-gray-400 flex items-center gap-1 mt-1 truncate">
                        <FileText className="w-3 h-3 shrink-0" />
                        <span className="truncate">{dir.originalFileName}</span>
                      </p>
                    </div>
                  </div>

                  {/* Footer Info & Status */}
                  <div className="pt-4 mt-3 border-t border-gray-50 flex items-center justify-between">
                    {dir.status === 'processing' ? (
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 animate-pulse max-w-[190px] truncate"
                          title={dir.progress || 'AI Extracting...'}
                        >
                          <Loader2 className="w-3 h-3 animate-spin text-amber-600 shrink-0" />
                          <span className="truncate">{dir.progress || 'AI Extracting...'}</span>
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCancelExtraction(dir._id);
                          }}
                          disabled={cancellingId === dir._id}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                          title="Cancel AI extraction in progress"
                        >
                          {cancellingId === dir._id ? (
                            <Loader2 className="w-3 h-3 animate-spin text-rose-600" />
                          ) : (
                            <XCircle className="w-3 h-3 text-rose-600" />
                          )}
                          <span>Cancel</span>
                        </button>
                      </div>
                    ) : (dir.status === 'failed' || dir.status === 'cancelled') ? (
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 max-w-[140px] truncate ${
                            dir.status === 'cancelled'
                              ? 'text-gray-700 bg-gray-100 border border-gray-200'
                              : 'text-red-700 bg-red-50 border border-red-200'
                          }`}
                          title={dir.errorMessage || (dir.status === 'cancelled' ? 'Extraction was cancelled' : 'AI extraction failed')}
                        >
                          {dir.status === 'cancelled' ? (
                            <Ban className="w-3 h-3 text-gray-500 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />
                          )}
                          <span className="truncate">
                            {dir.status === 'cancelled' ? 'Cancelled' : 'Failed'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRetryExtraction(dir._id)}
                          disabled={retryingId === dir._id}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Retry AI Extraction"
                        >
                          <RotateCcw className={`w-3 h-3 ${retryingId === dir._id ? 'animate-spin' : ''}`} />
                          <span>Retry</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] font-bold text-gray-700 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                        {dir.totalQuestions} Questions
                      </span>
                    )}

                    {dir.status === 'ready' && (
                      <button
                        type="button"
                        onClick={() => navigate(`/directory/${dir._id}`)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <span>Browse Bank</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upload Question Bank Modal */}
      <UploadBankModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        onSuccess={() => fetchDirectories()}
      />

      {/* Delete Confirmation Modal */}
      {deletingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-gray-900">Delete Question Bank?</h3>
            <p className="text-xs text-gray-500 leading-relaxed">
              This will permanently delete this question bank and all extracted questions inside it. Assessment papers that already imported questions will remain unaffected.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingId(null)}
                disabled={deleting}
                className="px-3.5 h-9 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="px-4 h-9 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden file input for re-upload retry */}
      <input
        type="file"
        ref={fileInputRef}
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={handleFileInputChange}
      />
    </DashboardLayout>
  );
};
