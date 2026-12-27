/* eslint-disable */
import { useState, useEffect } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Users, AlertTriangle, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

type RosterItem = {
  studentCpId: string;
  name: string;
  whatsappNumber: string;
  status: 'ABSENT' | 'PRESENT' | 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  markedPresentAt?: string;
  startedAt?: string;
  submittedAt?: string;
  tabSwitchCount: number;
  heartbeatLastSeen?: string;
  hasGrievance?: boolean;
};

const STATUS_BADGE: Record<string, { variant: any; label: string }> = {
  ABSENT:       { variant: 'default', label: 'Absent' },
  PRESENT:      { variant: 'blue',    label: 'Verified' },
  IN_PROGRESS:  { variant: 'green',   label: 'Answering' },
  SUBMITTED:    { variant: 'green',   label: 'Submitted' },
  AUTO_SUBMITTED: { variant: 'amber', label: 'Auto-out' },
};

export function LiveMonitor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [exam, setExam] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [studentIdInput, setStudentIdInput] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [id]);

  const fetchData = async () => {
    try {
      if (!exam) {
        const examRes = await api.get(`/exams/${id}`);
        setExam(examRes.data.exam);
      }
      const sessionRes = await api.get(`/live-exams/${id}/status`);
      setRoster(sessionRes.data.roster || []);
      setLoading(false);
    } catch {
      console.error('Failed to load monitor data');
    }
  };

  const handleMarkPresentDirect = async (studentCpId: string) => {
    try {
      await api.post(`/live-exams/attendance`, { examId: id, studentCpId });
      toast.success(`Approved ${studentCpId}`);
      fetchData();
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to mark attendance');
    }
  };

  const handleMarkPresent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentIdInput.trim()) return;
    await handleMarkPresentDirect(studentIdInput.trim());
    setStudentIdInput('');
  };

  const handleApproveAllOnline = async () => {
    const onlineWaiting = roster.filter(s => s.status === 'ABSENT' && isOnline(s.heartbeatLastSeen));
    if (onlineWaiting.length === 0) { toast.error('No students currently online & waiting.'); return; }
    try {
      await Promise.all(onlineWaiting.map(s => api.post(`/live-exams/attendance`, { examId: id, studentCpId: s.studentCpId })));
      toast.success(`Approved ${onlineWaiting.length} student(s)`);
      fetchData();
    } catch {
      toast.error('Failed to approve some students.');
    }
  };

  const handleReleaseAllPresent = async () => {
    try {
      const res = await api.post(`/live-exams/${id}/release-all`);
      toast.success(res.data.message || 'Released test papers!');
      fetchData();
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to release papers');
    }
  };

  const handleEndExam = async () => {
    if (!window.confirm('End this exam for ALL students? Students still answering will be auto-submitted. This cannot be undone.')) return;
    try {
      const res = await api.post(`/live-exams/${id}/end-exam`);
      toast.success(res.data.message || 'Exam ended');
      navigate(-1);
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to end exam');
    }
  };

  const isOnline = (lastSeen?: string) => {
    if (!lastSeen) return false;
    return new Date().getTime() - new Date(lastSeen).getTime() < 15000;
  };

  const handleResumeExam = async (studentCpId: string) => {
    if (!window.confirm('Resume exam for this student? They will be able to continue from where they left off.')) return;
    try {
      const res = await api.post(`/live-exams/${id}/resume/${studentCpId}`);
      toast.success(res.data.message || 'Exam resumed');
      fetchData();
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to resume exam');
    }
  };

  const handleEndStudentExam = async (studentCpId: string, studentName: string) => {
    if (!window.confirm(`Are you sure you want to end the exam for ${studentName} (${studentCpId})? Their current answers will be submitted immediately.`)) return;
    try {
      const res = await api.post(`/live-exams/${id}/end-student/${studentCpId}`);
      toast.success(res.data.message || `Exam ended for ${studentCpId}`);
      fetchData();
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to end student exam');
    }
  };

  if (loading || !exam) {
    return <DashboardLayout><LoadingSpinner fullPage /></DashboardLayout>;
  }

  const presentCount = roster.filter(s => s.status !== 'ABSENT').length;
  const inProgress = roster.filter(s => s.status === 'IN_PROGRESS').length;
  const submitted = roster.filter(s => s.status === 'SUBMITTED').length;
  const autoSubmitted = roster.filter(s => s.status === 'AUTO_SUBMITTED').length;
  const waitingApproval = roster.filter(s => s.status === 'ABSENT' && isOnline(s.heartbeatLastSeen));
  const waitingRelease = roster.filter(s => s.status === 'PRESENT');

  return (
    <DashboardLayout>
      <div className="space-y-5">

        {/* Header */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[20px] font-bold text-gray-900 leading-none">Live Monitor</h1>
              <span className="relative flex h-2 w-2 mt-0.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
              </span>
            </div>
            <p className="text-[13px] text-gray-400 mt-1">{exam.title} · {exam.className} · {exam.group}</p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          {[
            { label: 'Total',     value: roster.length, color: 'text-on-surface' },
            { label: 'Present',   value: presentCount,  color: 'text-emerald-600 dark:text-emerald-300' },
            { label: 'Answering', value: inProgress,    color: 'text-on-surface' },
            { label: 'Submitted', value: submitted,     color: 'text-emerald-600 dark:text-emerald-300' },
            { label: 'Auto-out',  value: autoSubmitted, color: 'text-error' },
          ].map(s => (
            <div key={s.label} className="card p-3.5 text-center">
              <p className={['text-[22px] font-extrabold leading-none tabular-nums', s.color].join(' ')}>{s.value}</p>
              <p className="text-[10.5px] text-on-surface-variant mt-1.5 uppercase tracking-wider font-bold">{s.label}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

          {/* Control Panel */}
          <div className="lg:col-span-1 space-y-3">

            {/* Manual attendance */}
            <div className="card p-4">
              <div className="flex items-center gap-1.5 mb-3">
                <Users size={14} className="text-on-surface-variant" />
                <p className="text-[13px] font-semibold text-on-surface">Mark Attendance</p>
              </div>
              <form onSubmit={handleMarkPresent} className="flex gap-2">
                <input
                  type="text"
                  value={studentIdInput}
                  onChange={e => setStudentIdInput(e.target.value)}
                  placeholder="CP ID or scan…"
                  className="form-input !min-h-[38px] !rounded-full flex-1 text-sm font-mono"
                />
                <Button type="submit" size="sm" variant="primary">Allow</Button>
              </form>
              <p className="text-[11.5px] text-on-surface-variant mt-2.5 leading-relaxed">
                Verify physically, then scan/enter to allow paper release.
              </p>
            </div>

            {/* Approve all online */}
            {waitingApproval.length > 0 && (
              <button
                type="button"
                onClick={handleApproveAllOnline}
                className="w-full card p-3.5 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-tertiary-container/40 transition-colors flex items-center justify-between cursor-pointer"
              >
                <span>Approve all waiting</span>
                <Badge variant="green" size="sm">{waitingApproval.length} online</Badge>
              </button>
            )}

            {/* Release papers */}
            {waitingRelease.length > 0 && (
              <button
                type="button"
                onClick={handleReleaseAllPresent}
                className="w-full bg-primary text-on-primary p-3.5 rounded-2xl text-[13px] font-semibold hover:brightness-110 transition-all flex items-center justify-between cursor-pointer shadow-xs"
              >
                <span>Launch papers</span>
                <Badge variant="default" size="sm">{waitingRelease.length} ready</Badge>
              </button>
            )}

            {/* End exam */}
            {exam?.status === 'LIVE' && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleEndExam}
                  className="w-full card p-3.5 border-error/30 text-error text-[13px] font-semibold hover:bg-error-container/50 transition-colors flex items-center justify-between cursor-pointer"
                >
                  <span>End exam for all</span>
                  <AlertTriangle size={14} className="text-error" />
                </button>
              </div>
            )}
          </div>

          {/* Roster */}
          <div className="lg:col-span-2">
            <div className="table-shell">
              <div className="px-4 py-3.5 border-b border-outline-variant/75 bg-surface-container-low/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <p className="text-[11.5px] font-bold text-on-surface-variant uppercase tracking-wider">Roster</p>
                  <span className="text-[11px] font-semibold text-on-surface-variant bg-surface-container px-2.5 py-0.5 rounded-full tabular-nums">
                    {roster.length} students
                  </span>
                </div>
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={e => setRosterSearch(e.target.value)}
                  placeholder="Filter by name or CP ID…"
                  className="h-9 w-full sm:w-64 bg-surface-container-lowest border border-outline-variant rounded-full px-3.5 text-xs font-mono text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary transition-all"
                />
              </div>
              <div className="overflow-x-auto">
                {roster.length === 0 ? (
                  <div className="px-4 py-12 text-center">
                    <p className="text-[14px] text-on-surface-variant">No students found for this class.</p>
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Status</th>
                        <th className="text-center">Violation Credits</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...roster]
                        .filter(s => {
                          if (!rosterSearch.trim()) return true;
                          const term = rosterSearch.trim().toLowerCase();
                          return s.studentCpId.toLowerCase().includes(term) || s.name.toLowerCase().includes(term);
                        })
                        .sort((a, b) => {
                          const getWeight = (s: typeof a) => {
                            if (s.status === 'ABSENT' && isOnline(s.heartbeatLastSeen)) return 4;
                            if (s.status === 'ABSENT') return 3;
                            if (s.status === 'PRESENT') return 2;
                            if (s.status === 'IN_PROGRESS') return 1;
                            return 0; // SUBMITTED / AUTO_SUBMITTED
                          };
                          
                          const weightDiff = getWeight(b) - getWeight(a);
                          if (weightDiff !== 0) return weightDiff;
                          
                          // If same status weight, sort by tab switch count (most violations first)
                          return b.tabSwitchCount - a.tabSwitchCount;
                        })
                        .map(s => {
                        const online = isOnline(s.heartbeatLastSeen);
                        const st = STATUS_BADGE[s.status] || STATUS_BADGE.ABSENT;
                        const creditsLeft = Math.max(0, 5 - s.tabSwitchCount);
                        
                        return (
                          <tr
                            key={s.studentCpId}
                            className={`transition-colors ${s.status === 'ABSENT' && online ? 'bg-amber-50/40' : 'hover:bg-gray-50/60'}`}
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div className={[
                                  'w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0',
                                  s.status === 'SUBMITTED' || s.status === 'AUTO_SUBMITTED'
                                    ? 'bg-gray-100 text-gray-400'
                                    : s.status === 'IN_PROGRESS'
                                    ? 'bg-blue-50 text-blue-600'
                                    : s.status === 'ABSENT' && online
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-gray-100 text-gray-400',
                                ].join(' ')}>
                                  {s.studentCpId.slice(-3)}
                                </div>
                                <div>
                                  <p className="text-[13px] font-semibold text-gray-900">{s.name}</p>
                                  <span className="text-[11px] text-gray-400 font-mono">{s.studentCpId}</span>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                {s.status === 'ABSENT' && online ? (
                                  <span className="text-[11px] text-amber-500 font-medium">waiting</span>
                                ) : s.status === 'IN_PROGRESS' ? (
                                  <span className={['text-[11px] font-medium', online ? 'text-emerald-500' : 'text-amber-500'].join(' ')}>
                                    {online ? 'online' : 'offline'}
                                  </span>
                                ) : null}
                                {s.status === 'SUBMITTED' && <CheckCircle2 size={16} className="text-emerald-500 inline mr-1" />}
                                {s.status === 'AUTO_SUBMITTED' && <AlertTriangle size={16} className="text-red-400 inline mr-1" />}
                                {(s.status === 'PRESENT' || s.status === 'IN_PROGRESS') && (
                                  <Badge variant={st.variant} size="sm">{st.label}</Badge>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <div className="flex justify-center">
                                <span className={`px-2.5 py-1 rounded-md text-[11px] font-bold font-mono border ${
                                  creditsLeft >= 4 ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                  creditsLeft >= 2 ? 'bg-amber-50 text-amber-700 border-amber-100' :
                                  creditsLeft === 1 ? 'bg-orange-50 text-orange-700 border-orange-100' :
                                  'bg-red-50 text-red-600 border-red-200 animate-pulse'
                                }`}>
                                  {creditsLeft} / 5
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {s.status === 'ABSENT' ? (
                                <button
                                  onClick={() => handleMarkPresentDirect(s.studentCpId)}
                                  disabled={!online}
                                  className={[
                                    'h-8 px-3.5 rounded-full text-[12px] font-semibold transition-all disabled:opacity-45',
                                    online
                                      ? 'bg-primary text-on-primary hover:brightness-110 cursor-pointer'
                                      : 'bg-surface-container text-on-surface-variant cursor-not-allowed',
                                  ].join(' ')}
                                >
                                  {online ? 'Allow' : 'Offline'}
                                </button>
                              ) : s.status === 'IN_PROGRESS' ? (
                                <button
                                  onClick={() => handleEndStudentExam(s.studentCpId, s.name)}
                                  className="h-8 px-3.5 rounded-full text-[12px] font-semibold transition-colors bg-error-container text-on-error-container hover:brightness-95 cursor-pointer"
                                  title="End this student's exam immediately"
                                >
                                  End Exam
                                </button>
                              ) : (s.status === 'SUBMITTED' || s.status === 'AUTO_SUBMITTED') ? (
                                <div className="flex items-center justify-end gap-2">
                                  {s.hasGrievance && (
                                    <span title="Student reported accidental submission" className="flex items-center gap-1 text-[10px] font-bold text-error bg-error-container px-2.5 py-1 rounded-full animate-pulse">
                                      <AlertTriangle size={12} />
                                      Help
                                    </span>
                                  )}
                                  <button
                                    onClick={() => handleResumeExam(s.studentCpId)}
                                    className="h-8 px-3.5 rounded-full text-[12px] font-semibold transition-colors bg-primary-container text-on-primary-container hover:brightness-95 cursor-pointer"
                                  >
                                    Resume
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-on-surface-variant font-medium">No Action</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
