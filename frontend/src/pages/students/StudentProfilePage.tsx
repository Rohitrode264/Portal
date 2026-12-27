import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { api } from '../../lib/api';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';

interface StudentProfile {
    id: string;
    admissionNumber: string;
    name: string;
    phone: string;
    whatsappNumber: string;
    cetBucket: string;
    academicYear: string;
    className: string;
    section: string | null;
}

interface EstimatedCetSummary {
    calculationMode: 'EXACT_SESSION' | 'HISTORICAL_ESTIMATE' | 'INSUFFICIENT_DATA';
    isOfficialPercentile: boolean;
    officialPercentile: number | null;
    min: number | null;
    max: number | null;
    mid: number | null;
    referenceYear: number | null;
    meritNoMin: number | null;
    meritNoMax: number | null;
}

interface ExamSummary {
    examId: string;
    title: string;
    scheduledAt: string;
    maxMarks: number;
    score: number;
    correct: number;
    wrong: number;
    unattempted: number;
    rank: number;
    percentile: number;
    totalAttended: number;
    subjectScores: Record<string, { score: number; correct: number; wrong: number; unattempted: number }>;
    estimatedCetPercentile?: EstimatedCetSummary | null;
}

interface ClassStats {
    classPercentile: number | null;
    classRank: number | null;
    totalClassmates: number;
}

export function StudentProfilePage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [profile, setProfile] = useState<StudentProfile | null>(null);
    const [exams, setExams] = useState<ExamSummary[]>([]);
    const [classStats, setClassStats] = useState<ClassStats | null>(null);
    const [loading, setLoading] = useState(true);

    const printRef = useRef<HTMLDivElement>(null);
    const [printingExam, setPrintingExam] = useState<ExamSummary | null>(null);
    const isPrintingSingle = printingExam !== null;

    useEffect(() => {
        const fetchProfile = async () => {
            try {
                const res = await api.get(`/student/${id}/profile`);
                setProfile(res.data.profile);
                setExams(res.data.exams);
                setClassStats(res.data.classStats || null);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchProfile();
    }, [id]);

    const handlePrintAction = useReactToPrint({
        contentRef: printRef,
        documentTitle: `ReportCard_${profile?.name || 'Student'}`,
        onAfterPrint: () => setPrintingExam(null)
    });

    const triggerCumulativePrint = () => {
        setPrintingExam(null);
        setTimeout(handlePrintAction, 50);
    };

    const triggerExamPrint = (exam: ExamSummary) => {
        setPrintingExam(exam);
        setTimeout(handlePrintAction, 50);
    };

    if (loading) {
        return (
            <DashboardLayout>
                <LoadingSpinner fullPage />
            </DashboardLayout>
        );
    }

    if (!profile) {
        return (
            <DashboardLayout>
                <div className="max-w-5xl mx-auto py-20 text-center">
                    <p style={{ color: 'var(--text)' }} className="text-base font-semibold">Student not found</p>
                    <button
                        onClick={() => navigate('/students')}
                        style={{ color: 'var(--accent)' }}
                        className="mt-3 text-sm font-medium hover:underline cursor-pointer"
                    >
                        Back to Students
                    </button>
                </div>
            </DashboardLayout>
        );
    }

    const avgScore =
        exams.length > 0
            ? (
                  exams.reduce(
                      (a, b) => a + (b.maxMarks > 0 ? (b.score / b.maxMarks) * 100 : 0),
                      0
                  ) / exams.length
              ).toFixed(1)
            : '0.0';

    const bestRank = exams.length > 0 ? Math.min(...exams.map((e) => e.rank)) : null;

    const classPercentileValue =
        classStats?.classPercentile !== null && classStats?.classPercentile !== undefined
            ? `${classStats.classPercentile.toFixed(2)}%`
            : 'N/A';

    const initials = profile.name
        .split(' ')
        .filter(Boolean)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

    return (
        <DashboardLayout>
            <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
                {/* ── Minimal Top Bar ───────────────────────────────────────── */}
                <div className="flex items-center justify-between gap-4">
                    <button
                        onClick={() => navigate('/students')}
                        style={{ color: 'var(--text-muted)' }}
                        className="inline-flex items-center gap-2 text-[13px] font-medium hover:opacity-80 transition-opacity cursor-pointer"
                    >
                        <ArrowLeft size={16} />
                        <span>Students</span>
                    </button>

                    <button
                        onClick={triggerCumulativePrint}
                        style={{
                            background: 'var(--primary)',
                            color: 'var(--primary-text)',
                        }}
                        className="inline-flex items-center gap-2 px-4 h-9 rounded-xl text-[12.5px] font-semibold hover:opacity-90 transition-opacity cursor-pointer shadow-2xs"
                    >
                        <Printer size={14} />
                        <span>Print Cumulative (A5)</span>
                    </button>
                </div>

                {/* ── Profile Identity Header ───────────────────────────────── */}
                <div
                    style={{
                        background: 'var(--surface)',
                        borderColor: 'var(--border)',
                    }}
                    className="rounded-2xl border p-6"
                >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                        <div className="flex items-center gap-4 min-w-0">
                            <div
                                style={{
                                    background: 'var(--surface-sub)',
                                    color: 'var(--text)',
                                    borderColor: 'var(--border)',
                                }}
                                className="w-14 h-14 rounded-2xl border flex items-center justify-center text-lg font-bold tracking-tight shrink-0"
                            >
                                {initials}
                            </div>

                            <div className="min-w-0">
                                <div className="flex items-center gap-2.5 flex-wrap">
                                    <h1
                                        style={{ color: 'var(--text)' }}
                                        className="text-xl font-bold tracking-tight truncate"
                                    >
                                        {profile.name}
                                    </h1>
                                    <span
                                        style={{
                                            background: 'var(--surface-sub)',
                                            color: 'var(--text-sub)',
                                            borderColor: 'var(--border)',
                                        }}
                                        className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border"
                                    >
                                        {profile.admissionNumber}
                                    </span>
                                </div>

                                <div
                                    style={{ color: 'var(--text-muted)' }}
                                    className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] mt-1.5"
                                >
                                    <span>{profile.className}</span>
                                    <span className="opacity-40">·</span>
                                    <span
                                        style={{
                                            background:
                                                profile.cetBucket === 'PCM'
                                                    ? 'var(--accent-light)'
                                                    : 'var(--success-light)',
                                            color:
                                                profile.cetBucket === 'PCM'
                                                    ? 'var(--accent)'
                                                    : 'var(--success)',
                                        }}
                                        className="text-[11px] font-bold px-2 py-0.5 rounded-md"
                                    >
                                        {profile.cetBucket}
                                    </span>
                                    {profile.section && (
                                        <>
                                            <span className="opacity-40">·</span>
                                            <span>Section {profile.section}</span>
                                        </>
                                    )}
                                    <span className="opacity-40">·</span>
                                    <span>{profile.academicYear}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── Minimal KPI Strip ─────────────────────────────────────── */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div
                        style={{
                            background: 'var(--surface)',
                            borderColor: 'var(--border)',
                        }}
                        className="rounded-2xl border p-5"
                    >
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[11px] font-semibold uppercase tracking-wider"
                        >
                            Exams Taken
                        </p>
                        <p
                            style={{ color: 'var(--text)' }}
                            className="text-2xl font-bold tracking-tight tabular-nums mt-2"
                        >
                            {exams.length}
                        </p>
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[12px] mt-1"
                        >
                            Completed tests
                        </p>
                    </div>

                    <div
                        style={{
                            background: 'var(--surface)',
                            borderColor: 'var(--border)',
                        }}
                        className="rounded-2xl border p-5"
                    >
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[11px] font-semibold uppercase tracking-wider"
                        >
                            Average Score
                        </p>
                        <p
                            style={{ color: 'var(--text)' }}
                            className="text-2xl font-bold tracking-tight tabular-nums mt-2"
                        >
                            {avgScore}%
                        </p>
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[12px] mt-1"
                        >
                            Across {exams.length} {exams.length === 1 ? 'exam' : 'exams'}
                        </p>
                    </div>

                    <div
                        style={{
                            background: 'var(--surface)',
                            borderColor: 'var(--border)',
                        }}
                        className="rounded-2xl border p-5"
                    >
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[11px] font-semibold uppercase tracking-wider"
                        >
                            Class Percentile
                        </p>
                        <p
                            style={{ color: 'var(--accent)' }}
                            className="text-2xl font-bold tracking-tight tabular-nums mt-2"
                        >
                            {classPercentileValue}
                        </p>
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[12px] mt-1 tabular-nums"
                        >
                            {classStats?.classRank && classStats.totalClassmates > 0
                                ? `Rank #${classStats.classRank} of ${classStats.totalClassmates} in class`
                                : 'No class ranking yet'}
                        </p>
                    </div>

                    <div
                        style={{
                            background: 'var(--surface)',
                            borderColor: 'var(--border)',
                        }}
                        className="rounded-2xl border p-5"
                    >
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[11px] font-semibold uppercase tracking-wider"
                        >
                            Best Exam Rank
                        </p>
                        <p
                            style={{ color: 'var(--text)' }}
                            className="text-2xl font-bold tracking-tight tabular-nums mt-2"
                        >
                            {bestRank !== null ? `#${bestRank}` : 'N/A'}
                        </p>
                        <p
                            style={{ color: 'var(--text-muted)' }}
                            className="text-[12px] mt-1"
                        >
                            Highest single-test rank
                        </p>
                    </div>
                </div>

                {/* ── Exam History Table ────────────────────────────────────── */}
                <div className="table-shell">
                    <div
                        style={{ borderColor: 'var(--border)' }}
                        className="px-6 py-4 border-b flex items-center justify-between bg-surface-container-low/50"
                    >
                        <h2
                            style={{ color: 'var(--text)' }}
                            className="text-[15px] font-semibold tracking-tight"
                        >
                            Exam History
                        </h2>
                        <span
                            style={{
                                background: 'var(--surface-sub)',
                                color: 'var(--text-muted)',
                            }}
                            className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums"
                        >
                            {exams.length} {exams.length === 1 ? 'test' : 'tests'}
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Exam</th>
                                    <th>Score</th>
                                    <th>Rank</th>
                                    <th className="whitespace-nowrap">Class %ile</th>
                                    <th className="whitespace-nowrap">Est. MHT-CET %ile</th>
                                    <th className="text-right">Report</th>
                                </tr>
                            </thead>
                            <tbody>
                                {exams.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={6}
                                            style={{ color: 'var(--text-muted)' }}
                                            className="px-6 py-14 text-center text-sm"
                                        >
                                            No exams taken yet.
                                        </td>
                                    </tr>
                                ) : (
                                    exams.map((exam) => {
                                        const pct =
                                            exam.maxMarks > 0
                                                ? ((exam.score / exam.maxMarks) * 100).toFixed(1)
                                                : '0.0';

                                        return (
                                            <tr
                                                key={exam.examId}
                                                style={{ borderColor: 'var(--border)' }}
                                                className="hover:bg-[var(--table-row-hover)] transition-colors"
                                            >
                                                <td className="px-6 py-4">
                                                    <div
                                                        style={{ color: 'var(--text)' }}
                                                        className="text-[13.5px] font-semibold"
                                                    >
                                                        {exam.title}
                                                    </div>
                                                    <div
                                                        style={{ color: 'var(--text-muted)' }}
                                                        className="text-[12px] mt-0.5 tabular-nums"
                                                    >
                                                        {new Date(exam.scheduledAt).toLocaleDateString('en-IN', {
                                                            day: '2-digit',
                                                            month: 'short',
                                                            year: 'numeric',
                                                        })}
                                                    </div>
                                                </td>

                                                <td className="px-6 py-4 tabular-nums">
                                                    <div className="flex items-baseline gap-2">
                                                        <span
                                                            style={{ color: 'var(--text)' }}
                                                            className="text-[13.5px] font-semibold"
                                                        >
                                                            {exam.score}
                                                            <span
                                                                style={{ color: 'var(--text-muted)' }}
                                                                className="font-normal text-[12px]"
                                                            >
                                                                /{exam.maxMarks}
                                                            </span>
                                                        </span>
                                                        <span
                                                            style={{ color: 'var(--text-sub)' }}
                                                            className="text-[12px] font-medium"
                                                        >
                                                            ({pct}%)
                                                        </span>
                                                    </div>
                                                    <div
                                                        style={{ color: 'var(--text-muted)' }}
                                                        className="text-[11px] mt-0.5 flex gap-2"
                                                    >
                                                        <span style={{ color: 'var(--success)' }}>
                                                            {exam.correct} correct
                                                        </span>
                                                        <span>·</span>
                                                        <span style={{ color: 'var(--danger)' }}>
                                                            {exam.wrong} wrong
                                                        </span>
                                                        <span>·</span>
                                                        <span>{exam.unattempted} skipped</span>
                                                    </div>
                                                </td>

                                                <td className="px-6 py-4 tabular-nums">
                                                    <span
                                                        style={{ color: 'var(--text)' }}
                                                        className="text-[13.5px] font-semibold"
                                                    >
                                                        #{exam.rank}
                                                    </span>
                                                    <span
                                                        style={{ color: 'var(--text-muted)' }}
                                                        className="text-[12px] ml-1"
                                                    >
                                                        / {exam.totalAttended}
                                                    </span>
                                                </td>

                                                <td className="px-6 py-4 tabular-nums">
                                                    <span
                                                        style={{
                                                            background: 'var(--accent-light)',
                                                            color: 'var(--accent)',
                                                        }}
                                                        className="inline-flex px-2.5 py-1 rounded-lg text-[12px] font-semibold"
                                                    >
                                                        {exam.percentile !== null && exam.percentile !== undefined
                                                            ? `${exam.percentile.toFixed(1)}%ile`
                                                            : 'N/A'}
                                                    </span>
                                                </td>

                                                <td className="px-6 py-4 tabular-nums">
                                                    {exam.estimatedCetPercentile?.isOfficialPercentile &&
                                                    exam.estimatedCetPercentile.officialPercentile !== null ? (
                                                        <div>
                                                            <span className="inline-flex px-2.5 py-1 rounded-lg text-[12px] font-semibold bg-emerald-50 text-emerald-700">
                                                                {exam.estimatedCetPercentile.officialPercentile.toFixed(2)}%
                                                            </span>
                                                            <div
                                                                style={{ color: 'var(--text-muted)' }}
                                                                className="text-[10.5px] mt-0.5"
                                                            >
                                                                Official CET
                                                            </div>
                                                        </div>
                                                    ) : exam.estimatedCetPercentile?.min !== null &&
                                                      exam.estimatedCetPercentile?.max !== null &&
                                                      exam.estimatedCetPercentile ? (
                                                        <div
                                                            title={
                                                                exam.estimatedCetPercentile.meritNoMin &&
                                                                exam.estimatedCetPercentile.meritNoMax
                                                                    ? `Est. Maharashtra CAP Rank: ${exam.estimatedCetPercentile.meritNoMin.toLocaleString()}–${exam.estimatedCetPercentile.meritNoMax.toLocaleString()} (Ref ${exam.estimatedCetPercentile.referenceYear ?? ''})`
                                                                    : 'Estimated MHT-CET state-level percentile range'
                                                            }
                                                        >
                                                            <span className="inline-flex px-2.5 py-1 rounded-lg text-[12px] font-semibold bg-indigo-50 text-indigo-700 whitespace-nowrap">
                                                                {exam.estimatedCetPercentile.min.toFixed(1)}–
                                                                {exam.estimatedCetPercentile.max.toFixed(1)}%
                                                            </span>
                                                            {exam.estimatedCetPercentile.meritNoMin !== null &&
                                                                exam.estimatedCetPercentile.meritNoMax !== null && (
                                                                    <div
                                                                        style={{ color: 'var(--text-muted)' }}
                                                                        className="text-[10.5px] mt-0.5"
                                                                    >
                                                                        CAP #{exam.estimatedCetPercentile.meritNoMin.toLocaleString()}–
                                                                        {exam.estimatedCetPercentile.meritNoMax.toLocaleString()}
                                                                    </div>
                                                                )}
                                                        </div>
                                                    ) : (
                                                        <span
                                                            style={{ color: 'var(--text-muted)' }}
                                                            className="text-[12px]"
                                                        >
                                                            —
                                                        </span>
                                                    )}
                                                </td>

                                                <td className="px-6 py-4 text-right">
                                                    <button
                                                        onClick={() => triggerExamPrint(exam)}
                                                        style={{
                                                            background: 'var(--surface)',
                                                            borderColor: 'var(--border)',
                                                            color: 'var(--text-sub)',
                                                        }}
                                                        className="h-8 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer"
                                                    >
                                                        <Printer size={13} />
                                                        <span>Print</span>
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Hidden Print Container */}
            <div className="hidden">
                <div ref={printRef} className="print-container" style={{ padding: '20px', fontFamily: 'Inter, sans-serif' }}>
                    <style>{`
                        @page { size: A5 portrait; margin: 10mm 12mm 12mm 12mm; }
                        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
                        body { font-family: "Inter", sans-serif; font-size: 11px; line-height: 1.5; color: #1e293b; background: white; }
                        h1, h2, h3, h4 { margin: 0; color: #0f172a; }
                        
                        /* Premium Header */
                        .header-box { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 12px; margin-bottom: 20px; border-bottom: 2px solid #3b82f6; position: relative; }
                        .header-box::after { content: ''; position: absolute; bottom: -5px; left: 0; width: 100%; height: 1px; background: #bfdbfe; }
                        .org-name { font-size: 20px; font-weight: 900; letter-spacing: -0.02em; color: #1e3a8a; }
                        .org-sub { font-size: 10px; color: #64748b; font-weight: 500; margin-top: 2px; }
                        
                        /* Titles */
                        .title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px; text-align: center; color: #1e40af; background: #eff6ff; padding: 6px 12px; border-radius: 6px; display: inline-block; position: relative; left: 50%; transform: translateX(-50%); }
                        
                        /* Student Info Card */
                        .student-info { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 20px; background: #f8fafc; padding: 12px 16px; border-radius: 10px; border: 1px solid #e2e8f0; }
                        .info-item { font-size: 10.5px; }
                        .info-item span { font-weight: 700; color: #475569; margin-right: 6px; text-transform: uppercase; font-size: 9px; letter-spacing: 0.02em; }
                        .info-item strong { color: #0f172a; font-weight: 600; }
                        
                        /* Summary Stats */
                        .summary-boxes { display: flex; gap: 12px; margin-bottom: 20px; }
                        .s-box { flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 8px; text-align: center; background: #ffffff; box-shadow: 0 1px 3px rgba(0,0,0,0.02); border-bottom: 2px solid #cbd5e1; }
                        .s-box .label { font-size: 9px; color: #64748b; text-transform: uppercase; font-weight: 700; letter-spacing: 0.02em; }
                        .s-box .val { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 4px; }
                        
                        /* Tables */
                        table { width: 100%; border-collapse: separate; border-spacing: 0; margin-top: 5px; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0; }
                        th { background-color: #f1f5f9; text-align: left; padding: 8px 10px; font-weight: 700; font-size: 9.5px; color: #475569; text-transform: uppercase; letter-spacing: 0.02em; border-bottom: 1px solid #cbd5e1; }
                        td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10.5px; color: #1e293b; }
                        tr:last-child td { border-bottom: none; }
                        .text-right { text-align: right; }
                        .text-center { text-align: center; }
                        .font-bold { font-weight: 700; }
                        
                        /* Subject Cards */
                        .subject-scores { display: flex; gap: 12px; margin-top: 12px; flex-wrap: wrap; }
                        .subj-card { flex: 1; min-width: 30%; border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; background: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.02); }
                        .subj-card h4 { font-size: 10px; text-transform: uppercase; font-weight: 800; letter-spacing: 0.05em; margin-bottom: 8px; color: #334155; border-bottom: 1px solid #f1f5f9; padding-bottom: 4px; }
                        .subj-score { font-size: 14px; font-weight: 800; color: #0f172a; margin-bottom: 6px; }
                        .subj-stats { display: flex; justify-content: space-between; font-size: 9.5px; font-weight: 600; color: #64748b; background: #f8fafc; padding: 4px 6px; border-radius: 4px; }
                        .stat-c { color: #16a34a; }
                        .stat-w { color: #dc2626; }
                        .stat-u { color: #94a3b8; }
                        
                        /* Footer signatures */
                        .signatures { margin-top: 40px; display: flex; justify-content: space-between; padding: 0 30px; }
                        .sig-line { border-top: 1px dashed #94a3b8; padding-top: 6px; width: 100px; text-align: center; font-size: 9.5px; font-weight: 600; color: #475569; text-transform: uppercase; letter-spacing: 0.05em; }
                    `}</style>

                    <div className="header-box">
                        <div>
                            <div className="org-name">NEW CAREER POINT</div>
                            <div className="org-sub">Quality Education & Guidance Center</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 10, fontWeight: 600 }}>{new Date().toLocaleDateString('en-GB')}</div>
                            <div className="org-sub">UDYAM-MH-20-0026811</div>
                        </div>
                    </div>

                    <div className="title">
                        {isPrintingSingle ? 'EXAM REPORT CARD' : 'CUMULATIVE REPORT CARD'}
                    </div>

                    <div className="student-info">
                        <div className="info-item"><span>Name:</span> <strong>{profile.name}</strong></div>
                        <div className="info-item"><span>ID:</span> <strong>{profile.admissionNumber}</strong></div>
                        <div className="info-item"><span>Class:</span> <strong>{profile.className}</strong></div>
                        <div className="info-item"><span>Group:</span> <strong>{profile.cetBucket}</strong></div>
                        {profile.section && <div className="info-item"><span>Batch:</span> <strong>{profile.section}</strong></div>}
                        <div className="info-item"><span>Session:</span> <strong>{profile.academicYear}</strong></div>
                    </div>

                    {isPrintingSingle && printingExam ? (
                        <>
                            <div style={{ marginBottom: 15 }}>
                                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 2 }}>{printingExam.title}</div>
                                <div style={{ fontSize: 10, color: '#4b5563' }}>Conducted on: {new Date(printingExam.scheduledAt).toLocaleDateString('en-GB')}</div>
                            </div>
                            
                            <div className="summary-boxes">
                                <div className="s-box"><div className="label">Total Score</div><div className="val">{printingExam.score} <span style={{fontSize: 10, fontWeight: 600, color: '#64748b'}}>/ {printingExam.maxMarks}</span></div></div>
                                <div className="s-box"><div className="label">Class Rank</div><div className="val">#{printingExam.rank} <span style={{fontSize: 10, fontWeight: 600, color: '#64748b'}}>/ {printingExam.totalAttended}</span></div></div>
                                <div className="s-box"><div className="label">Class %ile</div><div className="val">{printingExam.percentile !== null && printingExam.percentile !== undefined ? `${printingExam.percentile.toFixed(1)}%` : 'N/A'}</div></div>
                            </div>

                            <div style={{ fontSize: 11, fontWeight: 800, marginTop: 20, marginBottom: 8, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Subject-wise Breakdown</div>
                            <div className="subject-scores">
                                {Object.entries(printingExam.subjectScores).map(([subj, s]) => (
                                    <div key={subj} className="subj-card">
                                        <h4>{subj}</h4>
                                        <div className="subj-score">{s.score} <span style={{fontSize: 10, fontWeight: 600, color: '#64748b'}}>marks</span></div>
                                        <div className="subj-stats">
                                            <span className="stat-c">✓ {s.correct}</span>
                                            <span className="stat-w">✗ {s.wrong}</span>
                                            <span className="stat-u">O {s.unattempted}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="summary-boxes">
                                <div className="s-box"><div className="label">Exams Taken</div><div className="val">{exams.length}</div></div>
                                <div className="s-box"><div className="label">Avg Score</div><div className="val">{avgScore}%</div></div>
                                <div className="s-box"><div className="label">Class %ile</div><div className="val">{classStats?.classPercentile !== null && classStats?.classPercentile !== undefined ? `${classStats.classPercentile.toFixed(1)}%` : 'N/A'}</div></div>
                            </div>

                            <div>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Date</th>
                                            <th>Exam Title</th>
                                            <th className="text-right">Score</th>
                                            <th className="text-center">Rank</th>
                                            <th className="text-right">Class %ile</th>
                                            <th className="text-right">Est. CET %ile</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {exams.map(e => (
                                            <tr key={e.examId}>
                                                <td style={{ color: '#64748b', fontWeight: 500 }}>{new Date(e.scheduledAt).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'2-digit' })}</td>
                                                <td className="font-bold">{e.title}</td>
                                                <td className="text-right font-bold">{e.score}<span style={{fontSize: 9, fontWeight: 500, color: '#94a3b8'}}>/{e.maxMarks}</span></td>
                                                <td className="text-center font-bold">#{e.rank}<span style={{fontSize: 9, fontWeight: 500, color: '#94a3b8'}}>/{e.totalAttended}</span></td>
                                                <td className="text-right font-bold" style={{ color: '#4338ca' }}>{e.percentile !== null && e.percentile !== undefined ? `${e.percentile.toFixed(1)}%` : '—'}</td>
                                                <td className="text-right font-bold" style={{ color: '#4f46e5' }}>
                                                    {e.estimatedCetPercentile?.isOfficialPercentile && e.estimatedCetPercentile.officialPercentile !== null
                                                        ? `${e.estimatedCetPercentile.officialPercentile.toFixed(2)}%`
                                                        : e.estimatedCetPercentile?.min !== null && e.estimatedCetPercentile?.max !== null && e.estimatedCetPercentile
                                                        ? `${e.estimatedCetPercentile.min.toFixed(1)}–${e.estimatedCetPercentile.max.toFixed(1)}%`
                                                        : '—'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}

                    <div className="signatures">
                        <div>
                            <div className="sig-line">Student Sign</div>
                        </div>
                        <div>
                            <div className="sig-line">Admin Sign</div>
                        </div>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    );
}
