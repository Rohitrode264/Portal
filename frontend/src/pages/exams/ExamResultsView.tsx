import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, Trophy, Users, Award, CheckCircle2, AlertCircle, Share2, EyeOff, Download, Printer, Presentation } from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ExamPaperPrintModal, type PrintableExam, type QuestionPrintStat } from '../../components/exams/ExamPaperPrintModal';
import { ClassroomDiscussionModal, type DiscussionAnalyticsData } from '../../components/exams/ClassroomDiscussionModal';

type RosterItem = {
  studentCpId: string;
  name: string;
  status: string;
  attended: boolean;
  totalScore: number;
  maxMarks: number;
  rank: number | null;
  percentile: number | null;
  estimatedCetPercentile?: {
    calculationMode: 'EXACT_SESSION' | 'HISTORICAL_ESTIMATE' | 'INSUFFICIENT_DATA';
    isOfficialPercentile: boolean;
    officialPercentile: number | null;
    min: number | null;
    max: number | null;
    mid: number | null;
    referenceYear: number | null;
    meritNoMin: number | null;
    meritNoMax: number | null;
  } | null;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  subjectScores: Record<string, { score: number; correct: number; wrong: number; unattempted: number }>;
  submittedAt?: string;
};

type ResultData = {
  exam: {
    _id: string;
    title: string;
    className: string;
    group: string;
    status: string;
    isResultPublished: boolean;
  publishMode?: 'FULL' | 'SCORE_ONLY';
    maxMarks: number;
  };
  summary: {
    totalStudents: number;
    totalAttended: number;
    averageScore: number;
    highestScore: number;
  };
  roster: RosterItem[];
};

function StatCard({ label, value, sub, icon, color }: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">{label}</span>
        <span className={color}>{icon}</span>
      </div>
      <p className="text-[24px] font-extrabold text-on-surface leading-none tabular-nums">
        {value}
        {sub && <span className="text-[13px] font-medium text-on-surface-variant ml-1.5">{sub}</span>}
      </p>
    </div>
  );
}

export function ExamResultsView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<ResultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [filterSubj, setFilterSubj] = useState<string>('ALL');
  const [filterSort, setFilterSort] = useState<string>('highest');
  const [filterAttendance, setFilterAttendance] = useState<string>('ALL');
  const [printExam, setPrintExam] = useState<PrintableExam | null>(null);
  const [loadingPaper, setLoadingPaper] = useState(false);
  const [discussionData, setDiscussionData] = useState<DiscussionAnalyticsData | null>(null);
  const [showDiscussion, setShowDiscussion] = useState(false);
  const [loadingDiscussion, setLoadingDiscussion] = useState(false);
  const { user } = useAuth();
  const canDiscuss = user?.role === 'ADMIN' || user?.role === 'TEACHER';

  const fetchDiscussionAnalytics = async (): Promise<DiscussionAnalyticsData | null> => {
    if (!canDiscuss || !id) return null;
    if (discussionData) return discussionData;
    const res = await api.get(`/exams/${id}/discussion-analytics`);
    setDiscussionData(res.data);
    return res.data;
  };

  const handleOpenDiscussion = async () => {
    if (!canDiscuss) return;
    if (discussionData) {
      setShowDiscussion(true);
      return;
    }
    setLoadingDiscussion(true);
    try {
      const payload = await fetchDiscussionAnalytics();
      if (payload) setShowDiscussion(true);
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to load classroom discussion analytics');
    } finally {
      setLoadingDiscussion(false);
    }
  };

  const handleOpenPrintPaper = async () => {
    if (printExam) return;
    setLoadingPaper(true);
    try {
      const [paperRes] = await Promise.all([
        api.get(`/exams/${id}`),
        canDiscuss && !discussionData
          ? fetchDiscussionAnalytics().catch(() => null)
          : Promise.resolve(null),
      ]);
      setPrintExam(paperRes.data.exam);
    } catch {
      toast.error('Failed to load exam paper');
    } finally {
      setLoadingPaper(false);
    }
  };

  const printQuestionStats = useMemo<Record<string, QuestionPrintStat> | undefined>(() => {
    if (!canDiscuss || !discussionData) return undefined;
    const map: Record<string, QuestionPrintStat> = {};
    discussionData.questions.forEach((q) => {
      map[q._id] = {
        totalAttended: q.totalAttended,
        accuracyPct: q.accuracyPct,
        attemptRatePct: q.attemptRatePct,
        skippedCount: q.skippedCount,
        topTrapOption: q.topTrapOption,
        topTrapPct: q.topTrapPct,
      };
    });
    return map;
  }, [canDiscuss, discussionData]);

  useEffect(() => { fetchResults(); }, [id]);

  const fetchResults = async () => {
    try {
      const res = await api.get(`/exams/${id}/results`);
      setData(res.data);
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to load exam results');
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePublish = async (modeOverride?: 'FULL' | 'SCORE_ONLY') => {
    if (!data) return;
    const nextState = modeOverride ? true : !data.exam.isResultPublished;
    const nextMode = modeOverride || data.exam.publishMode || 'FULL';
    const msg = nextState
      ? nextMode === 'SCORE_ONLY'
        ? 'Publish SCORES & RANKS ONLY? Students will NOT see the question paper or answer key (recommended for reused papers).'
        : 'Publish FULL results? Students will immediately see scores, ranks, questions, and answer keys.'
      : 'Unpublish results? Students will no longer see their scores.';
    if (!window.confirm(msg)) return;

    setPublishing(true);
    try {
      const res = await api.post(`/exams/${id}/publish-result`, {
        publish: nextState,
        publishMode: nextMode,
      });
      toast.success(res.data.message || 'Updated result publication status');
      setData({
        ...data,
        exam: {
          ...data.exam,
          isResultPublished: res.data.isResultPublished ?? nextState,
          publishMode: res.data.publishMode ?? nextMode,
        },
      });
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to update result publication');
    } finally {
      setPublishing(false);
    }
  };

  const handleDownloadExcel = () => {
    if (!data) return;
    const headers = ['Rank', 'Student Name', 'Student ID', 'Status', 'Total Score', 'Correct', 'Wrong', 'Unattempted', 'Institute %ile', 'Est. MHT-CET %ile', 'Est. State CAP Rank'];
    const subjects = ['PHYSICS', 'CHEMISTRY', data.exam.group === 'PCM' ? 'MATHS' : 'BIOLOGY'];
    subjects.forEach(s => {
      headers.push(`${s} Score`, `${s} Correct`, `${s} Wrong`, `${s} Unattempted`);
    });

    const rows = processedRoster.map(r => {
      const estCet = r.estimatedCetPercentile;
      const estCetText =
        !r.attended || !estCet
          ? 'N/A'
          : estCet.isOfficialPercentile && estCet.officialPercentile !== null
          ? `${estCet.officialPercentile.toFixed(7)}%`
          : estCet.min !== null && estCet.max !== null
          ? `${estCet.min.toFixed(2)}–${estCet.max.toFixed(2)}%`
          : 'N/A';
      const estCapText =
        !r.attended || !estCet || estCet.meritNoMin === null || estCet.meritNoMax === null
          ? 'N/A'
          : `${estCet.meritNoMin}–${estCet.meritNoMax}`;

      const row = [
        r.attended && r.rank ? r.rank : 'N/A',
        r.name,
        r.studentCpId,
        r.attended ? 'Present' : 'Absent',
        r.attended ? r.totalScore : 0,
        r.attended ? r.correctCount : 0,
        r.attended ? r.wrongCount : 0,
        r.attended ? r.unattemptedCount : 0,
        r.attended && r.percentile !== null ? r.percentile : 'N/A',
        estCetText,
        estCapText,
      ];
      subjects.forEach(s => {
        const sData = r.subjectScores[s];
        if (sData) {
          row.push(sData.score, sData.correct, sData.wrong, sData.unattempted);
        } else {
          row.push(0, 0, 0, 0);
        }
      });
      return row;
    });

    const wsData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    
    // Auto-adjust column widths based on headers
    ws['!cols'] = headers.map(h => ({ wch: Math.max(h.length, 10) }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Results");
    
    // Ensure filename is safe
    const safeTitle = data.exam.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    XLSX.writeFile(wb, `${safeTitle}_results.xlsx`);
  };

  if (loading || !data) {
    return <DashboardLayout><LoadingSpinner fullPage /></DashboardLayout>;
  }

  const { exam, summary, roster } = data;
  const subjects = ['PHYSICS', 'CHEMISTRY', exam.group === 'PCM' ? 'MATHS' : 'BIOLOGY'];

  const processedRoster = [...roster].filter(r => {
    if (filterAttendance === 'PRESENT') return r.attended;
    if (filterAttendance === 'ABSENT') return !r.attended;
    return true;
  }).sort((a, b) => {
    if (filterSort === 'highest') return b.totalScore - a.totalScore;
    if (filterSort === 'lowest') return a.totalScore - b.totalScore;
    if (filterSort === 'name') return a.name.localeCompare(b.name);
    return 0;
  });

  return (
    <DashboardLayout>
      <div className="space-y-5 max-w-6xl">

        {/* Header */}
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="flex items-start gap-3">
            <button
              onClick={() => navigate(-1)}
              className="mt-0.5 p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-[20px] font-bold text-gray-900 tracking-tight leading-none">
                  {exam.title}
                </h1>
                <Badge variant="purple" size="sm">{exam.group}</Badge>
              </div>
              <p className="text-[13px] text-gray-400 mt-1.5">{exam.className} · Results</p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {canDiscuss && (
              <Button
                variant="primary"
                size="md"
                leftIcon={<Presentation size={14} />}
                onClick={handleOpenDiscussion}
                disabled={loadingDiscussion}
              >
                {loadingDiscussion ? 'Loading...' : 'Discuss in Class'}
              </Button>
            )}
            <Button
              variant="outline"
              size="md"
              leftIcon={<Printer size={14} />}
              onClick={handleOpenPrintPaper}
              disabled={loadingPaper}
            >
              {loadingPaper ? 'Loading...' : 'Paper + Answers'}
            </Button>
            <Button
              variant="outline"
              size="md"
              leftIcon={<Download size={14} />}
              onClick={handleDownloadExcel}
            >
              Export Excel
            </Button>
            {user?.role === 'ADMIN' && (
              <>
                <Button
                  variant="outline"
                  size="md"
                  isLoading={publishing}
                  onClick={() => handleTogglePublish('SCORE_ONLY')}
                  title="Publish only score & rank while hiding questions and answer keys"
                >
                  {exam.isResultPublished && exam.publishMode === 'SCORE_ONLY'
                    ? 'Scores Only (Active)'
                    : 'Publish Scores Only'}
                </Button>
                <Button
                  variant={exam.isResultPublished && exam.publishMode !== 'SCORE_ONLY' ? 'outline' : 'success'}
                  size="md"
                  isLoading={publishing}
                  leftIcon={exam.isResultPublished && exam.publishMode !== 'SCORE_ONLY' ? <EyeOff size={14} /> : <Share2 size={14} />}
                  onClick={() =>
                    exam.isResultPublished && exam.publishMode !== 'SCORE_ONLY'
                      ? handleTogglePublish()
                      : handleTogglePublish('FULL')
                  }
                >
                  {exam.isResultPublished && exam.publishMode !== 'SCORE_ONLY'
                    ? 'Unpublish Results'
                    : 'Publish Full Results'}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard
            label="Attendance"
            value={summary.totalAttended}
            sub={`/ ${summary.totalStudents}`}
            icon={<Users size={15} />}
            color="text-blue-500"
          />
          <StatCard
            label="Highest Score"
            value={summary.highestScore}
            sub={`/ ${exam.maxMarks}`}
            icon={<Trophy size={15} />}
            color="text-amber-500"
          />
          <StatCard
            label="Class Average"
            value={summary.averageScore}
            sub="marks"
            icon={<Award size={15} />}
            color="text-purple-500"
          />
          <StatCard
            label="Publication"
            value={exam.isResultPublished ? 'Published' : 'Hidden'}
            icon={exam.isResultPublished ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            color={exam.isResultPublished ? 'text-emerald-500' : 'text-amber-500'}
          />
        </div>

        {/* Action Bar (Filters & Sorting) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-surface-container border border-outline-variant/60">
            <button
              type="button"
              onClick={() => setFilterSubj('ALL')}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                filterSubj === 'ALL'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Overall
            </button>
            {subjects.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => setFilterSubj(s)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                  filterSubj === s
                    ? 'bg-primary text-on-primary shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={filterAttendance}
              onChange={e => setFilterAttendance(e.target.value)}
              className="form-select !min-h-[38px] !w-auto !py-1.5 !pr-9 !rounded-full text-[12.5px] font-semibold"
            >
              <option value="ALL">All Students</option>
              <option value="PRESENT">Present Only</option>
              <option value="ABSENT">Absent Only</option>
            </select>
            <select
              value={filterSort}
              onChange={e => setFilterSort(e.target.value)}
              className="form-select !min-h-[38px] !w-auto !py-1.5 !pr-9 !rounded-full text-[12.5px] font-semibold"
            >
              <option value="highest">Sort: Highest Marks</option>
              <option value="lowest">Sort: Lowest Marks</option>
              <option value="name">Sort: Name (A-Z)</option>
            </select>
          </div>
        </div>

        {/* Results Table */}
        <div className="table-shell">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="text-center w-14">Rank</th>
                  <th>Student</th>
                  <th>Status</th>
                  <th className="text-right">
                    {filterSubj === 'ALL' ? 'Score' : `${filterSubj.charAt(0) + filterSubj.slice(1).toLowerCase()}`}
                  </th>
                  {filterSubj === 'ALL' && (
                    <>
                      <th className="text-right">Inst. %ile</th>
                      <th className="text-right">Est. MHT-CET %ile</th>
                    </>
                  )}
                  <th className="text-center">✓ / ✗ / —</th>
                </tr>
              </thead>
              <tbody>
                {processedRoster.map((r) => {
                  const subjData = filterSubj === 'ALL' ? null : r.subjectScores[filterSubj];
                  const score = filterSubj === 'ALL' ? r.totalScore : (subjData?.score ?? 0);
                  const correct = filterSubj === 'ALL' ? r.correctCount : (subjData?.correct ?? 0);
                  const wrong = filterSubj === 'ALL' ? r.wrongCount : (subjData?.wrong ?? 0);
                  const unatt = filterSubj === 'ALL' ? r.unattemptedCount : (subjData?.unattempted ?? 0);

                  return (
                    <tr
                      key={r.studentCpId}
                      className={!r.attended ? 'opacity-50' : ''}
                    >
                      {/* Rank */}
                      <td className="text-center">
                        {r.attended && r.rank ? (
                          <span className={[
                            'inline-flex items-center justify-center w-7 h-7 rounded-full text-[11.5px] font-bold tabular-nums',
                            r.rank === 1 ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' :
                            r.rank === 2 ? 'bg-surface-container-high text-on-surface' :
                            r.rank === 3 ? 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200' :
                            'text-on-surface-variant bg-surface-container',
                          ].join(' ')}>
                            {r.rank}
                          </span>
                        ) : (
                          <span className="text-on-surface-variant/40 text-[13px]">—</span>
                        )}
                      </td>

                      {/* Student */}
                      <td>
                        <p className="text-[13.5px] font-semibold text-on-surface">{r.name}</p>
                        <p className="text-[11px] text-on-surface-variant font-mono">{r.studentCpId}</p>
                      </td>

                      {/* Status */}
                      <td>
                        {r.attended
                          ? <Badge variant="green" size="sm" dot>Attended</Badge>
                          : <Badge variant="default" size="sm">Absent</Badge>
                        }
                      </td>

                      {/* Score */}
                      <td className="text-right">
                        {r.attended ? (
                          <span className="text-[15px] font-bold text-on-surface font-mono tabular-nums">
                            {score}
                            {filterSubj === 'ALL' && (
                              <span className="text-[11px] font-normal text-on-surface-variant ml-1">/{r.maxMarks}</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-on-surface-variant/40 font-mono text-[13px]">0</span>
                        )}
                      </td>

                      {/* Percentile + Estimated MHT-CET State Percentile */}
                      {filterSubj === 'ALL' && (
                        <>
                          <td className="text-right">
                            {r.attended && r.percentile !== null ? (
                              <Badge variant="default" size="sm">{r.percentile.toFixed(1)}%ile</Badge>
                            ) : (
                              <span className="text-on-surface-variant/40 text-[12px]">—</span>
                            )}
                          </td>
                          <td className="text-right">
                            {r.attended && r.estimatedCetPercentile?.isOfficialPercentile &&
                            r.estimatedCetPercentile.officialPercentile !== null ? (
                              <div title="Official Mode A MHT-CET Session Percentile">
                                <Badge variant="green" size="sm">
                                  {r.estimatedCetPercentile.officialPercentile.toFixed(2)}%
                                </Badge>
                              </div>
                            ) : r.attended &&
                              r.estimatedCetPercentile?.min !== null &&
                              r.estimatedCetPercentile?.max !== null &&
                              r.estimatedCetPercentile ? (
                              <div
                                title={
                                  r.estimatedCetPercentile.meritNoMin !== null &&
                                  r.estimatedCetPercentile.meritNoMax !== null
                                    ? `Est. Maharashtra CAP Rank: ${r.estimatedCetPercentile.meritNoMin.toLocaleString()}–${r.estimatedCetPercentile.meritNoMax.toLocaleString()} (Ref ${r.estimatedCetPercentile.referenceYear ?? ''})`
                                    : 'Estimated MHT-CET state-level percentile range'
                                }
                              >
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container text-on-surface border border-outline-variant font-mono whitespace-nowrap">
                                  {r.estimatedCetPercentile.min.toFixed(1)}–
                                  {r.estimatedCetPercentile.max.toFixed(1)}%
                                </span>
                                {r.estimatedCetPercentile.meritNoMin !== null &&
                                  r.estimatedCetPercentile.meritNoMax !== null && (
                                    <p className="text-[10px] text-on-surface-variant font-mono mt-0.5">
                                      CAP #{r.estimatedCetPercentile.meritNoMin.toLocaleString()}–
                                      {r.estimatedCetPercentile.meritNoMax.toLocaleString()}
                                    </p>
                                  )}
                              </div>
                            ) : (
                              <span className="text-on-surface-variant/40 text-[12px]">—</span>
                            )}
                          </td>
                        </>
                      )}

                      {/* Stats */}
                      <td className="text-center">
                        {r.attended ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 rounded-full font-semibold">
                              <CheckCircle2 size={12} /> {correct}
                            </span>
                            <span className="flex items-center gap-1 text-[11px] text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-500/15 px-2 py-0.5 rounded-full font-semibold">
                              <AlertCircle size={12} /> {wrong}
                            </span>
                            <span className="flex items-center gap-1 text-[11px] text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full font-semibold">
                              <span className="w-1.5 h-0.5 bg-on-surface-variant rounded-full" /> {unatt}
                            </span>
                          </div>
                        ) : (
                          <span className="text-on-surface-variant/40 text-[12px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      <ExamPaperPrintModal
        isOpen={Boolean(printExam)}
        onClose={() => setPrintExam(null)}
        exam={printExam}
        questionStats={canDiscuss ? printQuestionStats : undefined}
      />

      {canDiscuss && (
        <ClassroomDiscussionModal
          isOpen={showDiscussion}
          onClose={() => setShowDiscussion(false)}
          data={discussionData}
          onOpenPrint={() => {
            setShowDiscussion(false);
            handleOpenPrintPaper();
          }}
        />
      )}
    </DashboardLayout>
  );
}
