import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Loader2, ArrowLeft, Clock, Calendar, Users, ChevronRight,
  BookOpen, Info, Plus, Minus, AlertTriangle, Check, FileText, ShieldCheck
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import toast from 'react-hot-toast';

type AcademicClass = {
  id: string;
  name: string;
  academicYear: string;
  pcm: { classStrength: number; sections: { sectionName: string; coordinatorCpId?: string }[] };
  pcb: { classStrength: number; sections: { sectionName: string; coordinatorCpId?: string }[] };
};

const DURATION_PRESETS = [
  { label: '60 min', sub: '1 hr', value: 60 },
  { label: '90 min', sub: '1.5 hr', value: 90 },
  { label: '120 min', sub: '2 hr', value: 120 },
  { label: '180 min', sub: '3 hr', value: 180 },
];

const LOGIN_WINDOW_PRESETS = [0, 10, 15, 30];

export function CreateExam() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initClassId = searchParams.get('classId');
  const initGroup = searchParams.get('group');

  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    classIds: initClassId ? [initClassId] : ([] as string[]),
    groups: initGroup ? [initGroup] : (['PCM'] as string[]),
    duration: 180,
    scheduledAt: '',
    loginWindowMinutes: 15,
    defaultMarks: 4,
    defaultNegativeMarks: 1,
    coordinatorCpId: '',
    maxTabSwitches: 3,
    shuffleOptions: true,
  });

  useEffect(() => {
    Promise.all([api.get('/classes'), api.get('/teachers/staff')])
      .then(([classesRes, staffRes]) => {
        setClasses(classesRes.data.classes || []);
        if (classesRes.data.classes?.length > 0 && !initClassId) {
          setForm((p) => ({ ...p, classIds: [classesRes.data.classes[0].id] }));
        }
        setStaff(staffRes.data.staff || []);
      })
      .catch(() => toast.error('Failed to load initial data'))
      .finally(() => setLoading(false));
  }, [initClassId]);

  const set = (key: keyof typeof form, value: any) => setForm((p) => ({ ...p, [key]: value }));

  const toggleClass = (id: string) => {
    setForm((p) => ({
      ...p,
      classIds: p.classIds.includes(id)
        ? p.classIds.filter((c) => c !== id)
        : [...p.classIds, id],
    }));
  };

  const toggleGroup = (g: string) => {
    setForm((p) => ({
      ...p,
      groups: p.groups.includes(g) ? p.groups.filter((grp) => grp !== g) : [...p.groups, g],
    }));
  };

  const selectedClasses = useMemo(
    () => classes.filter((c) => form.classIds.includes(c.id)),
    [classes, form.classIds]
  );

  const sections = useMemo(() => {
    return selectedClasses.flatMap((c) =>
      form.groups.flatMap((g) => {
        const config = g === 'PCM' ? c.pcm : c.pcb;
        return config?.sections?.map((s) => ({ ...s, className: c.name, group: g })) || [];
      })
    );
  }, [selectedClasses, form.groups]);

  const paperCount = form.classIds.length * form.groups.length;
  const assignedCount = sections.filter((s) => Boolean(s.coordinatorCpId)).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Please enter an exam title');
      return;
    }
    if (form.classIds.length === 0) {
      toast.error('Please select at least one batch');
      return;
    }
    if (form.groups.length === 0) {
      toast.error('Please select at least one stream');
      return;
    }

    setSaving(true);
    try {
      const createdExams = [];
      for (const cid of form.classIds) {
        for (const g of form.groups) {
          const payload = {
            ...form,
            classId: cid,
            group: g,
            scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
          };
          const res = await api.post('/exams', payload);
          createdExams.push(res.data.exam);
        }
      }
      toast.success(`${createdExams.length} Exam${createdExams.length > 1 ? 's' : ''} created!`);
      if (createdExams.length === 1) {
        navigate(`/exams/${createdExams[0]._id}`);
      } else if (initClassId && initGroup) {
        navigate(`/classes/${initClassId}/group/${initGroup}`);
      } else {
        navigate(`/exams`);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to create exam');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex flex-col items-center justify-center py-28 gap-3">
          <Loader2 className="animate-spin text-on-surface-variant" size={28} />
          <span className="text-sm text-on-surface-variant font-medium">
            Loading batches & faculty…
          </span>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
        {/* ── Header ──────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Go back"
              className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-on-surface leading-none">
                Create New Exam
              </h1>
              <p className="text-[13.5px] text-on-surface-variant mt-1.5">
                Configure paper identity, target batches, marking rules, and lobby timing.
              </p>
            </div>
          </div>

          {paperCount > 0 && (
            <Badge variant="default" size="md" dot>
              Will generate {paperCount} {paperCount === 1 ? 'paper' : 'papers'}
            </Badge>
          )}
        </div>

        {/* ── Studio 2-Column Layout ──────────────────────────────────── */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Form Column */}
          <div className="lg:col-span-7 space-y-5">
            {/* 1. Exam Title */}
            <section className="card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                  <FileText size={14} />
                  Exam Identity
                </label>
                <span className="text-[11px] font-semibold text-on-surface-variant">Required</span>
              </div>

              <input
                required
                autoFocus
                type="text"
                placeholder="e.g. Major Test 04 — Full Syllabus Mock"
                value={form.title}
                onChange={(e) => set('title', e.target.value)}
                className="w-full px-4 py-3.5 rounded-2xl bg-surface-container-low border border-outline-variant text-[16px] font-semibold text-on-surface placeholder:text-on-surface-variant/45 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all"
              />
              <p className="text-[12px] text-on-surface-variant">
                Students will see this title on their dashboard, admit lobby, and scorecards.
              </p>
            </section>

            {/* 2. Target Batches & Streams */}
            <section className="card p-5 sm:p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                    <Users size={14} />
                    Target Batches
                  </label>
                  <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                    {form.classIds.length} selected
                  </span>
                </div>

                {classes.length === 0 ? (
                  <div className="text-sm text-on-surface-variant bg-surface-container-low border border-outline-variant/60 rounded-2xl px-4 py-3.5 font-medium">
                    No CET classes found in the Finance System.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {classes.map((cls) => {
                      const active = form.classIds.includes(cls.id);
                      return (
                        <button
                          key={cls.id}
                          type="button"
                          onClick={() => toggleClass(cls.id)}
                          className={`flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer active:scale-[0.99] ${
                            active
                              ? 'bg-primary border-primary text-on-primary shadow-xs'
                              : 'bg-surface-container-low/65 border-outline-variant/75 text-on-surface hover:bg-surface-container'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[14px] truncate">{cls.name}</p>
                            <p
                              className={`text-[11.5px] mt-0.5 ${
                                active ? 'opacity-80' : 'text-on-surface-variant'
                              }`}
                            >
                              AY {cls.academicYear}
                            </p>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              active
                                ? 'bg-on-primary text-primary'
                                : 'border border-outline-variant bg-surface-container-lowest'
                            }`}
                          >
                            {active && <Check size={12} strokeWidth={3} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border-t border-outline-variant/60 pt-5">
                <div className="flex items-center justify-between mb-3">
                  <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                    <BookOpen size={14} />
                    Subject Stream
                  </label>
                  <span className="text-[11px] font-semibold text-on-surface-variant">
                    Multi-select enabled
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(['PCM', 'PCB'] as const).map((g) => {
                    const active = form.groups.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => toggleGroup(g)}
                        className={`p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer active:scale-[0.99] flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-primary border-primary text-on-primary shadow-xs'
                            : 'bg-surface-container-low/65 border-outline-variant/75 text-on-surface hover:bg-surface-container'
                        }`}
                      >
                        <div>
                          <span className="font-extrabold text-[15px] block leading-none">
                            {g}
                          </span>
                          <span
                            className={`block text-[11px] font-medium mt-1.5 ${
                              active ? 'opacity-80' : 'text-on-surface-variant'
                            }`}
                          >
                            {g === 'PCM' ? 'Phy · Chem · Maths' : 'Phy · Chem · Bio'}
                          </span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-on-primary text-primary'
                              : 'border border-outline-variant bg-surface-container-lowest'
                          }`}
                        >
                          {active && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 3. Duration & Marking Scheme */}
            <section className="card p-5 sm:p-6 space-y-5">
              <div>
                <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant mb-3">
                  <Clock size={14} />
                  Exam Duration
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                  {DURATION_PRESETS.map((p) => {
                    const active = form.duration === p.value;
                    return (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => set('duration', p.value)}
                        className={`py-2.5 px-3 rounded-2xl text-center transition-all border cursor-pointer ${
                          active
                            ? 'bg-primary border-primary text-on-primary shadow-xs'
                            : 'bg-surface-container-low/65 border-outline-variant/75 text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                        }`}
                      >
                        <span className="block text-[13.5px] font-bold">{p.label}</span>
                        <span className="block text-[10.5px] opacity-75">{p.sub}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-3 bg-surface-container-low border border-outline-variant/60 rounded-2xl px-4 py-2.5">
                  <span className="text-[12px] font-semibold text-on-surface-variant">
                    Custom duration
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={10}
                      max={600}
                      value={form.duration}
                      onChange={(e) => set('duration', Math.max(1, Number(e.target.value)))}
                      className="w-20 px-2.5 py-1 rounded-xl bg-surface-container-lowest border border-outline-variant text-right font-bold font-mono text-on-surface text-sm focus:outline-none focus:border-primary"
                    />
                    <span className="text-[12px] font-semibold text-on-surface-variant">min</span>
                  </div>
                </div>
              </div>

              <div className="border-t border-outline-variant/60 pt-5">
                <div className="mb-3">
                  <label className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant block">
                    Default Marking Scheme
                  </label>
                  <p className="text-[12px] text-on-surface-variant mt-1">
                    Applied globally to all newly added questions. Individual questions can override this later.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Correct */}
                  <div className="rounded-2xl p-4 bg-tertiary-container/45 border border-emerald-500/25">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block mb-2.5">
                      Correct Answer
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black text-emerald-600 dark:text-emerald-300">
                          +
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={form.defaultMarks}
                          onChange={(e) => set('defaultMarks', Math.max(1, Number(e.target.value)))}
                          className="w-14 bg-transparent outline-none text-2xl font-black font-mono text-on-surface tabular-nums"
                        />
                        <span className="text-xs font-semibold text-on-surface-variant">marks</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => set('defaultMarks', Math.max(1, form.defaultMarks - 1))}
                          className="w-8 h-8 rounded-full bg-surface-container-lowest/80 border border-outline-variant/60 flex items-center justify-center text-on-surface hover:bg-surface-container-lowest cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => set('defaultMarks', form.defaultMarks + 1)}
                          className="w-8 h-8 rounded-full bg-surface-container-lowest/80 border border-outline-variant/60 flex items-center justify-center text-on-surface hover:bg-surface-container-lowest cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Wrong */}
                  <div className="rounded-2xl p-4 bg-error-container/45 border border-red-500/25">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-error block mb-2.5">
                      Wrong Answer
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black text-error">−</span>
                        <input
                          type="number"
                          min={0}
                          step={0.25}
                          value={form.defaultNegativeMarks}
                          onChange={(e) =>
                            set('defaultNegativeMarks', Math.max(0, Number(e.target.value)))
                          }
                          className="w-14 bg-transparent outline-none text-2xl font-black font-mono text-on-surface tabular-nums"
                        />
                        <span className="text-xs font-semibold text-on-surface-variant">marks</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            set(
                              'defaultNegativeMarks',
                              Math.max(0, Number((form.defaultNegativeMarks - 0.25).toFixed(2)))
                            )
                          }
                          className="w-8 h-8 rounded-full bg-surface-container-lowest/80 border border-outline-variant/60 flex items-center justify-center text-on-surface hover:bg-surface-container-lowest cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            set(
                              'defaultNegativeMarks',
                              Number((form.defaultNegativeMarks + 0.25).toFixed(2))
                            )
                          }
                          className="w-8 h-8 rounded-full bg-surface-container-lowest/80 border border-outline-variant/60 flex items-center justify-center text-on-surface hover:bg-surface-container-lowest cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 4. Schedule & Lobby Window */}
            <section className="card p-5 sm:p-6 space-y-5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                    <Calendar size={14} />
                    Schedule Date & Time
                  </label>
                  {form.scheduledAt ? (
                    <button
                      type="button"
                      onClick={() => set('scheduledAt', '')}
                      className="text-[11.5px] font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer"
                    >
                      Clear
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-on-surface-variant">
                      Optional
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-on-surface-variant mb-3">
                  Leave empty to save as Draft, or schedule a start time now (editable until published).
                </p>
                <input
                  type="datetime-local"
                  value={form.scheduledAt}
                  onChange={(e) => set('scheduledAt', e.target.value)}
                  className="form-input font-mono text-[13.5px]"
                />
              </div>

              <div className="border-t border-outline-variant/60 pt-5">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Pre-Exam Lobby Window
                  </label>
                  <Badge variant="default" size="sm">
                    Recommended 15 min
                  </Badge>
                </div>
                <p className="text-[12px] text-on-surface-variant mb-3.5 leading-relaxed">
                  Minutes before start time when students can join the waiting lobby before auto-start.
                </p>

                <div className="flex flex-wrap items-center gap-2 mb-3">
                  {LOGIN_WINDOW_PRESETS.map((mins) => {
                    const active = form.loginWindowMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => set('loginWindowMinutes', mins)}
                        className={`px-3.5 py-2 rounded-full text-[12.5px] font-semibold transition-all border cursor-pointer ${
                          active
                            ? 'bg-primary border-primary text-on-primary'
                            : 'bg-surface-container-low border-outline-variant/75 text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                        }`}
                      >
                        {mins === 0 ? 'Exact start' : `${mins} min`}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      set('loginWindowMinutes', Math.max(0, form.loginWindowMinutes - 5))
                    }
                    className="w-10 h-10 rounded-full bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface transition-colors cursor-pointer shrink-0"
                  >
                    <Minus size={15} />
                  </button>
                  <div className="flex-1 bg-surface-container-low border border-outline-variant/70 rounded-2xl px-4 py-2.5 flex items-center justify-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={form.loginWindowMinutes}
                      onChange={(e) =>
                        set('loginWindowMinutes', Math.min(60, Math.max(0, Number(e.target.value))))
                      }
                      className="w-12 bg-transparent outline-none font-black font-mono text-on-surface text-lg text-center tabular-nums"
                    />
                    <span className="text-[12.5px] font-medium text-on-surface-variant">
                      minutes before start
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      set('loginWindowMinutes', Math.min(60, form.loginWindowMinutes + 5))
                    }
                    className="w-10 h-10 rounded-full bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface transition-colors cursor-pointer shrink-0"
                  >
                    <Plus size={15} />
                  </button>
                </div>

                {form.loginWindowMinutes > 0 && form.scheduledAt && (
                  <div className="mt-3.5 rounded-2xl bg-surface-container-low border border-outline-variant px-4 py-3 flex items-center gap-2.5">
                    <Info size={15} className="text-on-surface shrink-0" />
                    <p className="text-[12.5px] text-on-surface-variant">
                      Lobby opens at{' '}
                      <span className="font-bold text-on-surface font-mono">
                        {new Date(
                          new Date(form.scheduledAt).getTime() - form.loginWindowMinutes * 60000
                        ).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>{' '}
                      · Exam starts at{' '}
                      <span className="font-bold text-on-surface font-mono">
                        {new Date(form.scheduledAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </p>
                  </div>
                )}

                {/* Anti-Cheat Proctoring Controls */}
                <div className="mt-4 pt-4 border-t border-outline-variant/65 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-[12px] font-bold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-on-surface" />
                      Proctoring &amp; Anti-Cheat
                    </p>
                    <Badge variant="default" size="sm">Recommended: 3 strikes</Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-surface-container-low border border-outline-variant/70 p-3.5 space-y-2">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant block">
                        Max Security Strikes
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 5].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => set('maxTabSwitches', cnt)}
                            className={`flex-1 h-9 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                              form.maxTabSwitches === cnt
                                ? 'bg-primary border-primary text-on-primary'
                                : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant hover:text-on-surface'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-on-surface-variant">
                        Auto-submits immediately on violation #{form.maxTabSwitches}.
                      </p>
                    </div>

                    <label className="rounded-2xl bg-surface-container-low border border-outline-variant/70 p-3.5 flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.shuffleOptions}
                        onChange={(e) => set('shuffleOptions', e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-[var(--md-sys-color-primary)]"
                      />
                      <span className="text-[12px] text-on-surface-variant leading-snug">
                        <strong className="text-on-surface font-semibold block">
                          Shuffle A/B/C/D options per student
                        </strong>
                        Stops whispering or texting option letters between nearby phones.
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </section>

            {/* 5. Assigned Coordinators */}
            <section className="card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                  <ShieldCheck size={14} />
                  Section Coordinators
                </label>
                <Badge variant="default" size="sm">
                  Class Based
                </Badge>
              </div>
              <p className="text-[12.5px] text-on-surface-variant leading-relaxed">
                Coordinators are pulled automatically from each batch section to invigilate live sessions.
              </p>

              {selectedClasses.length === 0 ? (
                <div className="rounded-2xl bg-surface-container-low border border-outline-variant/60 px-4 py-5 text-center text-[13px] text-on-surface-variant">
                  Select a batch above to preview assigned coordinators.
                </div>
              ) : sections.length === 0 ? (
                <div className="rounded-2xl bg-warning-container/40 border border-amber-500/30 px-4 py-4 text-center space-y-1">
                  <p className="text-[13px] font-semibold text-on-surface">
                    No sections partitioned yet
                  </p>
                  <p className="text-[12px] text-on-surface-variant">
                    Configure class capacity inside Batch Management to assign invigilators.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {sections.map((section, idx) => {
                    const coordName = section.coordinatorCpId
                      ? staff.find((s) => s.cpId === section.coordinatorCpId)?.name ||
                        section.coordinatorCpId
                      : null;

                    return (
                      <div
                        key={`${section.className}-${section.group}-${section.sectionName}-${idx}`}
                        className="rounded-2xl border border-outline-variant/70 bg-surface-container-low/65 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant truncate">
                            {section.className} · {section.group} · Sec {section.sectionName}
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              coordName ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                        </div>
                        {coordName ? (
                          <div>
                            <p className="font-bold text-[13.5px] text-on-surface truncate">
                              {coordName}
                            </p>
                            <p className="text-[11px] font-mono text-on-surface-variant mt-0.5">
                              {section.coordinatorCpId}
                            </p>
                          </div>
                        ) : (
                          <p className="text-[12px] font-semibold text-warning flex items-center gap-1.5">
                            <AlertTriangle size={13} /> Unassigned
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {sections.some((s) => !s.coordinatorCpId) && (
                <div className="rounded-2xl bg-warning-container/45 border border-amber-500/30 px-4 py-2.5 flex items-center gap-2 text-[12px] font-medium text-on-warning-container">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>
                    Some sections do not have a coordinator yet. You can still create the paper and assign one later.
                  </span>
                </div>
              )}
            </section>
          </div>

          {/* Right Sticky Blueprint Summary */}
          <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
            <div className="card p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant/60 pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Paper Blueprint
                  </p>
                  <h2 className="text-[17px] font-bold text-on-surface mt-0.5 truncate max-w-[260px]">
                    {form.title.trim() || 'Untitled Exam'}
                  </h2>
                </div>
                <div className="w-10 h-10 rounded-2xl bg-surface-container flex items-center justify-center text-on-surface font-extrabold text-[14px] tabular-nums shrink-0">
                  {paperCount}×
                </div>
              </div>

              <div className="space-y-3 text-[13px]">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-on-surface-variant">Batches</span>
                  <span className="font-semibold text-on-surface text-right">
                    {selectedClasses.length > 0
                      ? selectedClasses.map((c) => c.name).join(', ')
                      : 'None selected'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">Streams</span>
                  <span className="font-semibold text-on-surface">
                    {form.groups.length > 0 ? form.groups.join(' · ') : 'None selected'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">Duration</span>
                  <span className="font-semibold font-mono text-on-surface tabular-nums">
                    {form.duration} min
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">Marking</span>
                  <span className="font-semibold font-mono text-on-surface tabular-nums">
                    +{form.defaultMarks} / −{form.defaultNegativeMarks}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">Schedule</span>
                  <span className="font-semibold text-on-surface text-right">
                    {form.scheduledAt
                      ? new Date(form.scheduledAt).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Save as Draft'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-on-surface-variant">Lobby Window</span>
                  <span className="font-semibold text-on-surface tabular-nums">
                    {form.loginWindowMinutes === 0
                      ? 'Exact start'
                      : `${form.loginWindowMinutes} min before`}
                  </span>
                </div>
                {sections.length > 0 && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-on-surface-variant">Invigilators</span>
                    <span className="font-semibold text-on-surface tabular-nums">
                      {assignedCount} / {sections.length} ready
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={saving}
                  disabled={saving || form.classIds.length === 0 || form.groups.length === 0 || !form.title.trim()}
                  rightIcon={<ChevronRight size={17} />}
                  className="w-full"
                >
                  {paperCount > 1 ? `Create ${paperCount} Exam Papers` : 'Start Building Paper'}
                </Button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
}
