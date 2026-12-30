import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReactToPrint } from 'react-to-print';
import 'katex/dist/katex.min.css';
import 'react-quill-new/dist/quill.snow.css';
import { renderRichMathHtml } from '../../lib/renderRichMath';
import type { DiscussionAnalyticsData, DiscussionQuestionStat } from './ClassroomDiscussionModal';
import {
  X,
  Printer,
  FileBarChart2,
  Table2,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ListChecks,
  PenLine,
} from 'lucide-react';

type ReportFormat = 'DETAILED' | 'MATRIX';
type ScopeMode = 'CURRENT_VIEW' | 'ALL_QUESTIONS' | 'NEEDS_DISCUSSION';

interface DiscussionReportPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: DiscussionAnalyticsData;
  filteredQuestions: DiscussionQuestionStat[];
  sortLabel: string;
  filterSummary: string;
  discussedIds: Set<string>;
  onOpenPaperPrint?: () => void;
}

const OPTION_LETTERS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
const SUBJECT_LABELS: Record<string, string> = {
  PHYSICS: 'Physics',
  CHEMISTRY: 'Chemistry',
  MATHS: 'Mathematics',
  BIOLOGY: 'Biology',
};

const ReportRichText: React.FC<{ html: string; className?: string }> = React.memo(
  ({ html, className = '' }) => {
    const processed = useMemo(() => renderRichMathHtml(html), [html]);
    return (
      <div
        className={`ql-editor report-rich-text ${className}`}
        style={{ padding: 0, minHeight: 'auto' }}
        dangerouslySetInnerHTML={{ __html: processed }}
      />
    );
  }
);

export const DiscussionReportPrintModal: React.FC<DiscussionReportPrintModalProps> = ({
  isOpen,
  onClose,
  data,
  filteredQuestions,
  sortLabel,
  filterSummary,
  discussedIds,
  onOpenPaperPrint,
}) => {
  const [format, setFormat] = useState<ReportFormat>('DETAILED');
  const [scope, setScope] = useState<ScopeMode>('CURRENT_VIEW');
  const [showAnswers, setShowAnswers] = useState(true);
  const [showOptions, setShowOptions] = useState(true);
  const [showDiagrams, setShowDiagrams] = useState(true);
  const [showNotesLines, setShowNotesLines] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);

  const reportQuestions = useMemo(() => {
    if (scope === 'ALL_QUESTIONS') {
      return [...data.questions].sort((a, b) => a.paperIndex - b.paperIndex);
    }
    if (scope === 'NEEDS_DISCUSSION') {
      return [...filteredQuestions.length > 0 ? filteredQuestions : data.questions]
        .filter((q) => q.totalAttended > 0 && q.accuracyPct < 50)
        .sort((a, b) => a.accuracyPct - b.accuracyPct || b.wrongCount - a.wrongCount);
    }
    return filteredQuestions;
  }, [scope, data.questions, filteredQuestions]);

  const subjectSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        subject: string;
        count: number;
        sumAcc: number;
        sumAttempt: number;
        hard: number;
        needsDisc: number;
      }
    >();

    for (const q of data.questions) {
      let row = map.get(q.subject);
      if (!row) {
        row = { subject: q.subject, count: 0, sumAcc: 0, sumAttempt: 0, hard: 0, needsDisc: 0 };
        map.set(q.subject, row);
      }
      row.count += 1;
      row.sumAcc += q.accuracyPct;
      row.sumAttempt += q.attemptRatePct;
      if (q.difficultyBucket === 'HARD') row.hard += 1;
      if (q.totalAttended > 0 && q.accuracyPct < 50) row.needsDisc += 1;
    }

    const round1 = (n: number) => Math.round(n * 10) / 10;
    return Array.from(map.values()).map((r) => ({
      ...r,
      avgAcc: r.count > 0 ? round1(r.sumAcc / r.count) : 0,
      avgAttempt: r.count > 0 ? round1(r.sumAttempt / r.count) : 0,
    }));
  }, [data.questions]);

  const docTitle = useMemo(() => {
    const base = data.exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return `${base}_${format === 'MATRIX' ? 'Discussion_Matrix' : 'Detailed_Discussion_Report'}`;
  }, [data.exam.title, format]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: docTitle,
  });

  if (!isOpen) return null;

  const isLandscape = format === 'MATRIX';
  const generatedOn = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const scopeLabel =
    scope === 'ALL_QUESTIONS'
      ? `Full Paper (${reportQuestions.length} Qs · Q1 → QN)`
      : scope === 'NEEDS_DISCUSSION'
      ? `Needs Discussion <50% Accuracy (${reportQuestions.length} Qs)`
      : `${filterSummary} · ${sortLabel} (${reportQuestions.length} Qs)`;

  return createPortal(
    <div className="fixed inset-0 z-[1260] flex flex-col bg-black/70 backdrop-blur-xs">
      {/* ── Responsive Toolbar (Mobile-Friendly!) ── */}
      <header className="bg-white border-b border-gray-200 shrink-0 shadow-xs">
        {/* Row 1: Title + Primary Print & Close */}
        <div className="px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
              <FileBarChart2 size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-gray-900 truncate">
                Print Detailed Discussion Report
              </h2>
              <p className="text-[11px] text-gray-500 truncate">
                {data.exam.title} · {reportQuestions.length} Qs · Teacher Copy
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenPaperPrint && (
              <button
                type="button"
                onClick={onOpenPaperPrint}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                title="Switch to Question Paper / Doubt Sheet printer"
              >
                <FileText size={13} />
                Paper Print
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePrint()}
              disabled={reportQuestions.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Printer size={14} />
              <span>Print / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-100 cursor-pointer"
              aria-label="Close print preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Row 2: Scrollable Controls Row (stays neat on phones & desktop) */}
        <div className="px-3 sm:px-6 py-2 border-t border-gray-100 bg-gray-50/80 flex items-center gap-2 overflow-x-auto">
          {/* Format Switcher */}
          <div className="inline-flex items-center bg-gray-200/80 p-0.5 rounded-full shrink-0">
            <button
              type="button"
              onClick={() => setFormat('DETAILED')}
              className={`h-7 px-3 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                format === 'DETAILED' ? 'bg-zinc-950 text-white' : 'text-gray-600 hover:text-gray-950'
              }`}
            >
              <FileBarChart2 size={12.5} /> Detailed Report
            </button>
            <button
              type="button"
              onClick={() => setFormat('MATRIX')}
              className={`h-7 px-3 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-all ${
                format === 'MATRIX' ? 'bg-zinc-950 text-white' : 'text-gray-600 hover:text-gray-950'
              }`}
            >
              <Table2 size={12.5} /> Compact Matrix
            </button>
          </div>

          <div className="w-px h-5 bg-gray-200 shrink-0" />

          {/* Scope Select */}
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as ScopeMode)}
            aria-label="Questions to include"
            className="h-8 px-3 rounded-full border border-gray-200 bg-white text-[11.5px] font-semibold text-gray-800 shrink-0 cursor-pointer outline-none"
          >
            <option value="CURRENT_VIEW">Current View ({filteredQuestions.length})</option>
            <option value="NEEDS_DISCUSSION">Only &lt;50% Right ({data.summary.needsDiscussionCount})</option>
            <option value="ALL_QUESTIONS">Full Paper ({data.questions.length})</option>
          </select>

          <div className="w-px h-5 bg-gray-200 shrink-0" />

          {/* Toggle Pills */}
          <button
            type="button"
            onClick={() => setShowAnswers((v) => !v)}
            className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
              showAnswers
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-gray-200 text-gray-600'
            }`}
          >
            {showAnswers ? <Eye size={12.5} /> : <EyeOff size={12.5} />}
            Answers
          </button>

          {format === 'DETAILED' && (
            <>
              <button
                type="button"
                onClick={() => setShowOptions((v) => !v)}
                className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                  showOptions
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                <ListChecks size={12.5} /> Options & Polls
              </button>
              <button
                type="button"
                onClick={() => setShowDiagrams((v) => !v)}
                className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                  showDiagrams
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                <ImageIcon size={12.5} /> Diagrams
              </button>
              <button
                type="button"
                onClick={() => setShowNotesLines((v) => !v)}
                className={`h-8 px-3 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                  showNotesLines
                    ? 'bg-blue-50 border-blue-300 text-blue-800'
                    : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                <PenLine size={12.5} /> Notes Lines
              </button>
            </>
          )}

          {onOpenPaperPrint && (
            <button
              type="button"
              onClick={onOpenPaperPrint}
              className="sm:hidden h-8 px-3 rounded-full border border-gray-200 bg-white text-[11.5px] font-semibold text-gray-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <FileText size={12.5} /> Paper Print
            </button>
          )}
        </div>
      </header>

      {/* ── Scrollable Print Preview Sheet ── */}
      <div className="flex-1 overflow-auto bg-zinc-200/90 p-2 sm:p-6">
        <div
          className={`mx-auto bg-white shadow-xl rounded-sm overflow-x-auto ${
            isLandscape ? 'max-w-[297mm]' : 'max-w-[210mm]'
          }`}
        >
          <div ref={printRef} className={`disc-report-sheet ${isLandscape ? 'landscape-sheet' : 'portrait-sheet'}`}>
            <style>{`
              @page {
                size: A4 ${isLandscape ? 'landscape' : 'portrait'};
                margin: 10mm 11mm 12mm 11mm;
              }
              .disc-report-sheet {
                font-family: "Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif;
                color: #111827;
                background: #ffffff;
                font-size: 10.5px;
                line-height: 1.4;
              }
              .portrait-sheet {
                padding: 10mm 11mm;
              }
              .landscape-sheet {
                padding: 9mm 10mm;
              }
              @media print {
                .disc-report-sheet {
                  padding: 0 !important;
                }
                * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
              .report-card {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              .report-table thead {
                display: table-header-group;
              }
              .report-table tr {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              .report-rich-text p {
                margin: 0 0 2px 0;
              }
              .report-rich-text p:last-child {
                margin-bottom: 0;
              }
              .report-rich-text img {
                max-height: 150px;
                max-width: 100%;
                object-fit: contain;
                margin: 4px 0;
              }
              .matrix-preview {
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
              }
            `}</style>

            {/* ── Confidential Teacher Report Header ── */}
            <div className="border-b-2 border-zinc-950 pb-2.5 mb-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[9.5px] font-extrabold uppercase tracking-widest text-zinc-500">
                    New Career Point · Merit Portal · Classroom Discussion Analytics
                  </p>
                  <h1 className="text-lg font-black text-zinc-950 tracking-tight mt-0.5">
                    {data.exam.title}
                  </h1>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2.5 py-0.5 rounded border border-red-300 bg-red-50 text-red-700 text-[9px] font-extrabold uppercase tracking-wider">
                    Teacher Copy · Confidential
                  </span>
                  <p className="text-[9.5px] text-zinc-500 mt-1">
                    {format === 'MATRIX' ? 'Compact Matrix (A4 Landscape)' : 'Detailed Report (A4 Portrait)'}
                  </p>
                </div>
              </div>

              <div className="mt-2 pt-1.5 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] text-zinc-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span>Class: <strong className="text-zinc-950">{data.exam.className}</strong></span>
                  <span>Group: <strong className="text-zinc-950">{data.exam.group}</strong></span>
                  <span>Duration: <strong className="text-zinc-950">{data.exam.duration} min</strong></span>
                  <span>Generated: <strong className="text-zinc-950">{generatedOn}</strong></span>
                </div>
                <div className="font-semibold text-zinc-800">{scopeLabel}</div>
              </div>
            </div>

            {/* ── Executive KPI Grid ── */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-3.5 report-card">
              {[
                { label: 'Attended', value: String(data.summary.totalAttended), sub: 'students', cls: 'border-zinc-200 bg-zinc-50' },
                { label: 'Questions', value: String(reportQuestions.length), sub: `of ${data.summary.totalQuestions}`, cls: 'border-zinc-200 bg-zinc-50' },
                { label: 'Avg Accuracy', value: `${data.summary.avgAccuracyPct}%`, sub: 'whole paper', cls: 'border-zinc-200 bg-zinc-50' },
                { label: 'Need Discussion', value: String(data.summary.needsDiscussionCount), sub: '<50% right', cls: 'border-amber-200 bg-amber-50 text-amber-900' },
                { label: 'Hard', value: String(data.summary.hardCount), sub: '<40% right', cls: 'border-red-200 bg-red-50 text-red-900' },
                { label: 'Easy', value: String(data.summary.easyCount), sub: '>70% right', cls: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
              ].map((kpi) => (
                <div key={kpi.label} className={`rounded-md border px-2.5 py-1.5 ${kpi.cls}`}>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-500">{kpi.label}</p>
                  <p className="text-sm font-black font-mono tabular-nums leading-tight mt-0.5">{kpi.value}</p>
                  <p className="text-[8.5px] text-zinc-500">{kpi.sub}</p>
                </div>
              ))}
            </div>

            {/* ── Subject Performance Breakdown ── */}
            {subjectSummary.length > 0 && (
              <div className="mb-4 report-card">
                <p className="text-[9px] font-extrabold uppercase tracking-wider text-zinc-600 mb-1">
                  Subject-Wise Overview (Entire Paper)
                </p>
                <table className="w-full border-collapse border border-zinc-200 text-[9.5px]">
                  <thead>
                    <tr className="bg-zinc-100 text-zinc-700 font-bold uppercase tracking-wide">
                      <th className="py-1 px-2 text-left border-b border-zinc-200">Subject</th>
                      <th className="py-1 px-2 text-right border-b border-zinc-200">Qs</th>
                      <th className="py-1 px-2 text-right border-b border-zinc-200">Avg Attempt</th>
                      <th className="py-1 px-2 text-right border-b border-zinc-200">Avg Accuracy</th>
                      <th className="py-1 px-2 text-right border-b border-zinc-200">Hard (&lt;40%)</th>
                      <th className="py-1 px-2 text-right border-b border-zinc-200">&lt;50% Right</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {subjectSummary.map((s) => (
                      <tr key={s.subject}>
                        <td className="py-1 px-2 font-bold text-zinc-900">
                          {SUBJECT_LABELS[s.subject] || s.subject}
                        </td>
                        <td className="py-1 px-2 text-right font-mono">{s.count}</td>
                        <td className="py-1 px-2 text-right font-mono">{s.avgAttempt}%</td>
                        <td className="py-1 px-2 text-right font-mono font-bold">{s.avgAcc}%</td>
                        <td className="py-1 px-2 text-right font-mono text-red-700">{s.hard}</td>
                        <td className="py-1 px-2 text-right font-mono text-amber-700">{s.needsDisc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── Empty State ── */}
            {reportQuestions.length === 0 ? (
              <div className="py-10 text-center text-zinc-400 text-xs border border-dashed border-zinc-300 rounded-lg">
                No questions match the selected print scope.
              </div>
            ) : format === 'MATRIX' ? (
              /* ── FORMAT 2: Compact Clipboard Analytics Matrix (Landscape) ── */
              <table className="report-table w-full border-collapse border border-zinc-300 text-[9.5px]">
                <thead>
                  <tr className="bg-zinc-900 text-white uppercase tracking-wider text-[8.5px]">
                    <th className="py-1.5 px-1.5 text-left border-r border-zinc-700 w-10">Q#</th>
                    <th className="py-1.5 px-1.5 text-left border-r border-zinc-700 w-16">Subj</th>
                    <th className="py-1.5 px-2 text-left border-r border-zinc-700">Question Preview</th>
                    <th className="py-1.5 px-1.5 text-right border-r border-zinc-700 w-12">Att%</th>
                    <th className="py-1.5 px-1.5 text-right border-r border-zinc-700 w-12">Acc%</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">✓</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">✗</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">Sk</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">A</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">B</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">C</th>
                    <th className="py-1.5 px-1 text-right border-r border-zinc-700 w-9">D</th>
                    <th className="py-1.5 px-1.5 text-center border-r border-zinc-700 w-16">Trap</th>
                    {showAnswers && (
                      <th className="py-1.5 px-1 text-center border-r border-zinc-700 w-9">Key</th>
                    )}
                    <th className="py-1.5 px-1 text-center w-10">Done</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {reportQuestions.map((q) => {
                    const done = discussedIds.has(q._id);
                    const optPct = (l: 'A' | 'B' | 'C' | 'D') =>
                      q.totalAttended > 0 ? Math.round(((q.optionCounts[l] || 0) / q.totalAttended) * 100) : 0;
                    const accCls =
                      q.difficultyBucket === 'HARD'
                        ? 'text-red-700 bg-red-50 font-black'
                        : q.difficultyBucket === 'MEDIUM'
                        ? 'text-amber-800 bg-amber-50 font-bold'
                        : 'text-emerald-700 bg-emerald-50 font-bold';

                    return (
                      <tr key={q._id} className="align-top">
                        <td className="py-1.5 px-1.5 font-mono font-extrabold border-r border-zinc-200">
                          Q{q.paperIndex}
                        </td>
                        <td className="py-1.5 px-1.5 text-zinc-600 font-semibold border-r border-zinc-200">
                          {(SUBJECT_LABELS[q.subject] || q.subject).slice(0, 5)}
                        </td>
                        <td className="py-1.5 px-2 border-r border-zinc-200">
                          <div className="matrix-preview text-[9px] leading-snug">
                            <ReportRichText html={q.text} />
                          </div>
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-mono border-r border-zinc-200">
                          {q.attemptRatePct}%
                        </td>
                        <td className={`py-1.5 px-1.5 text-right font-mono border-r border-zinc-200 ${accCls}`}>
                          {q.accuracyPct}%
                        </td>
                        <td className="py-1.5 px-1 text-right font-mono text-emerald-700 border-r border-zinc-200">
                          {q.correctCount}
                        </td>
                        <td className="py-1.5 px-1 text-right font-mono text-red-700 border-r border-zinc-200">
                          {q.wrongCount}
                        </td>
                        <td className="py-1.5 px-1 text-right font-mono text-zinc-600 border-r border-zinc-200">
                          {q.skippedCount}
                        </td>
                        {OPTION_LETTERS.map((l) => {
                          const isAns = showAnswers && l === q.correctAnswer;
                          const isTrap = !isAns && q.topTrapOption === l && q.topTrapPct >= 25;
                          return (
                            <td
                              key={l}
                              className={`py-1.5 px-1 text-right font-mono border-r border-zinc-200 ${
                                isAns
                                  ? 'bg-emerald-50 text-emerald-800 font-black'
                                  : isTrap
                                  ? 'bg-amber-50 text-amber-800 font-bold'
                                  : 'text-zinc-600'
                              }`}
                            >
                              {optPct(l)}%
                            </td>
                          );
                        })}
                        <td className="py-1.5 px-1.5 text-center font-mono border-r border-zinc-200">
                          {q.topTrapOption ? (
                            <span className="font-bold text-amber-800">
                              {q.topTrapOption} ({q.topTrapPct}%)
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        {showAnswers && (
                          <td className="py-1.5 px-1 text-center font-mono font-black text-emerald-700 border-r border-zinc-200">
                            {q.correctAnswer}
                          </td>
                        )}
                        <td className="py-1.5 px-1 text-center font-mono">
                          {done ? '☑' : '☐'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              /* ── FORMAT 1: Detailed Per-Question Analysis Cards (Portrait) ── */
              <div className="space-y-3">
                {reportQuestions.map((q) => {
                  const done = discussedIds.has(q._id);
                  const diagrams = showDiagrams
                    ? Array.from(
                        new Set([
                          ...(q.diagramUrl ? [q.diagramUrl] : []),
                          ...(q.diagramUrls || []),
                        ])
                      ).filter(Boolean)
                    : [];

                  const badgeCls =
                    q.difficultyBucket === 'HARD'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : q.difficultyBucket === 'MEDIUM'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                  return (
                    <div
                      key={q._id}
                      className="report-card rounded-lg border border-zinc-250 border-zinc-300 p-2.5 bg-white"
                    >
                      {/* Top Strip: Q#, Subject, Marks, Stats Badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-zinc-150">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-zinc-950 text-white font-mono text-[10px] font-black">
                            Q{q.paperIndex}
                          </span>
                          <span className="text-[9.5px] font-bold uppercase tracking-wider text-zinc-600">
                            {SUBJECT_LABELS[q.subject] || q.subject}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500">
                            (+{q.marks}/−{q.negativeMarks})
                          </span>
                          {done && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[8.5px] font-bold uppercase">
                              <CheckCircle2 size={9} /> Discussed
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-mono font-bold">
                          <span className={`px-1.5 py-0.5 rounded border ${badgeCls}`}>
                            {q.accuracyPct}% Right ({q.correctCount}/{q.totalAttended})
                          </span>
                          <span className="px-1.5 py-0.5 rounded border border-zinc-200 bg-zinc-50 text-zinc-700">
                            Att: {q.attemptRatePct}%
                          </span>
                          <span className="px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700">
                            Wrong: {q.wrongCount} ({q.wrongPct}%)
                          </span>
                          <span className="px-1.5 py-0.5 rounded border border-zinc-200 bg-zinc-50 text-zinc-600">
                            Skip: {q.skippedCount} ({q.skippedPct}%)
                          </span>
                        </div>
                      </div>

                      {/* Stem */}
                      <div className="text-[10.5px] text-zinc-950 font-medium">
                        <ReportRichText html={q.text} />
                      </div>

                      {/* Diagrams */}
                      {diagrams.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {diagrams.map((url, idx) => (
                            <img
                              key={idx}
                              src={url}
                              alt={`Q${q.paperIndex} diagram`}
                              className="max-h-36 max-w-full object-contain rounded border border-zinc-200 bg-white"
                            />
                          ))}
                        </div>
                      )}

                      {/* Top Trap Note */}
                      {q.topTrapOption && q.topTrapCount > 0 && q.topTrapPct >= 20 && (
                        <div className="mt-1.5 px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 text-[9px] font-semibold flex items-center gap-1.5">
                          <AlertTriangle size={11} className="shrink-0" />
                          <span>
                            Biggest distractor: <strong>Option ({q.topTrapOption})</strong> chosen by{' '}
                            <strong>{q.topTrapCount} students ({q.topTrapPct}%)</strong>
                            {showAnswers ? ` · Correct answer: (${q.correctAnswer})` : ''}
                          </span>
                        </div>
                      )}

                      {/* 4 Options + Poll Distribution Bars */}
                      {showOptions ? (
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {q.options.map((opt, idx) => {
                            const letter = OPTION_LETTERS[idx];
                            const count = q.optionCounts[letter] || 0;
                            const pct =
                              q.totalAttended > 0 ? Math.round((count / q.totalAttended) * 100) : 0;
                            const isAns = showAnswers && letter === q.correctAnswer;
                            const isTrap = !isAns && q.topTrapOption === letter && q.topTrapPct >= 20;

                            return (
                              <div
                                key={letter}
                                className={`relative overflow-hidden rounded border px-2 py-1 text-[9.5px] ${
                                  isAns
                                    ? 'border-emerald-400 bg-emerald-50/70'
                                    : isTrap
                                    ? 'border-amber-300 bg-amber-50/60'
                                    : 'border-zinc-200 bg-zinc-50/40'
                                }`}
                              >
                                <div
                                  className={`absolute inset-y-0 left-0 pointer-events-none ${
                                    isAns
                                      ? 'bg-emerald-200/45'
                                      : isTrap
                                      ? 'bg-amber-200/45'
                                      : 'bg-zinc-200/45'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                                <div className="relative flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-1.5 min-w-0 flex-1">
                                    <span
                                      className={`font-mono font-black shrink-0 ${
                                        isAns ? 'text-emerald-800' : isTrap ? 'text-amber-800' : 'text-zinc-600'
                                      }`}
                                    >
                                      ({letter})
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <ReportRichText html={opt || '—'} />
                                    </div>
                                  </div>
                                  <span className="font-mono font-bold text-[9px] shrink-0 whitespace-nowrap">
                                    {pct}% ({count})
                                    {isAns ? ' ✓' : ''}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        /* Compact single-line poll bar when Options text is turned off */
                        <div className="mt-2 grid grid-cols-4 gap-1.5 text-[9px] font-mono">
                          {OPTION_LETTERS.map((letter) => {
                            const count = q.optionCounts[letter] || 0;
                            const pct =
                              q.totalAttended > 0 ? Math.round((count / q.totalAttended) * 100) : 0;
                            const isAns = showAnswers && letter === q.correctAnswer;
                            const isTrap = !isAns && q.topTrapOption === letter && q.topTrapPct >= 20;
                            return (
                              <div
                                key={letter}
                                className={`px-2 py-1 rounded border flex items-center justify-between ${
                                  isAns
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-black'
                                    : isTrap
                                    ? 'bg-amber-50 border-amber-300 text-amber-900 font-bold'
                                    : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                                }`}
                              >
                                <span>{letter}{isAns ? ' ✓' : ''}</span>
                                <span>{pct}% ({count})</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Optional Teacher Notes Writing Lines */}
                      {showNotesLines && (
                        <div className="mt-2 pt-1.5 border-t border-dashed border-zinc-300 space-y-3">
                          <p className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-400">
                            Teacher Notes / Shortcut
                          </p>
                          <div className="border-b border-zinc-200 h-2" />
                          <div className="border-b border-zinc-200 h-2" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Footer */}
            <div className="mt-4 pt-2 border-t border-zinc-200 flex items-center justify-between text-[8.5px] text-zinc-400">
              <span>New Career Point · Merit Portal — Strictly for faculty review</span>
              <span>{generatedOn} · {reportQuestions.length} question(s)</span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
