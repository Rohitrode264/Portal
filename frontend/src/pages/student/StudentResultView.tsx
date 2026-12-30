/* eslint-disable */
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Loader2,
  ArrowLeft,
  Trophy,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Atom,
  FlaskConical,
  Calculator,
  Leaf,
  X,
  TrendingUp,
  Award,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { RichTextDisplay } from '../../components/RichTextDisplay';
import { Badge } from '../../components/ui/Badge';

type DetailedQuestion = {
  _id: string;
  subject: string;
  text: string;
  options: string[];
  correctAnswer: string;
  selectedOption: string | null;
  marksAwarded: number;
  maxMarks: number;
  difficulty: string;
  diagramUrl?: string;
  diagramUrls?: string[];
};

type StatePrediction = {
  calculationMode: 'EXACT_SESSION' | 'HISTORICAL_ESTIMATE' | 'INSUFFICIENT_DATA';
  isOfficialPercentile: boolean;
  officialPercentile: number | null;
  subjectPercentiles?: Record<string, number> | null;
  scaledTo200Score: number | null;
  estimatedPercentileMin: number | null;
  estimatedPercentileMax: number | null;
  estimatedPercentileMid: number | null;
  sourceSpread: number | null;
  estimatedMeritNoMin: number | null;
  estimatedMeritNoMax: number | null;
  meritReferenceYear: number | null;
  meritEligiblePoolSize: number | null;
  meritTieNote?: string;
  meritDisclaimer: string;
  referenceYear: number | null;
  referenceDatasetVersions: string[];
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
  confidenceScore: number;
  sourceBreakdown: Array<{
    datasetId: string;
    version: string;
    sourceName: string;
    sourceUrl: string;
    examYear: number;
    percentileMin: number;
    percentileMax: number;
    confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  }>;
  explanation: string;
  warnings: string[];
};

type ResultData = {
  exam: {
    _id: string;
    title: string;
    className: string;
    group: string;
    duration: number;
    scheduledAt: string;
    maxMarks: number;
    publishMode?: 'FULL' | 'SCORE_ONLY';
  };
  summary: {
    status: string;
    totalScore: number;
    maxMarks: number;
    percentage: number;
    rank: number;
    totalAttended: number;
    percentile: number;
    correctCount: number;
    wrongCount: number;
    unattemptedCount: number;
    subjectScores: Record<
      string,
      { score: number; correct: number; wrong: number; unattempted: number; maxMarks: number }
    >;
  };
  statePrediction?: StatePrediction | null;
  questions: DetailedQuestion[];
};

const SUBJECT_ICON: Record<string, ReactNode> = {
  PHYSICS: <Atom size={16} />,
  CHEMISTRY: <FlaskConical size={16} />,
  MATHS: <Calculator size={16} />,
  BIOLOGY: <Leaf size={16} />,
};

const SUBJECT_NAME: Record<string, string> = {
  PHYSICS: 'Physics',
  CHEMISTRY: 'Chemistry',
  MATHS: 'Maths',
  BIOLOGY: 'Biology',
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function cleanClassLabel(raw: string): string {
  return (raw || '')
    .replace(/\bnull\b/gi, '')
    .replace(/\bundefined\b/gi, '')
    .replace(/\s*-\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const StudentResultView = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<ResultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedImage, setExpandedImage] = useState<string | null>(null);
  const [filterSubj, setFilterSubj] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'CORRECT' | 'WRONG' | 'UNATTEMPTED'>('ALL');
  const [showDetails, setShowDetails] = useState(false);

  const fetchResult = async () => {
    try {
      const res = await api.get(`/student/exams/${id}/result`);
      setData(res.data);
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to load test result');
      navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchResult();
  }, [id]);

  if (loading || !data) {
    return (
      <DashboardLayout>
        <div className="flex flex-col items-center justify-center py-24 gap-3">
          <Loader2 className="animate-spin text-on-surface-variant" size={28} />
          <span className="text-sm font-medium text-on-surface-variant">Loading your result…</span>
        </div>
      </DashboardLayout>
    );
  }

  const { exam, summary, statePrediction, questions } = data;
  const subjects = Object.keys(summary.subjectScores);
  const formattedClass = cleanClassLabel(exam.className);

  const filteredQuestions = questions.filter((q) => {
    if (filterSubj !== 'ALL' && q.subject !== filterSubj) return false;
    if (filterStatus === 'CORRECT' && q.selectedOption !== q.correctAnswer) return false;
    if (filterStatus === 'WRONG' && (q.selectedOption === null || q.selectedOption === q.correctAnswer))
      return false;
    if (filterStatus === 'UNATTEMPTED' && q.selectedOption !== null) return false;
    return true;
  });

  const hasValidPrediction =
    statePrediction && statePrediction.calculationMode !== 'INSUFFICIENT_DATA';

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
        {/* ── Top Navigation ─────────────────────────────────────────── */}
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            aria-label="Back to dashboard"
            className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant hover:bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-[20px] sm:text-[24px] font-bold tracking-tight text-on-surface leading-tight truncate">
                {exam.title}
              </h1>
              <Badge variant="green" size="sm" dot>
                Result Out
              </Badge>
            </div>
            <p className="text-[12.5px] text-on-surface-variant mt-1">
              {exam.group}
              {formattedClass ? ` · ${formattedClass}` : ''}
            </p>
          </div>
        </div>

        {/* ── Score Overview Card ────────────────────────────────────── */}
        <section className="card p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Your Score */}
            <div className="lg:col-span-4 lg:pr-6 lg:border-r border-outline-variant/65">
              <span className="text-[12px] font-semibold text-on-surface-variant">
                Your Score
              </span>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                <span className="text-4xl font-extrabold text-on-surface font-mono tabular-nums leading-none">
                  {summary.totalScore}
                </span>
                <span className="text-sm font-semibold text-on-surface-variant font-mono tabular-nums">
                  out of {summary.maxMarks}
                </span>
              </div>
              <div className="mt-2.5">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container text-[11.5px] font-bold tabular-nums">
                  {summary.percentage}% score
                </span>
              </div>
            </div>

            {/* Your Class Rank */}
            <div className="lg:col-span-4 pt-4 lg:pt-0 lg:px-2 lg:border-r border-outline-variant/65 border-t lg:border-t-0">
              <span className="text-[12px] font-semibold text-on-surface-variant">
                Class Rank
              </span>
              <div className="flex items-baseline gap-2 mt-1.5">
                <span className="text-3xl font-extrabold text-on-surface font-mono tabular-nums leading-none">
                  #{summary.rank}
                </span>
                <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                  out of {summary.totalAttended} {summary.totalAttended === 1 ? 'student' : 'students'}
                </span>
              </div>
              <div className="mt-3 inline-flex items-center gap-1.5 bg-surface-container text-on-surface border border-outline-variant/75 px-3 py-1 rounded-full text-xs font-semibold tabular-nums">
                <Trophy size={13} className="text-amber-500 shrink-0" />
                <span>Class Percentile: {summary.percentile.toFixed(1)}%</span>
              </div>
            </div>

            {/* Answers Summary */}
            <div className="lg:col-span-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-outline-variant/65">
              <span className="text-[12px] font-semibold text-on-surface-variant block mb-2.5">
                Answers Summary
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl p-3 text-center bg-tertiary-container/45 border border-emerald-500/35">
                  <div className="flex items-center justify-center gap-1 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                    <CheckCircle2 size={13} />
                    <span>Correct</span>
                  </div>
                  <p className="text-xl font-extrabold text-on-surface font-mono tabular-nums mt-1">
                    {summary.correctCount}
                  </p>
                </div>

                <div className="rounded-2xl p-3 text-center bg-error-container/45 border border-red-500/35">
                  <div className="flex items-center justify-center gap-1 text-error text-[11px] font-bold">
                    <XCircle size={13} />
                    <span>Wrong</span>
                  </div>
                  <p className="text-xl font-extrabold text-on-surface font-mono tabular-nums mt-1">
                    {summary.wrongCount}
                  </p>
                </div>

                <div className="rounded-2xl p-3 text-center bg-surface-container-low border border-outline-variant/75">
                  <div className="flex items-center justify-center gap-1 text-on-surface-variant text-[11px] font-bold">
                    <HelpCircle size={13} />
                    <span>Skipped</span>
                  </div>
                  <p className="text-xl font-extrabold text-on-surface font-mono tabular-nums mt-1">
                    {summary.unattemptedCount}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Subject-wise Score ─────────────────────────────────────── */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {subjects.map((s) => {
            const sc = summary.subjectScores[s] || {
              score: 0,
              correct: 0,
              wrong: 0,
              unattempted: 0,
              maxMarks: 0,
            };
            const pct = sc.maxMarks > 0 ? Math.max(0, Math.min(100, (sc.score / sc.maxMarks) * 100)) : 0;

            return (
              <div key={s} className="card p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-[13.5px] font-bold text-on-surface">
                    <span className="w-8 h-8 rounded-xl bg-surface-container text-on-surface flex items-center justify-center shrink-0">
                      {SUBJECT_ICON[s]}
                    </span>
                    <span>{SUBJECT_NAME[s] || s}</span>
                  </div>
                  <span className="text-base font-extrabold font-mono text-on-surface tabular-nums">
                    {sc.score}{' '}
                    <span className="text-xs font-medium text-on-surface-variant">/ {sc.maxMarks}</span>
                  </span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-surface-container overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs font-medium tabular-nums pt-0.5">
                  <span className="text-emerald-600 dark:text-emerald-300">
                    {sc.correct} correct
                  </span>
                  <span className="text-error">{sc.wrong} wrong</span>
                  <span className="text-on-surface-variant">{sc.unattempted} skipped</span>
                </div>
              </div>
            );
          })}
        </section>

        {/* ── Simple MHT-CET Estimate Card ───────────────────────────── */}
        {hasValidPrediction && statePrediction && (
          <section className="card p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-primary text-on-primary px-3 py-1 rounded-full">
                    <TrendingUp size={13} />
                    {statePrediction.isOfficialPercentile
                      ? 'MHT-CET Percentile'
                      : 'Expected MHT-CET Standing'}
                  </span>
                </div>
                <p className="text-[13px] text-on-surface-variant mt-2">
                  {statePrediction.isOfficialPercentile
                    ? 'Your percentile calculated from this exam session.'
                    : 'Rough estimate of where this score would stand in the Maharashtra MHT-CET exam.'}
                </p>
              </div>

              {(statePrediction.explanation || statePrediction.sourceBreakdown.length > 0) && (
                <button
                  type="button"
                  onClick={() => setShowDetails((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                >
                  <span>{showDetails ? 'Hide details' : 'How is this estimated?'}</span>
                  {showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Expected Percentile */}
              <div className="rounded-2xl bg-surface-container-low/75 border border-outline-variant/75 p-4 sm:p-5">
                <span className="text-xs font-semibold text-on-surface-variant block">
                  {statePrediction.isOfficialPercentile
                    ? 'MHT-CET Percentile'
                    : 'Estimated MHT-CET Percentile'}
                </span>
                {statePrediction.isOfficialPercentile && statePrediction.officialPercentile !== null ? (
                  <div className="text-3xl font-extrabold text-on-surface font-mono tabular-nums mt-1.5">
                    {statePrediction.officialPercentile.toFixed(2)}%
                  </div>
                ) : (
                  <div className="text-2xl sm:text-3xl font-extrabold text-on-surface font-mono tabular-nums mt-1.5">
                    {statePrediction.estimatedPercentileMin?.toFixed(1)} –{' '}
                    {statePrediction.estimatedPercentileMax?.toFixed(1)}%
                  </div>
                )}
                <p className="text-xs text-on-surface-variant mt-1.5">
                  {statePrediction.isOfficialPercentile
                    ? 'Computed directly from session score distribution.'
                    : 'Based on previous MHT-CET exam cutoffs (for guidance only).'}
                </p>
              </div>

              {/* Expected State Rank */}
              <div className="rounded-2xl bg-surface-container-low/75 border border-outline-variant/75 p-4 sm:p-5">
                <span className="text-xs font-semibold text-on-surface-variant block">
                  Expected Maharashtra Rank
                </span>
                {statePrediction.estimatedMeritNoMin !== null &&
                statePrediction.estimatedMeritNoMax !== null ? (
                  <>
                    <div className="text-2xl sm:text-3xl font-extrabold text-on-surface font-mono tabular-nums mt-1.5 flex items-center gap-2">
                      <Award size={20} className="text-amber-500 shrink-0" />
                      <span>
                        {statePrediction.estimatedMeritNoMin.toLocaleString('en-IN')} –{' '}
                        {statePrediction.estimatedMeritNoMax.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant mt-1.5">
                      Approximate state rank range based on past CET merit lists.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-on-surface-variant mt-2">
                    State rank range is available for full PCM MHT-CET papers.
                  </p>
                )}
              </div>
            </div>

            {/* Optional Technical Breakdown (Hidden by default so page stays simple!) */}
            {showDetails && (
              <div className="space-y-3 pt-2 border-t border-outline-variant/60">
                <div className="rounded-2xl bg-surface-container-low/65 border border-outline-variant/60 p-4 text-xs text-on-surface-variant space-y-1.5 leading-relaxed">
                  {statePrediction.scaledTo200Score !== null && summary.maxMarks !== 200 && (
                    <p>
                      <span className="font-semibold text-on-surface">Scaled Score:</span>{' '}
                      {statePrediction.scaledTo200Score.toFixed(2)} / 200 MHT-CET equivalent
                    </p>
                  )}
                  <p>
                    <span className="font-semibold text-on-surface">Method:</span>{' '}
                    {statePrediction.explanation}
                  </p>
                  {statePrediction.meritDisclaimer && (
                    <p className="text-[11px] opacity-85">{statePrediction.meritDisclaimer}</p>
                  )}
                </div>

                {statePrediction.sourceBreakdown.length > 0 && (
                  <div className="table-shell">
                    <div className="overflow-x-auto">
                      <table className="data-table text-xs min-w-[460px]">
                        <thead>
                          <tr>
                            <th>Reference Year / Data</th>
                            <th>Year</th>
                            <th>Estimated Range</th>
                          </tr>
                        </thead>
                        <tbody>
                          {statePrediction.sourceBreakdown.map((src, i) => (
                            <tr key={i}>
                              <td className="font-semibold text-on-surface">{src.sourceName}</td>
                              <td className="font-mono text-on-surface-variant">{src.examYear}</td>
                              <td className="font-mono font-bold text-on-surface">
                                {src.percentileMin.toFixed(1)} – {src.percentileMax.toFixed(1)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Check Your Answers (Header & Simple Filters) ───────────── */}
        <section className="card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="text-[15px] font-bold text-on-surface">
              Check Your Answers
            </h2>
            <span className="text-xs text-on-surface-variant font-mono tabular-nums">
              Showing {filteredQuestions.length} of {questions.length}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-outline-variant/60">
            {/* Subject Filter */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setFilterSubj('ALL')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  filterSubj === 'ALL'
                    ? 'bg-primary text-on-primary shadow-2xs'
                    : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                }`}
              >
                All Subjects
              </button>
              {subjects.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilterSubj(s)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    filterSubj === s
                      ? 'bg-primary text-on-primary shadow-2xs'
                      : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                  }`}
                >
                  {SUBJECT_NAME[s] || s}
                </button>
              ))}
            </div>

            {/* Status Filter */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'CORRECT', label: 'Correct' },
                  { id: 'WRONG', label: 'Wrong' },
                  { id: 'UNATTEMPTED', label: 'Skipped' },
                ] as const
              ).map((st) => {
                const active = filterStatus === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setFilterStatus(st.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                      active
                        ? st.id === 'CORRECT'
                          ? 'bg-tertiary-container text-on-tertiary-container border-emerald-500/40'
                          : st.id === 'WRONG'
                          ? 'bg-error-container text-on-error-container border-red-500/40'
                          : 'bg-primary text-on-primary border-primary'
                        : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Question Cards List ────────────────────────────────────── */}
        <section className="space-y-4">
          {data.exam.publishMode === 'SCORE_ONLY' && data.questions.length === 0 ? (
            <div className="card p-10 text-center space-y-2">
              <h3 className="text-[15px] font-bold text-on-surface">Scores &amp; Rank Published</h3>
              <p className="text-sm text-on-surface-variant max-w-md mx-auto">
                The question paper and answer key are temporarily hidden until all batches complete this test.
              </p>
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="card p-12 text-center text-sm text-on-surface-variant">
              No questions match these filters.
            </div>
          ) : (
            filteredQuestions.map((q, idx) => {
              const isCorrect = q.selectedOption === q.correctAnswer;
              const isUnattempted = q.selectedOption === null;
              const isWrong = !isCorrect && !isUnattempted;

              return (
                <article
                  key={q._id}
                  className={`card p-5 sm:p-6 space-y-4 transition-all ${
                    isCorrect
                      ? 'border-emerald-500/35'
                      : isWrong
                      ? 'border-red-500/35'
                      : ''
                  }`}
                >
                  {/* Top Bar */}
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-outline-variant/60">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-extrabold bg-primary text-on-primary px-2.5 py-0.5 rounded-full tabular-nums">
                        Q{idx + 1}
                      </span>
                      <span className="text-xs font-semibold text-on-surface-variant bg-surface-container px-2.5 py-0.5 rounded-full">
                        {SUBJECT_NAME[q.subject] || q.subject}
                      </span>
                    </div>

                    <div className="shrink-0">
                      {isCorrect ? (
                        <Badge variant="green" size="sm">
                          +{q.marksAwarded} marks
                        </Badge>
                      ) : isWrong ? (
                        <Badge variant="red" size="sm">
                          {q.marksAwarded} marks
                        </Badge>
                      ) : (
                        <Badge variant="default" size="sm">
                          Skipped (0 marks)
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Question Text */}
                  <div className="text-[14.5px] sm:text-[15px] font-medium text-on-surface leading-relaxed overflow-hidden">
                    <RichTextDisplay html={q.text} />
                  </div>

                  {q.diagramUrl && !(q.diagramUrls && q.diagramUrls.includes(q.diagramUrl)) && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setExpandedImage(q.diagramUrl || null)}
                        className="rounded-2xl bg-white p-2 border border-outline-variant hover:border-outline transition-all cursor-pointer"
                      >
                        <img
                          src={q.diagramUrl}
                          alt="Question diagram"
                          className="max-h-48 object-contain rounded-lg"
                        />
                      </button>
                    </div>
                  )}
                  {q.diagramUrls && q.diagramUrls.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-3">
                      {q.diagramUrls.map((url) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => setExpandedImage(url)}
                          className="rounded-2xl bg-white p-2 border border-outline-variant hover:border-outline transition-all cursor-pointer"
                        >
                          <img
                            src={url}
                            alt="Question diagram"
                            className="max-h-48 object-contain rounded-lg"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Options Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt, oIdx) => {
                      const letter = OPTION_LETTERS[oIdx];
                      const isThisCorrect = letter === q.correctAnswer;
                      const isThisSelected = letter === q.selectedOption;

                      let optCls =
                        'bg-surface-container-low/65 border-outline-variant/65 text-on-surface-variant';
                      let badgeEl = null;

                      if (isThisCorrect && isThisSelected) {
                        optCls =
                          'bg-tertiary-container/50 border-emerald-500/55 text-on-surface font-semibold ring-1 ring-emerald-500/40';
                        badgeEl = (
                          <Badge variant="green" size="sm">
                            Your Answer ✓
                          </Badge>
                        );
                      } else if (isThisCorrect) {
                        optCls =
                          'bg-tertiary-container/40 border-emerald-500/40 text-on-surface font-semibold';
                        badgeEl = (
                          <Badge variant="green" size="sm">
                            Correct
                          </Badge>
                        );
                      } else if (isThisSelected) {
                        optCls =
                          'bg-error-container/50 border-red-500/55 text-on-surface font-semibold ring-1 ring-red-500/40';
                        badgeEl = (
                          <Badge variant="red" size="sm">
                            Your Answer ✗
                          </Badge>
                        );
                      }

                      return (
                        <div
                          key={letter}
                          className={`border rounded-2xl p-3.5 flex items-start justify-between gap-2 text-xs transition-all ${optCls}`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono font-bold text-[11px] shrink-0 mt-0.5 ${
                                isThisCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : isThisSelected
                                  ? 'bg-error text-on-error'
                                  : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
                              }`}
                            >
                              {letter}
                            </span>
                            <div className="leading-relaxed min-w-0 flex-1">
                              <RichTextDisplay html={opt || `Option ${letter}`} />
                            </div>
                          </div>
                          {badgeEl && <div className="shrink-0">{badgeEl}</div>}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>

      {expandedImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            onClick={() => setExpandedImage(null)}
          >
            <button
              type="button"
              aria-label="Close diagram preview"
              className="fixed top-4 right-4 text-white hover:text-zinc-200 p-2.5 bg-white/15 rounded-full cursor-pointer"
              onClick={() => setExpandedImage(null)}
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={expandedImage}
              alt="Expanded view"
              className="max-w-full max-h-[90vh] object-contain bg-white rounded-2xl shadow-2xl p-2"
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body
        )}
    </DashboardLayout>
  );
};
