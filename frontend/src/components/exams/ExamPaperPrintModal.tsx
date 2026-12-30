import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReactToPrint } from 'react-to-print';
import 'katex/dist/katex.min.css';
import 'react-quill-new/dist/quill.snow.css';
import { renderRichMathHtml } from '../../lib/renderRichMath';
import {
  X,
  Printer,
  CheckCircle2,
  Columns2,
  Rows3,
  FileText,
  KeyRound,
  EyeOff,
} from 'lucide-react';

export interface PrintableQuestion {
  _id: string;
  text: string;
  diagramUrl?: string;
  diagramUrls?: string[];
  options: string[];
  correctAnswer: string;
  marks: number;
  negativeMarks: number;
  difficulty?: string;
}

export interface PrintableSection {
  subject: string;
  status?: string;
  defaultMarks?: number;
  defaultNegativeMarks?: number;
  questions: PrintableQuestion[];
}

export interface PrintableExam {
  _id: string;
  title: string;
  className: string;
  group: string;
  status: string;
  duration: number;
  scheduledAt?: string;
  defaultMarks?: number;
  defaultNegativeMarks?: number;
  sections: PrintableSection[];
}

type AnswerMode = 'INLINE_AND_KEY' | 'KEY_ONLY' | 'NO_ANSWERS';

export interface QuestionPrintStat {
  totalAttended: number;
  accuracyPct: number;
  attemptRatePct: number;
  skippedCount: number;
  topTrapOption: 'A' | 'B' | 'C' | 'D' | null;
  topTrapPct: number;
}

interface ExamPaperPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: PrintableExam | null;
  questionStats?: Record<string, QuestionPrintStat>;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

const SUBJECT_LABELS: Record<string, string> = {
  PHYSICS: 'Physics',
  CHEMISTRY: 'Chemistry',
  MATHS: 'Mathematics',
  BIOLOGY: 'Biology',
};

const PrintRichText: React.FC<{ html: string; className?: string }> = React.memo(
  ({ html, className = '' }) => {
    const processed = useMemo(() => renderRichMathHtml(html), [html]);
    return (
      <div
        className={`ql-editor print-rich-text ${className}`}
        style={{ padding: 0, minHeight: 'auto' }}
        dangerouslySetInnerHTML={{ __html: processed }}
      />
    );
  }
);

export function ExamPaperPrintModal({
  isOpen,
  onClose,
  exam,
  questionStats,
}: ExamPaperPrintModalProps) {
  const [answerMode, setAnswerMode] = useState<AnswerMode>('INLINE_AND_KEY');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [columns, setColumns] = useState<1 | 2>(1);
  const [showMarks, setShowMarks] = useState(true);
  const [separateSubjectPages, setSeparateSubjectPages] = useState(true);
  const [showClassStats, setShowClassStats] = useState(false);
  const [onlyMissed, setOnlyMissed] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const sanitizedTitle = useMemo(() => {
    if (!exam) return 'Exam_Paper';
    const base = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    const suffix =
      answerMode === 'NO_ANSWERS'
        ? 'Question_Paper'
        : answerMode === 'KEY_ONLY'
        ? 'Paper_With_Answer_Key'
        : 'Paper_With_Answers';
    return `${base}_${suffix}`;
  }, [exam, answerMode]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: sanitizedTitle,
  });

  if (!isOpen || !exam) return null;

  const visibleSections = exam.sections.filter(
    (s) =>
      s.questions.length > 0 &&
      (selectedSubject === 'ALL' || s.subject === selectedSubject)
  );

  const totalQuestions = visibleSections.reduce(
    (sum, sec) => sum + sec.questions.length,
    0
  );
  const totalMarks = visibleSections.reduce(
    (sum, sec) => sum + sec.questions.reduce((qSum, q) => qSum + (q.marks ?? 4), 0),
    0
  );

  const showInlineAnswers = answerMode === 'INLINE_AND_KEY';
  const showAnswerKey = answerMode === 'INLINE_AND_KEY' || answerMode === 'KEY_ONLY';

  // Compute global question numbering across sections (preserving original Q# when filtering Doubt Sheet)
  let runningQuestionNo = 0;
  const sectionsWithNumbers = visibleSections
    .map((sec) => {
      const startNo = runningQuestionNo + 1;
      const numberedQuestions = sec.questions
        .map((q) => {
          runningQuestionNo += 1;
          return { ...q, qNo: runningQuestionNo, stat: questionStats?.[q._id] };
        })
        .filter((q) => {
          if (!onlyMissed || !questionStats) return true;
          return q.stat && q.stat.totalAttended > 0 && q.stat.accuracyPct < 50;
        });
      return {
        ...sec,
        startNo,
        endNo: runningQuestionNo,
        sectionMarks: numberedQuestions.reduce((s, q) => s + (q.marks ?? 4), 0),
        questions: numberedQuestions,
      };
    })
    .filter((sec) => sec.questions.length > 0);

  return createPortal(
    <div className="fixed inset-0 z-[1200] flex flex-col bg-black/60 backdrop-blur-xs">
      {/* Top Toolbar */}
      <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <FileText size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-gray-900 truncate">
              Download / Print Exam Paper
            </h2>
            <p className="text-xs text-gray-500 truncate">
              {exam.title} · {totalQuestions} Questions · {totalMarks} Marks
            </p>
          </div>
        </div>

        {/* Options Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Answer Mode Selector */}
          <div className="flex items-center bg-gray-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setAnswerMode('INLINE_AND_KEY')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                answerMode === 'INLINE_AND_KEY'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <CheckCircle2 size={13} />
              With Answers
            </button>
            <button
              type="button"
              onClick={() => setAnswerMode('KEY_ONLY')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                answerMode === 'KEY_ONLY'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <KeyRound size={13} />
              Answer Key at End
            </button>
            <button
              type="button"
              onClick={() => setAnswerMode('NO_ANSWERS')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                answerMode === 'NO_ANSWERS'
                  ? 'bg-gray-900 text-white shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <EyeOff size={13} />
              Questions Only
            </button>
          </div>

          {/* Subject Filter */}
          {exam.sections.filter((s) => s.questions.length > 0).length > 1 && (
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="ALL">All Subjects</option>
              {exam.sections
                .filter((s) => s.questions.length > 0)
                .map((s) => (
                  <option key={s.subject} value={s.subject}>
                    {SUBJECT_LABELS[s.subject] || s.subject} ({s.questions.length})
                  </option>
                ))}
            </select>
          )}

          {/* Column Layout Toggle */}
          <div className="flex items-center bg-gray-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setColumns(1)}
              title="Single column layout"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                columns === 1
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <Rows3 size={13} /> 1 Col
            </button>
            <button
              type="button"
              onClick={() => setColumns(2)}
              title="Two column compact layout"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                columns === 2
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <Columns2 size={13} /> 2 Col
            </button>
          </div>

          {/* Marks Toggle */}
          <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 bg-gray-50 border border-gray-200 px-2.5 h-9 rounded-xl cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showMarks}
              onChange={(e) => setShowMarks(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-0"
            />
            Marks
          </label>

          {/* Optional Teacher Doubt Sheet Toggles (only when teacher/admin stats are passed) */}
          {questionStats && Object.keys(questionStats).length > 0 && (
            <>
              <label
                title="Print class accuracy, attempt rate & top wrong option next to each question"
                className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 h-9 rounded-xl cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={showClassStats}
                  onChange={(e) => setShowClassStats(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-0"
                />
                Class Stats
              </label>
              <label
                title="Print only questions where fewer than 50% of students answered correctly"
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 h-9 rounded-xl cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={onlyMissed}
                  onChange={(e) => setOnlyMissed(e.target.checked)}
                  className="rounded text-amber-600 focus:ring-0"
                />
                Only &lt;50% Right
              </label>
            </>
          )}

          {/* Separate Subject Pages Toggle (shown when All Subjects has >1 section) */}
          {selectedSubject === 'ALL' &&
            exam.sections.filter((s) => s.questions.length > 0).length > 1 && (
              <label
                title="Start each subject on a new page when printing all subjects"
                className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 bg-gray-50 border border-gray-200 px-2.5 h-9 rounded-xl cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={separateSubjectPages}
                  onChange={(e) => setSeparateSubjectPages(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-0"
                />
                Separate Subject Pages
              </label>
            )}
        </div>

        {/* Primary Download / Close */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handlePrint()}
            disabled={totalQuestions === 0}
            className="flex items-center gap-2 bg-gray-900 hover:bg-black text-white px-4 h-9 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer disabled:opacity-40"
          >
            <Printer size={14} />
            Download PDF / Print
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Preview Canvas */}
      <div className="flex-1 overflow-y-auto bg-gray-200/80 p-4 sm:p-8">
        <div className="max-w-[210mm] mx-auto bg-white shadow-xl rounded-sm overflow-hidden">
          <div ref={printRef} className="exam-print-sheet print-paper">
            <style>{`
              @page {
                size: A4 portrait;
                margin: 12mm 13mm 14mm 13mm;
              }
              .exam-print-sheet {
                font-family: "Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif;
                color: #111827;
                background: #ffffff;
                padding: 12mm 13mm;
                font-size: 11.5px;
                line-height: 1.45;
              }
              @media print {
                .exam-print-sheet {
                  padding: 0 !important;
                }
                .screen-only-divider {
                  display: none !important;
                }
                * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
              .exam-header {
                border-bottom: 2px solid #111827;
                padding-bottom: 10px;
                margin-bottom: 14px;
              }
              .section-banner {
                break-after: avoid;
                page-break-after: avoid;
              }
              .question-card {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              .questions-two-col {
                column-count: 2;
                column-gap: 16px;
              }
              .questions-two-col .question-card {
                display: inline-block;
                width: 100%;
                margin-bottom: 10px;
              }
              .print-rich-text p {
                margin: 0 0 3px 0;
              }
              .print-rich-text p:last-child {
                margin-bottom: 0;
              }
              .print-rich-text img {
                max-height: 180px;
                max-width: 100%;
                object-fit: contain;
                margin: 6px 0;
                border-radius: 4px;
              }
              .answer-key-section {
                break-inside: avoid;
                page-break-inside: avoid;
              }
              .subject-page-break {
                break-before: page;
                page-break-before: always;
              }
            `}</style>

            {/* Institute & Exam Header */}
            <div className="exam-header">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-700">
                    New Career Point · Merit Portal
                  </p>
                  <h1 className="text-xl font-black text-gray-900 tracking-tight mt-0.5">
                    {exam.title}
                  </h1>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                      answerMode === 'NO_ANSWERS'
                        ? 'bg-gray-100 text-gray-700 border-gray-300'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    }`}
                  >
                    {answerMode === 'INLINE_AND_KEY'
                      ? 'Teacher Copy · With Answers'
                      : answerMode === 'KEY_ONLY'
                      ? 'Question Paper + Answer Key'
                      : 'Question Paper'}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 pt-2 border-t border-gray-200 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-semibold text-gray-600">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Class: <strong className="text-gray-900">{exam.className}</strong>
                  </span>
                  <span>
                    Group: <strong className="text-gray-900">{exam.group}</strong>
                  </span>
                  <span>
                    Duration: <strong className="text-gray-900">{exam.duration} mins</strong>
                  </span>
                  {exam.scheduledAt && (
                    <span>
                      Date:{' '}
                      <strong className="text-gray-900">
                        {new Date(exam.scheduledAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </strong>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span>
                    Questions: <strong className="text-gray-900">{totalQuestions}</strong>
                  </span>
                  <span>
                    Max Marks: <strong className="text-gray-900">{totalMarks}</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Sections & Questions */}
            {sectionsWithNumbers.length === 0 ? (
              <div className="py-12 text-center text-gray-400 text-sm">
                No questions available for the selected filter.
              </div>
            ) : (
              <div className="space-y-6">
                {sectionsWithNumbers.map((section, sectionIdx) => {
                  const shouldBreakBefore =
                    selectedSubject === 'ALL' &&
                    separateSubjectPages &&
                    sectionIdx > 0;
                  const sectionLetter = String.fromCharCode(65 + sectionIdx);
                  const subjectName =
                    SUBJECT_LABELS[section.subject] || section.subject;

                  return (
                    <div
                      key={section.subject}
                      className={shouldBreakBefore ? 'subject-page-break' : ''}
                    >
                      {/* Visual page-break indicator in screen preview only */}
                      {shouldBreakBefore && (
                        <div className="screen-only-divider print:hidden my-6 flex items-center gap-3">
                          <div className="flex-1 border-t-2 border-dashed border-indigo-200" />
                          <span className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-600 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-full">
                            New Page · Section {sectionLetter}: {subjectName}
                          </span>
                          <div className="flex-1 border-t-2 border-dashed border-indigo-200" />
                        </div>
                      )}

                      {/* Compact Exam Context Header on new subject pages */}
                      {shouldBreakBefore && (
                        <div className="flex items-center justify-between text-[10px] font-semibold text-gray-500 border-b border-gray-200 pb-1.5 mb-3">
                          <span>
                            <strong className="text-gray-800">{exam.title}</strong> · {exam.className} ({exam.group})
                          </span>
                          <span className="uppercase tracking-wider font-bold text-gray-700">
                            Section {sectionLetter} — {subjectName}
                          </span>
                        </div>
                      )}

                      {/* Subject Section Header */}
                      <div className="section-banner flex items-center justify-between bg-gray-100 border border-gray-300 rounded-lg px-3.5 py-2 mb-3">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-gray-900">
                          {selectedSubject === 'ALL'
                            ? `Section ${sectionLetter}: ${subjectName}`
                            : subjectName}
                        </span>
                        <span className="text-[11px] font-bold text-gray-600">
                          Q{section.startNo}–Q{section.endNo} · {section.questions.length} Questions ·{' '}
                          {section.sectionMarks} Marks
                        </span>
                      </div>

                      {/* Questions */}
                      <div
                        className={
                          columns === 2 ? 'questions-two-col' : 'space-y-3.5'
                        }
                      >
                        {section.questions.map((q) => {
                          const diagrams = Array.from(
                            new Set([
                              ...(q.diagramUrl ? [q.diagramUrl] : []),
                              ...(q.diagramUrls || []),
                            ])
                          ).filter(Boolean);

                          return (
                            <div
                              key={q._id}
                              className="question-card border border-gray-200 rounded-lg p-3 bg-white"
                            >
                              {/* Question Stem */}
                              <div className="flex items-start gap-2">
                                <span className="font-extrabold text-gray-900 text-xs shrink-0 mt-0.5">
                                  Q{q.qNo}.
                                </span>
                                <div className="flex-1 min-w-0 text-gray-900 font-medium text-[11.5px]">
                                  <PrintRichText html={q.text} />
                                </div>
                                {showMarks && (
                                  <span className="text-[10px] font-bold text-gray-500 bg-gray-50 border border-gray-200 px-1.5 py-0.5 rounded shrink-0">
                                    +{q.marks}/−{q.negativeMarks}
                                  </span>
                                )}
                              </div>

                              {/* Optional Teacher Class Analytics Badge */}
                              {showClassStats && q.stat && q.stat.totalAttended > 0 && (
                                <div className="mt-1.5 pl-5 flex flex-wrap items-center gap-1.5 text-[9.5px] font-bold">
                                  <span
                                    className={`px-1.5 py-0.5 rounded border ${
                                      q.stat.accuracyPct < 40
                                        ? 'bg-red-50 text-red-700 border-red-200'
                                        : q.stat.accuracyPct <= 70
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}
                                  >
                                    {q.stat.accuracyPct}% Right
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded border bg-gray-50 text-gray-600 border-gray-200">
                                    {q.stat.attemptRatePct}% Attempted · {q.stat.skippedCount} Skipped
                                  </span>
                                  {q.stat.topTrapOption && q.stat.topTrapPct >= 20 && (
                                    <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200">
                                      Top Trap: ({q.stat.topTrapOption}) {q.stat.topTrapPct}%
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Attached Diagrams */}
                              {diagrams.length > 0 && (
                                <div className="mt-2 pl-5 flex flex-wrap gap-2">
                                  {diagrams.map((url, idx) => (
                                    <img
                                      key={idx}
                                      src={url}
                                      alt={`Q${q.qNo} diagram ${idx + 1}`}
                                      className="max-h-40 max-w-full object-contain rounded border border-gray-200 bg-white"
                                    />
                                  ))}
                                </div>
                              )}

                              {/* 4 Options */}
                              <div
                                className={`mt-2.5 pl-5 grid gap-1.5 ${
                                  columns === 2 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                                }`}
                              >
                                {q.options.map((opt, oi) => {
                                  const letter = OPTION_LETTERS[oi];
                                  const isCorrect =
                                    showInlineAnswers && letter === q.correctAnswer;

                                  return (
                                    <div
                                      key={oi}
                                      className={`flex items-start gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] ${
                                        isCorrect
                                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold'
                                          : 'bg-gray-50/50 border-gray-200 text-gray-800'
                                      }`}
                                    >
                                      <span
                                        className={`font-extrabold shrink-0 mt-0.5 ${
                                          isCorrect ? 'text-emerald-700' : 'text-gray-500'
                                        }`}
                                      >
                                        ({letter})
                                      </span>
                                      <div className="flex-1 min-w-0">
                                        <PrintRichText html={opt} />
                                      </div>
                                      {isCorrect && (
                                        <span className="text-[9px] font-extrabold text-emerald-700 bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 rounded shrink-0 uppercase">
                                          ✓ Ans
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Answer Key Summary Table */}
            {showAnswerKey && sectionsWithNumbers.length > 0 && (
              <div
                className={`answer-key-section mt-7 pt-5 border-t-2 border-gray-900 ${
                  selectedSubject === 'ALL' && separateSubjectPages && sectionsWithNumbers.length > 1
                    ? 'subject-page-break'
                    : ''
                }`}
              >
                {selectedSubject === 'ALL' && separateSubjectPages && sectionsWithNumbers.length > 1 && (
                  <div className="screen-only-divider print:hidden mb-5 flex items-center gap-3">
                    <div className="flex-1 border-t-2 border-dashed border-emerald-200" />
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                      New Page · Answer Key
                    </span>
                    <div className="flex-1 border-t-2 border-dashed border-emerald-200" />
                  </div>
                )}
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-black uppercase tracking-wider text-gray-900">
                    Answer Key
                  </h2>
                  <span className="text-[10px] font-bold text-gray-500 uppercase">
                    {exam.title} · {totalQuestions} Questions
                  </span>
                </div>

                <div className="space-y-4">
                  {sectionsWithNumbers.map((section) => (
                    <div key={`key-${section.subject}`}>
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        {SUBJECT_LABELS[section.subject] || section.subject} (Q
                        {section.startNo}–Q{section.endNo})
                      </p>
                      <div className="grid grid-cols-5 sm:grid-cols-10 gap-1">
                        {section.questions.map((q) => (
                          <div
                            key={`ans-${q._id}`}
                            className="flex items-center justify-between px-2 py-1 rounded border border-gray-200 bg-gray-50 text-[10.5px] font-mono"
                          >
                            <span className="text-gray-500 font-semibold">
                              {q.qNo}.
                            </span>
                            <span className="font-black text-emerald-700">
                              {q.correctAnswer}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
