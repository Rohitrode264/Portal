import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { UploadBankModal } from '../../components/directory/UploadBankModal';
import { PdfToMeritLoader } from '../../components/directory/PdfToMeritLoader';
import { Modal } from '../../components/ui/Modal';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import {
  FolderOpen,
  UploadCloud,
  Search,
  AlertTriangle,
  Loader2,
  Trash2,
  Pencil,
  ChevronRight,
  RotateCcw,
  Ban,
  ShieldCheck,
  Clock,
  Image as ImageIcon,
} from 'lucide-react';
import {
  type CanonicalSubject,
  SUBJECT_ORDER,
  SUBJECT_SUBCATEGORIES,
  inferSubcategory,
} from '../../lib/subjectTaxonomy';

interface QuestionBankItem {
  _id: string;
  name: string;
  originalFileName: string;
  className: string;
  clusters: string[];
  subject: string;
  subcategory?: string;
  totalQuestions: number;
  diagramCount?: number;
  status: 'queued' | 'processing' | 'ready' | 'failed' | 'cancelled';
  progress?: string;
  errorMessage?: string;
  qaStatus?: 'IDLE' | 'AUDITING' | 'COMPLETED';
  qaProgress?: string;
  qaSummary?: {
    totalAudited: number;
    passedCount: number;
    needsReviewCount: number;
    failedCount: number;
    missingAnswerCount: number;
    symbolIssueCount: number;
    aiSolvedCount: number;
    answerMismatchCount: number;
    autoFixedCount: number;
  };
  createdAt: string;
  updatedAt: string;
}

function compactClassLabel(className: string): string {
  if (/11\s*&\s*12|comprehensive|both/i.test(className)) return '11 & 12';
  if (/12/.test(className)) return 'Class 12';
  if (/11/.test(className)) return 'Class 11';
  return className;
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

  // Inline edit (name + subcategory) state
  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState<string>('');
  const [editSubcatValue, setEditSubcatValue] = useState<string>('');

  // Delete modal state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Retry & Cancel state
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [retryTargetDirId, setRetryTargetDirId] = useState<string | null>(null);

  const fetchDirectories = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const params: Record<string, string> = {};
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
    },
    [selectedClass, selectedCluster, selectedSubject, searchQuery]
  );

  useEffect(() => {
    fetchDirectories();
  }, [fetchDirectories]);

  // Auto-poll while any bank is extracting or running Agentic QA
  useEffect(() => {
    const hasProcessing = directories.some(
      (d) => d.status === 'processing' || d.status === 'queued' || d.qaStatus === 'AUDITING'
    );
    if (!hasProcessing) return;

    const interval = setInterval(() => {
      fetchDirectories(true);
    }, 5000);

    return () => clearInterval(interval);
  }, [directories, fetchDirectories]);

  // Save inline rename + subcategory update
  const handleEditSave = async (id: string) => {
    if (!editNameValue.trim()) return;
    try {
      const res = await api.patch(`/directory/${id}`, {
        name: editNameValue.trim(),
        subcategory: editSubcatValue.trim(),
      });
      setDirectories((prev) =>
        prev.map((d) => (d._id === id ? { ...d, ...res.data.directory } : d))
      );
      setEditingDirId(null);
      toast.success('Question bank updated');
    } catch {
      toast.error('Failed to update question bank');
    }
  };

  // Delete confirmation
  const handleDeleteConfirm = async () => {
    if (!deletingId) return;
    setDeleting(true);
    try {
      await api.delete(`/directory/${deletingId}`);
      setDirectories((prev) => prev.filter((d) => d._id !== deletingId));
      toast.success('Question bank deleted');
      setDeletingId(null);
    } catch {
      toast.error('Failed to delete question bank');
    } finally {
      setDeleting(false);
    }
  };

  // Retry extraction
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
      setDirectories((prev) =>
        prev.map((d) =>
          d._id === id ? { ...d, status: 'processing', errorMessage: undefined } : d
        )
      );
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.message || 'Retry failed';
      if (
        errorMsg.includes('not cached') ||
        errorMsg.includes('re-upload') ||
        errorMsg.includes('upload the PDF again')
      ) {
        toast.error('Original PDF not cached. Please select the PDF file to retry.');
        setRetryTargetDirId(id);
        fileInputRef.current?.click();
      } else {
        toast.error(errorMsg);
      }
    } finally {
      setRetryingId(null);
    }
  };

  // Cancel ongoing extraction
  const handleCancelExtraction = async (id: string) => {
    setCancellingId(id);
    try {
      const res = await api.post(`/directory/${id}/cancel`);
      toast.success(res.data.message || 'AI extraction cancelled.');
      setDirectories((prev) =>
        prev.map((d) =>
          d._id === id
            ? {
                ...d,
                status: 'cancelled',
                progress: undefined,
                errorMessage: 'Extraction was cancelled by user.',
              }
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
    if (fileInputRef.current) fileInputRef.current.value = '';
    setRetryTargetDirId(null);
  };

  // Group banks: Subject -> Subcategory -> Items
  const groupedBySubject = useMemo(() => {
    const subjMap = new Map<
      string,
      {
        subject: string;
        totalQuestions: number;
        subcategories: Map<string, QuestionBankItem[]>;
      }
    >();

    for (const dir of directories) {
      const subj = dir.subject || 'Physics';
      const subcat =
        dir.subcategory?.trim() || inferSubcategory(subj, dir.name, dir.originalFileName);

      if (!subjMap.has(subj)) {
        subjMap.set(subj, {
          subject: subj,
          totalQuestions: 0,
          subcategories: new Map(),
        });
      }
      const bucket = subjMap.get(subj)!;
      bucket.totalQuestions += dir.totalQuestions || 0;

      if (!bucket.subcategories.has(subcat)) {
        bucket.subcategories.set(subcat, []);
      }
      bucket.subcategories.get(subcat)!.push(dir);
    }

    // Order subjects cleanly (Physics, Chemistry, Mathematics, Biology)
    const orderedSubjects = Array.from(subjMap.values()).sort((a, b) => {
      const ia = SUBJECT_ORDER.indexOf(a.subject as CanonicalSubject);
      const ib = SUBJECT_ORDER.indexOf(b.subject as CanonicalSubject);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    return orderedSubjects.map((sGroup) => {
      const canonicalOrder = SUBJECT_SUBCATEGORIES[sGroup.subject as CanonicalSubject] || [];
      const orderedSubcats = Array.from(sGroup.subcategories.entries()).sort(([sa], [sb]) => {
        const ia = canonicalOrder.indexOf(sa);
        const ib = canonicalOrder.indexOf(sb);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return sa.localeCompare(sb);
      });

      return {
        subject: sGroup.subject,
        totalQuestions: sGroup.totalQuestions,
        subcategories: orderedSubcats.map(([name, items]) => ({ name, items })),
      };
    });
  }, [directories]);

  const totalQuestionsAll = useMemo(
    () => directories.reduce((s, d) => s + (d.totalQuestions || 0), 0),
    [directories]
  );

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1
              style={{ color: 'var(--text)' }}
              className="text-2xl font-black tracking-tight"
            >
              Question Bank Directory
            </h1>
            <p
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium mt-1"
            >
              Organized by Subject and Subcategory · {directories.length} banks ·{' '}
              {totalQuestionsAll.toLocaleString()} MCQs indexed
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="px-4 h-10 rounded-full bg-primary hover:brightness-110 text-on-primary text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Upload Question Bank</span>
          </button>
        </div>

        {/* Subject Quick Tabs + Filter Bar */}
        <div
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-2xl border p-3.5 shadow-xs space-y-3"
        >
          {/* Subject Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['ALL', ...SUBJECT_ORDER] as const).map((subj) => {
              const active = selectedSubject === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSelectedSubject(subj)}
                  style={
                    active
                      ? undefined
                      : {
                          background: 'var(--surface-sub)',
                          color: 'var(--text-sub)',
                        }
                  }
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-primary text-on-primary shadow-xs'
                      : 'hover:opacity-80'
                  }`}
                >
                  {subj === 'ALL' ? 'All Subjects' : subj}
                </button>
              );
            })}
          </div>

          {/* Search + Class/Cluster Selectors */}
          <div className="flex flex-col md:flex-row items-center gap-2.5">
            <div className="relative flex-1 w-full">
              <Search
                style={{ color: 'var(--text-muted)' }}
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
              />
              <input
                type="text"
                placeholder="Search chapter or bank name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  background: 'var(--surface-sub)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
                className="w-full h-9 pl-9 pr-3.5 rounded-xl border text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
              />
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto">
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                style={{
                  background: 'var(--surface-sub)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-sub)',
                }}
                className="h-9 px-3 rounded-xl border text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="ALL">All Classes</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
                <option value="Class 11 & 12 (Comprehensive)">Class 11 &amp; 12</option>
              </select>

              <select
                value={selectedCluster}
                onChange={(e) => setSelectedCluster(e.target.value)}
                style={{
                  background: 'var(--surface-sub)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-sub)',
                }}
                className="h-9 px-3 rounded-xl border text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="ALL">All Clusters</option>
                <option value="PCM">PCM</option>
                <option value="PCB">PCB</option>
              </select>
            </div>
          </div>
        </div>

        {/* Hierarchical Subject -> Subcategory -> Chapter Cards */}
        {loading ? (
          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-16 text-center shadow-xs"
          >
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
            <p style={{ color: 'var(--text-sub)' }} className="text-sm font-semibold">
              Loading Question Banks...
            </p>
          </div>
        ) : groupedBySubject.length === 0 ? (
          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-16 text-center shadow-xs"
          >
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-4">
              <FolderOpen className="w-7 h-7" />
            </div>
            <h2 style={{ color: 'var(--text)' }} className="text-base font-bold">
              No Question Banks Found
            </h2>
            <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-1 max-w-md mx-auto">
              Upload your first MHT-CET chapter or subject PDF. The AI will chunk, extract, validate symbols, and organize it automatically.
            </p>
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="mt-5 px-4 h-10 rounded-full bg-primary hover:brightness-110 text-on-primary text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-all cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload PDF Bank</span>
            </button>
          </div>
        ) : (
          <div className="space-y-9">
            {groupedBySubject.map((subjGroup) => (
              <section key={subjGroup.subject} className="space-y-5">
                {/* Subject Heading with Horizontal Divider Line */}
                <div className="flex items-center gap-3">
                  <h2
                    style={{ color: 'var(--text)' }}
                    className="text-[17px] font-bold tracking-tight shrink-0"
                  >
                    {subjGroup.subject}
                  </h2>
                  <span
                    style={{
                      background: 'var(--surface-sub)',
                      color: 'var(--text-muted)',
                    }}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-md tabular-nums shrink-0"
                  >
                    {subjGroup.totalQuestions.toLocaleString()} questions
                  </span>
                  <div
                    style={{ background: 'var(--border)' }}
                    className="flex-1 h-px"
                  />
                </div>

                {/* Subcategory Sections */}
                <div className="space-y-6">
                  {subjGroup.subcategories.map((subcat) => (
                    <div key={subcat.name}>
                      <div className="flex items-center justify-between mb-2.5">
                        <h3
                          style={{ color: 'var(--text-muted)' }}
                          className="text-[11px] font-bold uppercase tracking-widest"
                        >
                          {subcat.name}
                        </h3>
                        <span
                          style={{ color: 'var(--text-muted)' }}
                          className="text-[11px] font-medium tabular-nums"
                        >
                          {subcat.items.length}{' '}
                          {subcat.items.length === 1 ? 'chapter' : 'chapters'}
                        </span>
                      </div>

                      {/* 4-Column Compact Cards matching reference screenshot */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {subcat.items.map((dir) => {
                          const isEditing = editingDirId === dir._id;
                          const isReady = dir.status === 'ready';
                          const weightagePct =
                            subjGroup.totalQuestions > 0
                              ? ((dir.totalQuestions / subjGroup.totalQuestions) * 100).toFixed(2)
                              : '0.00';
                          const availableSubcats =
                            SUBJECT_SUBCATEGORIES[dir.subject as CanonicalSubject] || [];

                          return (
                            <div
                              key={dir._id}
                              onClick={() => {
                                if (isReady && !isEditing) navigate(`/directory/${dir._id}`);
                              }}
                              style={{
                                background: 'var(--surface)',
                                borderColor: 'var(--border)',
                              }}
                              className={`group relative rounded-2xl border p-4 transition-all flex flex-col justify-between min-h-[100px] ${
                                isReady && !isEditing
                                  ? 'cursor-pointer hover:border-outline/70 hover:shadow-sm'
                                  : ''
                              }`}
                            >
                              {isEditing ? (
                                <div
                                  className="space-y-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    value={editNameValue}
                                    onChange={(e) => setEditNameValue(e.target.value)}
                                    style={{
                                      background: 'var(--surface-sub)',
                                      borderColor: 'var(--border)',
                                      color: 'var(--text)',
                                    }}
                                    className="w-full h-8 px-2.5 rounded-lg border text-xs font-semibold focus:outline-none focus:border-indigo-500"
                                    autoFocus
                                  />
                                  <select
                                    value={editSubcatValue}
                                    onChange={(e) => setEditSubcatValue(e.target.value)}
                                    style={{
                                      background: 'var(--surface-sub)',
                                      borderColor: 'var(--border)',
                                      color: 'var(--text-sub)',
                                    }}
                                    className="w-full h-8 px-2 rounded-lg border text-[11px] font-semibold focus:outline-none"
                                  >
                                    {availableSubcats.map((sc) => (
                                      <option key={sc} value={sc}>
                                        {sc}
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingDirId(null)}
                                      style={{
                                        borderColor: 'var(--border)',
                                        color: 'var(--text-muted)',
                                      }}
                                      className="px-2.5 h-7 rounded-lg border text-[11px] font-semibold"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEditSave(dir._id)}
                                      className="px-3 h-7 rounded-full bg-primary text-on-primary text-[11px] font-semibold cursor-pointer"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  {/* Top Row: Chapter/Bank Title + Chevron / Hover Tools */}
                                  <div className="flex items-start justify-between gap-2">
                                    <h4
                                      style={{ color: 'var(--text)' }}
                                      className="text-[13.5px] font-semibold leading-snug line-clamp-2 transition-colors"
                                      title={dir.name}
                                    >
                                      {dir.name}
                                    </h4>

                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingDirId(dir._id);
                                          setEditNameValue(dir.name);
                                          setEditSubcatValue(
                                            dir.subcategory ||
                                              inferSubcategory(
                                                dir.subject,
                                                dir.name,
                                                dir.originalFileName
                                              )
                                          );
                                        }}
                                        style={{ color: 'var(--text-muted)' }}
                                        className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-indigo-50 hover:text-indigo-600 transition-all"
                                        title="Edit name or subcategory"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDeletingId(dir._id);
                                        }}
                                        style={{ color: 'var(--text-muted)' }}
                                        className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-red-50 hover:text-red-500 transition-all"
                                        title="Delete question bank"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                      {isReady && (
                                        <ChevronRight
                                          style={{ color: 'var(--text-muted)' }}
                                          className="w-4 h-4 mt-0.5 group-hover:translate-x-0.5 transition-all"
                                        />
                                      )}
                                    </div>
                                  </div>

                                  {/* Bottom Row: Compact Stats & Status */}
                                  <div className="mt-3 pt-1">
                                    {dir.status === 'processing' ? (
                                      <PdfToMeritLoader
                                        progress={dir.progress}
                                        onCancel={() => handleCancelExtraction(dir._id)}
                                        cancelling={cancellingId === dir._id}
                                      />
                                    ) : dir.status === 'queued' ? (
                                      <div
                                        className="mt-2 flex items-center justify-between gap-2 text-[11px]"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <span
                                          style={{ color: 'var(--text-muted)' }}
                                          className="font-medium truncate flex items-center gap-1.5"
                                          title={dir.progress || 'Queued for AI extraction...'}
                                        >
                                          <Clock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                          <span className="truncate">
                                            {dir.progress || 'Queued in Merit...'}
                                          </span>
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleCancelExtraction(dir._id)}
                                          disabled={cancellingId === dir._id}
                                          className="font-semibold text-rose-500 hover:text-rose-600 shrink-0 cursor-pointer disabled:opacity-50"
                                        >
                                          {cancellingId === dir._id ? '...' : 'Cancel'}
                                        </button>
                                      </div>
                                    ) : dir.status === 'failed' || dir.status === 'cancelled' ? (
                                      <div
                                        className="flex items-center justify-between gap-2"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <span
                                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                                            dir.status === 'cancelled'
                                              ? 'text-gray-600 bg-gray-100'
                                              : 'text-red-700 bg-red-50'
                                          }`}
                                          title={dir.errorMessage || ''}
                                        >
                                          {dir.status === 'cancelled' ? (
                                            <Ban className="w-3 h-3" />
                                          ) : (
                                            <AlertTriangle className="w-3 h-3" />
                                          )}
                                          {dir.status === 'cancelled' ? 'Cancelled' : 'Failed'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleRetryExtraction(dir._id)}
                                          disabled={retryingId === dir._id}
                                          className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1"
                                        >
                                          <RotateCcw
                                            className={`w-3 h-3 ${
                                              retryingId === dir._id ? 'animate-spin' : ''
                                            }`}
                                          />
                                          Retry
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="space-y-1.5">
                                        <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11.5px] tabular-nums">
                                          <span
                                            style={{
                                              background: 'var(--surface-sub)',
                                              color: 'var(--text-muted)',
                                            }}
                                            className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold"
                                          >
                                            {compactClassLabel(dir.className)}
                                          </span>
                                          <span>
                                            <strong
                                              style={{ color: 'var(--text)' }}
                                              className="font-bold"
                                            >
                                              {dir.totalQuestions}
                                            </strong>{' '}
                                            <span style={{ color: 'var(--text-muted)' }}>
                                              questions
                                            </span>
                                          </span>
                                          <span
                                            style={{
                                              color:
                                                (dir.diagramCount ?? 0) > 0
                                                  ? 'var(--text-sub)'
                                                  : 'var(--text-muted)',
                                            }}
                                            className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                                              (dir.diagramCount ?? 0) > 0 ? '' : 'opacity-60'
                                            }`}
                                            title={`${dir.diagramCount ?? 0} diagram${(dir.diagramCount ?? 0) === 1 ? '' : 's'}`}
                                            aria-label={`${dir.diagramCount ?? 0} diagrams`}
                                          >
                                            <ImageIcon className="w-3 h-3 shrink-0" />
                                            <span>{dir.diagramCount ?? 0}</span>
                                          </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                          <span style={{ color: 'var(--text-muted)' }}>
                                            <strong
                                              style={{ color: 'var(--text-sub)' }}
                                              className="font-semibold"
                                            >
                                              {weightagePct}%
                                            </strong>{' '}
                                            of {subjGroup.subject}
                                          </span>

                                          {dir.qaStatus === 'AUDITING' ? (
                                            <span className="text-indigo-600 font-semibold flex items-center gap-1">
                                              <Loader2 className="w-3 h-3 animate-spin" /> QA...
                                            </span>
                                          ) : dir.qaSummary && dir.qaSummary.totalAudited > 0 ? (
                                            <span
                                              className={`font-semibold flex items-center gap-1 ${
                                                dir.qaSummary.failedCount > 0
                                                  ? 'text-amber-600'
                                                  : 'text-emerald-600'
                                              }`}
                                              title={`QA Audit: ${dir.qaSummary.passedCount}/${dir.qaSummary.totalAudited} passed`}
                                            >
                                              <ShieldCheck className="w-3 h-3" />
                                              {Math.round(
                                                (dir.qaSummary.passedCount /
                                                  dir.qaSummary.totalAudited) *
                                                  100
                                              )}
                                              % QA
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Upload Question Bank Modal */}
      <UploadBankModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        onSuccess={() => fetchDirectories()}
      />

      {/* Delete Confirmation Modal (portaled fullscreen backdrop) */}
      <Modal
        isOpen={Boolean(deletingId)}
        onClose={() => { if (!deleting) setDeletingId(null); }}
        title="Delete Question Bank?"
        size="sm"
      >
        <div className="space-y-4">
          <p style={{ color: 'var(--text-muted)' }} className="text-xs leading-relaxed">
            This will permanently delete this question bank and all extracted questions inside it. Assessment papers that already imported questions will remain unaffected.
          </p>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeletingId(null)}
              disabled={deleting}
              style={{ borderColor: 'var(--border)', color: 'var(--text-sub)' }}
              className="px-3.5 h-9 rounded-xl border text-xs font-semibold hover:opacity-80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteConfirm}
              disabled={deleting}
              className="px-4 h-9 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>Delete</span>
            </button>
          </div>
        </div>
      </Modal>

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
