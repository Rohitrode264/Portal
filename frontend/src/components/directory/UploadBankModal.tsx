import React, { useState, useEffect } from 'react';
import { UploadCloud, FileText, X, Loader2, Sparkles, AlertCircle, Plus } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import { SUBJECT_SUBCATEGORIES, type CanonicalSubject } from '../../lib/subjectTaxonomy';

interface UploadBankModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface SelectedPdfItem {
  file: File;
  bankName: string;
  isCustomName: boolean;
}

const CLASS_OPTIONS = ['Class 12', 'Class 11', 'Class 11 & 12 (Comprehensive)'];
const SUBJECT_OPTIONS = ['Physics', 'Chemistry', 'Mathematics', 'Biology'];
const CLUSTER_OPTIONS = ['PCM', 'PCB'] as const;

export const UploadBankModal: React.FC<UploadBankModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [selectedFiles, setSelectedFiles] = useState<SelectedPdfItem[]>([]);
  const [className, setClassName] = useState<string>('Class 12');
  const [clusters, setClusters] = useState<string[]>(['PCM', 'PCB']);
  const [subject, setSubject] = useState<string>('Physics');
  const [subcategory, setSubcategory] = useState<string>('AUTO');
  const [uploading, setUploading] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);

  const buildDefaultName = (file: File, cls: string, subj: string) => {
    const cleanFileName = file.name.replace(/\.[^/.]+$/, '').trim();
    return `${cls} - ${subj} - ${cleanFileName}`;
  };

  // Auto-update non-custom bank names when class or subject changes
  useEffect(() => {
    setSelectedFiles((prev) =>
      prev.map((item) =>
        item.isCustomName
          ? item
          : { ...item, bankName: buildDefaultName(item.file, className, subject) }
      )
    );
  }, [className, subject]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedFiles([]);
      setSubcategory('AUTO');
      setUploading(false);
      setDragActive(false);
    }
  }, [isOpen]);

  const handleSubjectChange = (newSubject: string) => {
    setSubject(newSubject);
    setSubcategory('AUTO');
    if (newSubject === 'Physics' || newSubject === 'Chemistry') {
      setClusters(['PCM', 'PCB']);
    } else if (newSubject === 'Mathematics') {
      setClusters(['PCM']);
    } else if (newSubject === 'Biology') {
      setClusters(['PCB']);
    }
  };

  const handleClusterToggle = (cluster: string) => {
    setClusters((prev) => {
      if (prev.includes(cluster)) {
        if (prev.length === 1) {
          toast.error('At least one cluster must be selected');
          return prev;
        }
        return prev.filter((c) => c !== cluster);
      }
      return [...prev, cluster];
    });
  };

  const handleFilesAdded = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    const validPdfs = incoming.filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    const rejectedCount = incoming.length - validPdfs.length;

    if (rejectedCount > 0) {
      toast.error(`${rejectedCount} non-PDF file${rejectedCount > 1 ? 's' : ''} skipped`);
    }
    if (!validPdfs.length) return;

    setSelectedFiles((prev) => {
      const existingKeys = new Set(prev.map((p) => `${p.file.name}::${p.file.size}`));
      const nextItems = [...prev];

      for (const file of validPdfs) {
        if (nextItems.length >= 20) {
          toast.error('Maximum 20 PDFs can be queued in a single batch');
          break;
        }
        const key = `${file.name}::${file.size}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        nextItems.push({
          file,
          bankName: buildDefaultName(file, className, subject),
          isCustomName: false,
        });
      }
      return nextItems;
    });
  };

  const handleRemoveFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleBankNameChange = (index: number, value: string) => {
    setSelectedFiles((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, bankName: value, isCustomName: true } : item
      )
    );
  };

  const handleResetBankName = (index: number) => {
    setSelectedFiles((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              bankName: buildDefaultName(item.file, className, subject),
              isCustomName: false,
            }
          : item
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedFiles.length) {
      toast.error('Please select at least one PDF file to upload');
      return;
    }

    const finalClusters = [...clusters];
    if (subject === 'Physics' || subject === 'Chemistry') {
      if (!finalClusters.includes('PCM')) finalClusters.push('PCM');
      if (!finalClusters.includes('PCB')) finalClusters.push('PCB');
    }

    if (!finalClusters.length) {
      toast.error('Please select at least one cluster (PCM or PCB)');
      return;
    }

    setUploading(true);
    try {
      if (selectedFiles.length === 1) {
        const single = selectedFiles[0];
        const formData = new FormData();
        formData.append('pdfFile', single.file);
        formData.append(
          'name',
          single.bankName.trim() || buildDefaultName(single.file, className, subject)
        );
        formData.append('className', className);
        formData.append('clusters', JSON.stringify(finalClusters));
        formData.append('subject', subject);
        formData.append('subcategory', subcategory);

        const res = await api.post('/directory/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success(
          res.data.message || 'Question Bank queued! AI will process it shortly.',
          { duration: 4500 }
        );
      } else {
        const formData = new FormData();
        const names = selectedFiles.map(
          (item) => item.bankName.trim() || buildDefaultName(item.file, className, subject)
        );
        selectedFiles.forEach((item) => {
          formData.append('pdfFiles', item.file);
        });
        formData.append('names', JSON.stringify(names));
        formData.append('className', className);
        formData.append('clusters', JSON.stringify(finalClusters));
        formData.append('subject', subject);
        formData.append('subcategory', subcategory);

        const res = await api.post('/directory/upload-batch', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success(
          res.data.message ||
            `${selectedFiles.length} Question Banks queued! AI will process them one by one.`,
          { duration: 5000 }
        );
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Upload Question Bank Error:', err);
      const msg = err.response?.data?.error || err.message || 'Failed to upload question bank';
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => { if (!uploading) onClose(); }}
      title="Upload Question Banks (PDF)"
      description="Select one or multiple PDFs. AI will queue and extract them one by one automatically."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Multi-File Dropzone */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
              PDF Documents *
            </label>
            {selectedFiles.length > 0 && (
              <span className="text-[11px] font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                {selectedFiles.length} PDF{selectedFiles.length > 1 ? 's' : ''} ready to queue
              </span>
            )}
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleFilesAdded(e.dataTransfer.files);
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-4 sm:p-5 text-center transition-all ${
              dragActive ? 'border-indigo-500 bg-indigo-50/50' : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'
            }`}
          >
            {selectedFiles.length > 0 ? (
              <div className="space-y-2.5 text-left">
                <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                  {selectedFiles.map((item, idx) => (
                    <div
                      key={`${item.file.name}-${item.file.size}`}
                      className="bg-white p-2.5 rounded-xl border border-gray-100 shadow-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0 font-mono text-[11px] font-bold">
                            #{idx + 1}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-900 truncate">
                              {item.file.name}
                            </p>
                            <p className="text-[11px] text-gray-400">
                              {(item.file.size / (1024 * 1024)).toFixed(2)} MB · PDF
                            </p>
                          </div>
                        </div>

                        {!uploading && (
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors shrink-0"
                            title="Remove PDF"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {selectedFiles.length > 1 && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={item.bankName}
                            onChange={(e) => handleBankNameChange(idx, e.target.value)}
                            disabled={uploading}
                            placeholder="Bank name..."
                            className="flex-1 h-8 px-2.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                          {item.isCustomName && (
                            <button
                              type="button"
                              onClick={() => handleResetBankName(idx)}
                              className="text-[11px] text-indigo-600 hover:text-indigo-700 px-1.5"
                              title="Reset to default name"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {!uploading && selectedFiles.length < 20 && (
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer pt-1">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add more PDFs</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          handleFilesAdded(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                )}
              </div>
            ) : (
              <label className="cursor-pointer block py-2">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-gray-800">
                  Click to select or drag &amp; drop one or multiple PDFs
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  Up to 20 PDFs per batch (100MB each) · Processed sequentially one by one
                </p>
                <input
                  type="file"
                  multiple
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      handleFilesAdded(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5">
              Class *
            </label>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              disabled={uploading}
              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            >
              {CLASS_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5">
              Subject *
            </label>
            <select
              value={subject}
              onChange={(e) => handleSubjectChange(e.target.value)}
              disabled={uploading}
              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            >
              {SUBJECT_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Subcategory Selector */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1.5">
            Subcategory (Branch / Unit)
          </label>
          <select
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            disabled={uploading}
            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
          >
            <option value="AUTO">Auto-detect from chapter / PDF title</option>
            {(SUBJECT_SUBCATEGORIES[subject as CanonicalSubject] || []).map((sub) => (
              <option key={sub} value={sub}>{sub}</option>
            ))}
          </select>
        </div>

        {/* Clusters Selector */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
              Clusters (Applicable Exam Groups) *
            </label>
            <span className="text-[11px] text-gray-400">
              Tip: Tag Physics/Chemistry to both PCM &amp; PCB
            </span>
          </div>
          <div className="flex items-center gap-4 bg-gray-50/70 border border-gray-200/80 rounded-xl p-3">
            {CLUSTER_OPTIONS.map((c) => {
              const isChecked = clusters.includes(c);
              return (
                <label
                  key={c}
                  className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-sm font-semibold cursor-pointer select-none transition-all ${
                    isChecked
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => handleClusterToggle(c)}
                    disabled={uploading}
                    className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>{c}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Single-File Directory / Bank Name */}
        {selectedFiles.length <= 1 && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                Directory / Bank Name *
              </label>
              {selectedFiles[0]?.isCustomName && (
                <button
                  type="button"
                  onClick={() => handleResetBankName(0)}
                  className="text-[11px] text-indigo-600 hover:text-indigo-700 flex items-center gap-1 font-medium"
                >
                  <Sparkles className="w-3 h-3" /> Reset to default
                </button>
              )}
            </div>
            <input
              type="text"
              value={selectedFiles[0]?.bankName || ''}
              onChange={(e) => {
                if (selectedFiles.length === 1) {
                  handleBankNameChange(0, e.target.value);
                }
              }}
              placeholder="e.g. Class 12 - Physics - Units & Measurements (2026)"
              disabled={uploading || selectedFiles.length === 0}
              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            />
          </div>
        )}

        {/* Queue Notice */}
        <div className="bg-amber-50/70 border border-amber-200/60 rounded-xl p-3.5 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
          <div className="text-xs text-amber-800 leading-relaxed">
            <p className="font-semibold text-amber-900">Sequential AI Extraction Queue</p>
            <p className="mt-0.5 text-amber-700">
              Multiple PDFs are added to Merit&apos;s extraction queue and processed one by one in order to prevent rate limits and ensure full accuracy.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            className="px-4 h-10 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={uploading || selectedFiles.length === 0}
            className="px-5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-sm transition-all"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Queueing {selectedFiles.length} PDF{selectedFiles.length > 1 ? 's' : ''}...</span>
              </>
            ) : (
              <>
                <FileText className="w-4 h-4" />
                <span>
                  {selectedFiles.length > 1
                    ? `Queue ${selectedFiles.length} Question Banks`
                    : 'Upload Question Bank'}
                </span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};
