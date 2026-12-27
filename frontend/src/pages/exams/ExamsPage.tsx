import { useState, useEffect } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Pencil, ArrowLeft, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { EmptyExamsIllustration } from '../../components/ui/Illustrations';
import { ExamPaperPrintModal, type PrintableExam } from '../../components/exams/ExamPaperPrintModal';

type Exam = {
  _id: string;
  title: string;
  className: string;
  group: string;
  status: 'DRAFT' | 'LOCKED' | 'PUBLISHED' | 'LIVE' | 'COMPLETED' | 'ARCHIVED';
  duration: number;
  scheduledAt?: string;
  sections?: { subject: string; questions: any[] }[];
  createdByFields?: { name: string; cpId: string };
};

type PortalSection = {
  sectionName: string;
  coordinatorCpId: string | null;
  students: any[];
};

const STATUS_CONFIG: Record<string, {
  label: string;
  badge: 'default' | 'amber' | 'blue' | 'green' | 'purple';
  icon: string;
  iconColor: string;
  bg: string;
}> = {
  DRAFT:     { label: 'Draft',     badge: 'default', icon: 'draft',       iconColor: 'var(--text-muted)',  bg: 'var(--surface-sub)' },
  LOCKED:    { label: 'Locked',    badge: 'amber',   icon: 'lock',        iconColor: 'var(--warning)',     bg: 'var(--warning-light)' },
  PUBLISHED: { label: 'Scheduled', badge: 'blue',    icon: 'event',       iconColor: 'var(--accent)',      bg: 'var(--accent-light)' },
  LIVE:      { label: 'Live',      badge: 'green',   icon: 'sensors',     iconColor: 'var(--success)',     bg: 'var(--success-light)' },
  COMPLETED: { label: 'Done',      badge: 'purple',  icon: 'task_alt',    iconColor: 'var(--accent)',      bg: 'var(--accent-light)' }, // Use accent for purple fallback
  ARCHIVED:  { label: 'Archived',  badge: 'default', icon: 'archive',     iconColor: 'var(--text-muted)',  bg: 'var(--surface-sub)' },
};

function EmptyExams({ canCreate, onCreateClick }: { canCreate: boolean; onCreateClick: () => void }) {
  return (
    <div className="card py-14 text-center" style={{ background: 'var(--surface)', borderColor: 'var(--card-border)' }}>
      <EmptyExamsIllustration className="w-28 h-28 mx-auto mb-4" />
      <p style={{ color: 'var(--text-sub)' }} className="text-[15px] font-semibold">No exams yet</p>
      <p style={{ color: 'var(--text-muted)' }} className="text-[13px] mt-1">
        {canCreate ? 'Create the first question paper for this group.' : 'No exams have been scheduled yet.'}
      </p>
      {canCreate && (
        <div className="mt-5">
          <Button size="sm" variant="primary" onClick={onCreateClick}>
            <Icon name="add" size={16} />
            Create Exam
          </Button>
        </div>
      )}
    </div>
  );
}

function SubjectDots({ sections }: { sections?: { subject: string; questions: any[] }[] }) {
  if (!sections?.length) return null;
  const colors: Record<string, string> = {
    PHYSICS:   'bg-blue-400',
    CHEMISTRY: 'bg-emerald-400',
    MATHS:     'bg-purple-400',
    BIOLOGY:   'bg-teal-400',
  };
  return (
    <div className="flex items-center gap-1">
      {sections.map(s => (
        <span
          key={s.subject}
          title={s.subject}
          className={`w-2 h-2 rounded-full ${colors[s.subject] || 'bg-zinc-300'}`}
        />
      ))}
    </div>
  );
}

export function ExamsPage() {
  const { classId, group } = useParams<{ classId: string; group: string }>();
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'exams' | 'sections'>(classId && group ? 'sections' : 'exams');
  const [sections, setSections] = useState<PortalSection[]>([]);
  const [classStrength, setClassStrength] = useState<number>(40);
  const [isEditingStrength, setIsEditingStrength] = useState(false);
  const [tempStrength, setTempStrength] = useState<number>(40);
  const [staff, setStaff] = useState<any[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [className, setClassName] = useState<string>('');
  const [academicYear, setAcademicYear] = useState<string>('');
  const [exportingSection, setExportingSection] = useState<string | null>(null);
  
  // Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [printExam, setPrintExam] = useState<PrintableExam | null>(null);
  const [loadingPaperId, setLoadingPaperId] = useState<string | null>(null);

  const handleOpenPrintPaper = async (e: React.MouseEvent, examId: string) => {
    e.stopPropagation();
    setLoadingPaperId(examId);
    try {
      const res = await api.get(`/exams/${examId}`);
      setPrintExam(res.data.exam);
    } catch {
      toast.error('Failed to load exam paper');
    } finally {
      setLoadingPaperId(null);
    }
  };

  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.role === 'STUDENT') { navigate('/dashboard', { replace: true }); return; }
    setActiveTab(classId && group ? 'sections' : 'exams');
    fetchExams();
    fetchStaff();
    if (classId && group) fetchSections();
  }, [classId, group, user]);

  const fetchExams = async () => {
    try {
      const url = classId && group ? `/exams?classId=${classId}&group=${group}` : '/exams';
      const res = await api.get(url);
      setExams(res.data.exams);
    } catch {
      toast.error('Failed to load exams');
    } finally {
      setLoading(false);
    }
  };

  const fetchStaff = async () => {
    try {
      const res = await api.get('/teachers/staff');
      setStaff(res.data.staff || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSections = async () => {
    if (!classId || !group) return;
    setStudentsLoading(true);
    try {
      const res = await api.get(`/classes/${classId}/students?group=${group}`);
      setSections(res.data.sections || []);
      setClassStrength(res.data.classStrength || 40);
      setTempStrength(res.data.classStrength || 40);
      setClassName(res.data.className || '');
      setAcademicYear(res.data.academicYear || '');
    } catch {
      toast.error('Failed to load sections roster');
    } finally {
      setStudentsLoading(false);
    }
  };

  const updateClassConfig = async (strength?: number, sectionName?: string, coordinatorCpId?: string | null) => {
    try {
      await api.patch(`/classes/${classId}/config`, { group, classStrength: strength, sectionName, coordinatorCpId });
      toast.success('Configuration updated');
      fetchSections();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to update config');
    }
  };

  const handleExportSection = async (e: React.MouseEvent, sectionName: string) => {
    e.stopPropagation();
    setExportingSection(sectionName);
    try {
      const response = await api.get(`/classes/${classId}/export?group=${group}&sectionName=${sectionName}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      
      const fileName = `${className}_${academicYear}_${group}_Sec_${sectionName}.xlsx`.replace(/ /g, '_');
      link.setAttribute('download', fileName);
      
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Exported Section ${sectionName}`);
    } catch (error) {
      console.error(error);
      toast.error('Failed to export section');
    } finally {
      setExportingSection(null);
    }
  };

  const formatDate = (dateStr: string) =>
    new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const canCreate = user?.role === 'ADMIN' || user?.role === 'TEACHER' || user?.role === 'ASSISTANT';

  return (
    <DashboardLayout>
      <div className="space-y-5 animate-fade-in">

        {/* Header */}
        <div className="flex items-center gap-3 justify-between flex-wrap">
          <div className="flex items-center gap-3">
            {classId && (
              <button
                type="button"
                onClick={() => navigate('/classes')}
                aria-label="Back to batches"
                className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-on-surface leading-none">
                {className ? `${className} (${group})` : (group ? `${group} Group` : 'Exams')}
              </h1>
              <p className="text-[13.5px] text-on-surface-variant mt-1.5">
                {academicYear ? `Session: ${academicYear} · ` : ''}
                {classId ? 'Manage sections, students, and exam schedules.' : 'All exams and question papers.'}
              </p>
            </div>
          </div>
          {canCreate && activeTab === 'exams' && (
            <Button variant="primary" size="md" onClick={() => navigate(`/exams/create${classId && group ? `?classId=${classId}&group=${group}` : ''}`)}>
              <Icon name="add" size={16} />
              New Exam
            </Button>
          )}
        </div>

        {/* Tabs */}
        {classId && group && (
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-surface-container border border-outline-variant/60">
            {(['sections', 'exams'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-all capitalize cursor-pointer ${
                  activeTab === tab
                    ? 'bg-primary text-on-primary shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        )}

        {/* Sections Tab */}
        {activeTab === 'sections' ? (
          studentsLoading ? (
            <LoadingSpinner fullPage />
          ) : sections.length === 0 ? (
            <div className="card py-16 text-center">
              <Icon name="group" size={36} className="text-on-surface-variant opacity-40 mx-auto mb-3" />
              <p className="text-[14px] font-semibold text-on-surface">No students found</p>
              <p className="text-[12.5px] text-on-surface-variant mt-1">No verified CET students registered in this group.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Class Config Card */}
              <div className="card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-[15px] font-bold text-on-surface">Class Capacity</p>
                  <p className="text-[13px] text-on-surface-variant mt-0.5">
                    Physical seating capacity for automatic student partitioning.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isEditingStrength ? (
                    <>
                      <input
                        type="number"
                        value={tempStrength}
                        onChange={e => setTempStrength(parseInt(e.target.value) || 0)}
                        className="form-input w-24 text-center"
                        min={1}
                      />
                      <Button size="sm" variant="primary" onClick={() => { setIsEditingStrength(false); updateClassConfig(tempStrength); }}>
                        Save
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setIsEditingStrength(false)}>Cancel</Button>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-[13px] px-3.5 py-1.5 rounded-full bg-surface-container text-on-surface font-semibold tabular-nums">
                        {classStrength} seats
                      </span>
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => setIsEditingStrength(true)}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                          title="Edit seating capacity"
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Section Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 stagger">
                {sections.map(section => {
                  const coordinatorName = section.coordinatorCpId
                    ? staff.find(s => s.cpId === section.coordinatorCpId)?.name || section.coordinatorCpId
                    : null;

                  return (
                    <div
                      key={section.sectionName}
                      onClick={() => navigate(`/classes/${classId}/group/${group}/section/${section.sectionName}`)}
                      className="card card-hover cursor-pointer group overflow-hidden"
                    >
                      {/* Section Header */}
                      <div className="px-5 py-4 border-b border-outline-variant/65 bg-surface-container-low/50 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-2xl bg-primary text-on-primary flex items-center justify-center font-extrabold text-[15px] shrink-0">
                            {section.sectionName}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[15px] font-bold text-on-surface leading-tight">
                              Section {section.sectionName}
                            </p>
                            <p className="text-[12px] text-on-surface-variant mt-0.5 tabular-nums">
                              {section.students.length} {section.students.length === 1 ? 'student' : 'students'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleExportSection(e, section.sectionName)}
                            disabled={exportingSection === section.sectionName}
                            title="Export Section Students"
                            className="w-8 h-8 rounded-full bg-surface-container-lowest border border-outline-variant flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
                          >
                            {exportingSection === section.sectionName ? (
                              <div className="w-3.5 h-3.5 border-2 border-on-surface-variant border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <Icon name="file_download" size={16} />
                            )}
                          </button>
                          <div className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant group-hover:translate-x-0.5 group-hover:text-on-surface transition-all">
                            <Icon name="chevron_right" size={18} />
                          </div>
                        </div>
                      </div>

                      <div className="p-5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant mb-2">
                          Invigilator / Coordinator
                        </p>
                        {canCreate ? (
                          <select
                            value={section.coordinatorCpId || ''}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => updateClassConfig(undefined, section.sectionName, e.target.value || null)}
                            className="form-select"
                          >
                            <option value="">— Unassigned —</option>
                            {staff.map(s => (
                              <option key={s.cpId} value={s.cpId}>{s.name} ({s.cpId})</option>
                            ))}
                          </select>
                        ) : (
                          <div className="flex items-center gap-2 text-[14px] font-medium text-on-surface">
                            <Icon
                              name="verified_user"
                              size={16}
                              className={coordinatorName ? 'text-emerald-500' : 'text-on-surface-variant'}
                            />
                            {coordinatorName || 'Not Assigned'}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        ) : (
          /* ── Exams Tab ── */
          loading ? (
            <LoadingSpinner fullPage />
          ) : exams.length === 0 ? (
            <EmptyExams canCreate={canCreate} onCreateClick={() => navigate(`/exams/create${classId && group ? `?classId=${classId}&group=${group}` : ''}`)} />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative w-full sm:w-72">
                  <Icon name="search" size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search exams…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-container-lowest border border-outline-variant text-[13px] text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary transition-all"
                  />
                </div>
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-surface-container border border-outline-variant/60 overflow-x-auto no-scrollbar">
                  {['ALL', 'DRAFT', 'PUBLISHED', 'LIVE', 'COMPLETED'].map(status => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all capitalize whitespace-nowrap cursor-pointer ${
                        statusFilter === status
                          ? 'bg-primary text-on-primary shadow-xs'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {status === 'ALL' ? 'All Exams' : status.toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="table-shell stagger">
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Exam</th>
                        <th>Class · Group</th>
                        <th>Subjects</th>
                        <th>Scheduled</th>
                        <th>Duration</th>
                        <th>Status</th>
                        <th className="text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exams
                        .filter(exam => {
                          const matchesSearch = exam.title.toLowerCase().includes(searchQuery.toLowerCase());
                          const matchesStatus = statusFilter === 'ALL' || exam.status === statusFilter;
                          return matchesSearch && matchesStatus;
                        })
                        .map(exam => {
                        const st = STATUS_CONFIG[exam.status] || STATUS_CONFIG.DRAFT;
                        const totalQ = (exam as any).totalQuestions ?? (exam.sections?.reduce((sum, s) => sum + (s.questions?.length || 0), 0) ?? 0);
                        return (
                          <tr
                            key={exam._id}
                            onClick={() => navigate(`/exams/${exam._id}`)}
                            className="cursor-pointer group"
                          >
                            <td>
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-outline-variant/50" style={{ background: st.bg }}>
                                  <Icon name={st.icon} size={17} style={{ color: st.iconColor }} />
                                </div>
                                <div>
                                  <p className="font-semibold text-[13.5px] text-on-surface">{exam.title}</p>
                                  <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-on-surface-variant mt-0.5">
                                    {totalQ > 0 && <span>{totalQ} questions</span>}
                                    {totalQ > 0 && exam.createdByFields && <span>·</span>}
                                    {exam.createdByFields && (
                                      <span title={`CP ID: ${exam.createdByFields.cpId}`}>
                                        By {exam.createdByFields.name}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="text-on-surface font-medium">{exam.className}</span>
                              {exam.group && <Badge variant="default" size="sm" className="ml-2">{exam.group}</Badge>}
                            </td>
                            <td>
                              <SubjectDots sections={exam.sections} />
                            </td>
                            <td className="font-mono text-[12px]">
                              {exam.scheduledAt ? (
                                <span className="text-on-surface">{formatDate(exam.scheduledAt)}</span>
                              ) : (
                                <span className="text-on-surface-variant/50">—</span>
                              )}
                            </td>
                            <td className="text-on-surface-variant tabular-nums">{exam.duration} min</td>
                            <td>
                              {exam.status === 'LIVE' ? (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-error-container text-on-error-container">
                                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                                  Live
                                </span>
                              ) : (
                                <Badge variant={st.badge} size="sm">{st.label}</Badge>
                              )}
                            </td>
                            <td className="text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {totalQ > 0 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={loadingPaperId === exam._id}
                                    onClick={e => handleOpenPrintPaper(e, exam._id)}
                                    title="Download exam paper with answers"
                                  >
                                    <Printer size={13} />
                                    {loadingPaperId === exam._id ? 'Loading…' : 'Paper'}
                                  </Button>
                                )}
                                {exam.status === 'COMPLETED' && (
                                  <Button variant="outline" size="sm" onClick={e => { e.stopPropagation(); navigate(`/exams/${exam._id}/results`); }}>
                                    <Icon name="leaderboard" size={14} />
                                    Results
                                  </Button>
                                )}
                                <Icon name="chevron_right" size={17} className="text-on-surface-variant group-hover:translate-x-0.5 transition-transform" />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        )}
      </div>

      <ExamPaperPrintModal
        isOpen={Boolean(printExam)}
        onClose={() => setPrintExam(null)}
        exam={printExam}
      />
    </DashboardLayout>
  );
}
