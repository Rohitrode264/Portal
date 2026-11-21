import React, { useState, useEffect } from 'react';
import { UploadCloud, FileText, X, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';

interface UploadBankModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const CLASS_OPTIONS = ['Class 12', 'Class 11', 'Class 11 & 12 (Comprehensive)'];
const SUBJECT_OPTIONS = ['Physics', 'Chemistry', 'Mathematics', 'Biology'];
const CLUSTER_OPTIONS = ['PCM', 'PCB'] as const;

export const UploadBankModal: React.FC<UploadBankModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [className, setClassName] = useState<string>('Class 12');
  const [clusters, setClusters] = useState<string[]>(['PCM', 'PCB']);
  const [subject, setSubject] = useState<string>('Physics');
  const [directoryName, setDirectoryName] = useState<string>('');
  const [isNameManuallyEdited, setIsNameManuallyEdited] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);

  // Auto-generate clean default directory name when file or metadata changes (unless user typed a custom name)
  useEffect(() => {
    if (!isNameManuallyEdited && selectedFile) {
      const cleanFileName = selectedFile.name.replace(/\.[^/.]+$/, '').trim();
      const generated = `${className} - ${subject} - ${cleanFileName}`;
      setDirectoryName(generated);
    }
  }, [selectedFile, className, subject, isNameManuallyEdited]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedFile(null);
      setDirectoryName('');
      setIsNameManuallyEdited(false);
      setUploading(false);
      setDragActive(false);
    }
  }, [isOpen]);

  // Adjust default clusters based on subject:
  // Physics and Chemistry default to both PCM and PCB.
  // Mathematics defaults to PCM.
  // Biology defaults to PCB.
  const handleSubjectChange = (newSubject: string) => {
    setSubject(newSubject);
    if (newSubject === 'Physics' || newSubject === 'Chemistry') {
      setClusters(['PCM', 'PCB']);
    } else if (newSubject === 'Mathematics') {
      setClusters(['PCM']);
    } else if (newSubject === 'Biology') {
      setClusters(['PCB']);
    }
  };

  const handleClusterToggle = (cluster: string) => {
    setClusters(prev => {
      if (prev.includes(cluster)) {
        if (prev.length === 1) {
          toast.error('At least one cluster must be selected');
          return prev;
        }
        return prev.filter(c => c !== cluster);
      } else {
        return [...prev, cluster];
      }
    });
  };

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please select a valid PDF file (.pdf)');
      return;
    }
    setSelectedFile(file);
    if (!isNameManuallyEdited) {
      const cleanFileName = file.name.replace(/\.[^/.]+$/, '').trim();
      setDirectoryName(`${className} - ${subject} - ${cleanFileName}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedFile) {
      toast.error('Please select a PDF file to upload');
      return;
    }

    // Ensure Physics and Chemistry are tagged with both PCM and PCB since syllabus is identical
    let finalClusters = [...clusters];
    if (subject === 'Physics' || subject === 'Chemistry') {
      if (!finalClusters.includes('PCM')) finalClusters.push('PCM');
      if (!finalClusters.includes('PCB')) finalClusters.push('PCB');
    }

    if (!finalClusters.length) {
      toast.error('Please select at least one cluster (PCM or PCB)');
      return;
    }

    const finalName = directoryName.trim() || `${className} - ${subject} - ${selectedFile.name.replace(/\.[^/.]+$/, '')}`;

    setUploading(true);
    const formData = new FormData();
    formData.append('pdfFile', selectedFile);
    formData.append('name', finalName);
    formData.append('className', className);
    formData.append('clusters', JSON.stringify(finalClusters));
    formData.append('subject', subject);

    try {
      const res = await api.post('/directory/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      toast.success(
        res.data.message || 'Question Bank uploaded! Extraction is running in background.',
        { duration: 5000 }
      );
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
      title="Upload Question Bank (PDF)"
      description="Upload single chapter notes or full textbooks. AI will extract and structure questions chapter-wise."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* File Dropzone */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">
            PDF Document *
          </label>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleFileChange(e.dataTransfer.files[0]);
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all ${
              dragActive ? 'border-indigo-500 bg-indigo-50/50' : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'
            }`}
          >
            {selectedFile ? (
              <div className="flex items-center justify-between bg-white p-3.5 rounded-xl border border-gray-100 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-gray-400">
                      {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · PDF
                    </p>
                  </div>
                </div>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (!isNameManuallyEdited) setDirectoryName('');
                    }}
                    className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            ) : (
              <label className="cursor-pointer block">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-gray-800">
                  Click to select or drag & drop a PDF
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  MHT-CET study materials, target publications, or past year papers (up to 100MB)
                </p>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleFileChange(e.target.files[0]);
                    }
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Class Selector */}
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
              {CLASS_OPTIONS.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Subject Selector */}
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
              {SUBJECT_OPTIONS.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Clusters Selector (Multi-select) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
              Clusters (Applicable Exam Groups) *
            </label>
            <span className="text-[11px] text-gray-400">
              Tip: Tag Physics/Chemistry to both PCM & PCB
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
          {(subject === 'Physics' || subject === 'Chemistry') && (
            <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200/60 rounded-lg px-2.5 py-1.5 mt-2 flex items-center gap-1.5 font-medium">
              <span>✨</span>
              <span><strong>Common CET Syllabus:</strong> Physics & Chemistry have the exact same syllabus in MHT-CET for both PCM and PCB. Questions are automatically available for both exams.</span>
            </p>
          )}
        </div>

        {/* Directory / Bank Name (Editable Auto-generated Default) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
              Directory / Bank Name *
            </label>
            {isNameManuallyEdited && (
              <button
                type="button"
                onClick={() => {
                  setIsNameManuallyEdited(false);
                  if (selectedFile) {
                    const cleanFileName = selectedFile.name.replace(/\.[^/.]+$/, '').trim();
                    setDirectoryName(`${className} - ${subject} - ${cleanFileName}`);
                  }
                }}
                className="text-[11px] text-indigo-600 hover:text-indigo-700 flex items-center gap-1 font-medium"
              >
                <Sparkles className="w-3 h-3" /> Reset to default
              </button>
            )}
          </div>
          <input
            type="text"
            value={directoryName}
            onChange={(e) => {
              setDirectoryName(e.target.value);
              setIsNameManuallyEdited(true);
            }}
            placeholder="e.g. Class 12 - Physics - Units & Measurements (2026)"
            disabled={uploading}
            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
          />
          <p className="text-[11px] text-gray-400 mt-1">
            Auto-generated from your file and metadata. You can edit this anytime.
          </p>
        </div>

        {/* AI Extraction Info Notice */}
        <div className="bg-amber-50/70 border border-amber-200/60 rounded-xl p-3.5 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
          <div className="text-xs text-amber-800 leading-relaxed">
            <p className="font-semibold text-amber-900">Background Extraction Pipeline</p>
            <p className="mt-0.5 text-amber-700">
              Large books are split into 12-page chunks and processed asynchronously. LaTeX formulas and answer key tables are automatically detected.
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
            disabled={uploading || !selectedFile}
            className="px-5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-sm transition-all"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Uploading & Starting AI...</span>
              </>
            ) : (
              <>
                <UploadCloud className="w-4 h-4" />
                <span>Upload Question Bank</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};

