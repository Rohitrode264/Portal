import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { api } from '../lib/api';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Icon } from '../components/ui/Icon';
import { Badge } from '../components/ui/Badge';
import { CalendarEmptyIllustration } from '../components/ui/Illustrations';
import toast from 'react-hot-toast';

type CalExam = {
  _id: string;
  title: string;
  className: string;
  group: string;
  status: 'DRAFT' | 'LOCKED' | 'PUBLISHED' | 'LIVE' | 'COMPLETED' | 'ARCHIVED';
  duration: number;
  scheduledAt?: string;
};

type ViewMode = 'M' | 'W' | 'D';
type StatusFilter = 'ALL' | 'LIVE' | 'PUBLISHED' | 'COMPLETED';

const STATUS_STYLE: Record<
  string,
  {
    label: string;
    event: string;
    dot: string;
    badge: 'blue' | 'green' | 'red' | 'amber' | 'purple' | 'default';
    rail: string;
  }
> = {
  PUBLISHED: {
    label: 'Scheduled',
    event: 'cal-event-blue',
    dot: 'bg-on-surface',
    badge: 'default',
    rail: 'bg-on-surface',
  },
  LIVE: {
    label: 'Live',
    event: 'cal-event-green',
    dot: 'bg-emerald-500',
    badge: 'green',
    rail: 'bg-emerald-500',
  },
  COMPLETED: {
    label: 'Completed',
    event: 'cal-event-purple',
    dot: 'bg-purple-500',
    badge: 'purple',
    rail: 'bg-purple-500',
  },
  LOCKED: {
    label: 'Locked',
    event: 'cal-event-amber',
    dot: 'bg-amber-500',
    badge: 'amber',
    rail: 'bg-amber-500',
  },
  DRAFT: {
    label: 'Draft',
    event: 'cal-event-amber',
    dot: 'bg-amber-500',
    badge: 'amber',
    rail: 'bg-amber-500',
  },
  ARCHIVED: {
    label: 'Archived',
    event: 'cal-event-blue',
    dot: 'bg-on-surface-variant',
    badge: 'default',
    rail: 'bg-outline',
  },
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateLabel(date: Date) {
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatFullDateLabel(date: Date) {
  return date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function CalendarPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [exams, setExams] = useState<CalExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ViewMode>('M');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [currentDate, setCurrentDate] = useState(() => new Date());

  useEffect(() => {
    fetchExams();
  }, []);

  const fetchExams = async () => {
    try {
      const endpoint = user?.role === 'STUDENT' ? '/student/exams' : '/exams';
      const res = await api.get(endpoint);
      const raw = res.data.exams || [];
      setExams(raw.filter((e: CalExam) => e.scheduledAt));
    } catch {
      toast.error('Failed to load calendar');
    } finally {
      setLoading(false);
    }
  };

  const filteredExams = useMemo(() => {
    if (statusFilter === 'ALL') return exams;
    return exams.filter((e) => e.status === statusFilter);
  }, [exams, statusFilter]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const gridCells: (Date | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(year, month, i + 1)),
  ];
  while (gridCells.length % 7 !== 0) gridCells.push(null);

  const getExamsForDay = (day: Date) =>
    filteredExams
      .filter((e) => e.scheduledAt && isSameDay(new Date(e.scheduledAt), day))
      .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());

  const today = new Date();

  const weekStart = (() => {
    const s = new Date(currentDate);
    s.setDate(s.getDate() - s.getDay());
    s.setHours(0, 0, 0, 0);
    return s;
  })();

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const selectedDayExams = getExamsForDay(currentDate);

  const shiftDate = (dir: 1 | -1) => {
    const d = new Date(currentDate);
    if (view === 'M') d.setMonth(d.getMonth() + dir);
    else if (view === 'W') d.setDate(d.getDate() + dir * 7);
    else d.setDate(d.getDate() + dir);
    setCurrentDate(d);
  };

  const handleExamClick = (exam: CalExam) => {
    if (user?.role === 'STUDENT') navigate(`/live-exam/${exam._id}`);
    else navigate(`/exams/${exam._id}`);
  };

  const upcomingExams = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return filteredExams
      .filter((e) => e.scheduledAt && new Date(e.scheduledAt) >= startOfToday)
      .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime())
      .slice(0, 6);
  }, [filteredExams]);

  const viewTitle =
    view === 'M'
      ? `${MONTHS[month]} ${year}`
      : view === 'W'
      ? `${formatDateLabel(weekDays[0])} — ${formatDateLabel(weekDays[6])}`
      : formatDateLabel(currentDate);

  const counts = useMemo(
    () => ({
      ALL: exams.length,
      LIVE: exams.filter((e) => e.status === 'LIVE').length,
      PUBLISHED: exams.filter((e) => e.status === 'PUBLISHED').length,
      COMPLETED: exams.filter((e) => e.status === 'COMPLETED').length,
    }),
    [exams]
  );

  return (
    <DashboardLayout>
      <div className="space-y-5 animate-fade-in">
        {/* ── Top Header & Toolbar ─────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                <Icon name="calendar_month" size={18} filled />
              </div>
              <div>
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-on-surface leading-none">
                  Exam Calendar
                </h1>
                <p className="text-[13px] text-on-surface-variant mt-1">
                  Track scheduled papers, live windows, and completed sessions.
                </p>
              </div>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Period navigation */}
            <div className="inline-flex items-center rounded-full bg-surface-container-lowest border border-outline-variant p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => shiftDate(-1)}
                aria-label="Previous period"
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer"
              >
                <Icon name="chevron_left" size={18} />
              </button>
              <button
                type="button"
                onClick={() => setCurrentDate(new Date())}
                className="px-3 h-8 rounded-full text-[12.5px] font-semibold text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => shiftDate(1)}
                aria-label="Next period"
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer"
              >
                <Icon name="chevron_right" size={18} />
              </button>
            </div>

            {/* Segmented M / W / D */}
            <div className="inline-flex items-center rounded-full bg-surface-container p-1 border border-outline-variant/60">
              {(
                [
                  { id: 'M', label: 'Month' },
                  { id: 'W', label: 'Week' },
                  { id: 'D', label: 'Day' },
                ] as const
              ).map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`px-3.5 h-8 rounded-full text-[12.5px] font-semibold transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-primary text-on-primary shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="sm:hidden">{item.id}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── Period Banner + Quick Status Filter Pills ────────────────── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface-container-lowest border border-outline-variant/80 rounded-2xl px-4 py-3 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] sm:text-[18px] font-bold text-on-surface tracking-tight">
              {viewTitle}
            </h2>
            <span className="text-[11.5px] font-semibold px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant tabular-nums">
              {filteredExams.length} {filteredExams.length === 1 ? 'exam' : 'exams'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'LIVE', label: 'Live' },
                { id: 'PUBLISHED', label: 'Scheduled' },
                { id: 'COMPLETED', label: 'Completed' },
              ] as const
            ).map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                    active
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-low text-on-surface-variant border-transparent hover:bg-surface-container hover:text-on-surface'
                  }`}
                >
                  {f.id === 'LIVE' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                  {f.label}
                  <span
                    className={`text-[10.5px] tabular-nums ${
                      active ? 'opacity-80' : 'text-on-surface-variant/75'
                    }`}
                  >
                    {counts[f.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Main Split: Calendar Grid + Agenda Rail ──────────────────── */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Calendar Canvas */}
          <div className="xl:col-span-8 min-w-0">
            {loading ? (
              <div className="card p-20 flex flex-col items-center justify-center gap-3">
                <span
                  className="material-symbols-outlined animate-spin text-on-surface-variant"
                  style={{ fontSize: 28 }}
                >
                  progress_activity
                </span>
                <p className="text-xs font-medium text-on-surface-variant">
                  Loading schedule…
                </p>
              </div>
            ) : view === 'M' ? (
              /* ── MONTH VIEW ── */
              <div className="card overflow-hidden">
                <div className="overflow-x-auto no-scrollbar">
                  <div className="min-w-[640px]">
                    {/* Day headers */}
                    <div className="grid grid-cols-7 border-b border-outline-variant bg-surface-container-low/75">
                      {DAYS.map((d, idx) => (
                        <div
                          key={d}
                          className={`py-3 text-center text-[11px] font-bold uppercase tracking-wider ${
                            idx === 0
                              ? 'text-error/80'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {d}
                        </div>
                      ))}
                    </div>

                    {/* Grid cells */}
                    <div className="grid grid-cols-7">
                      {gridCells.map((day, idx) => {
                        const isLastRow = idx >= gridCells.length - 7;
                        const isLastCol = idx % 7 === 6;
                        const borderCls = `${!isLastCol ? 'border-r' : ''} ${
                          !isLastRow ? 'border-b' : ''
                        } border-outline-variant/60`;

                        if (!day) {
                          return (
                            <div
                              key={`empty-${idx}`}
                              className={`h-28 p-2 bg-surface-container-low/40 ${borderCls}`}
                            />
                          );
                        }

                        const dayExamsList = getExamsForDay(day);
                        const isToday = isSameDay(day, today);
                        const isSelected = isSameDay(day, currentDate);
                        const isWeekend = day.getDay() === 0;

                        return (
                          <div
                            key={day.toISOString()}
                            onClick={() => setCurrentDate(day)}
                            onDoubleClick={() => {
                              setCurrentDate(day);
                              setView('D');
                            }}
                            className={`h-28 p-2 cursor-pointer transition-colors relative group ${borderCls} ${
                              isSelected
                                ? 'bg-primary/[0.04] dark:bg-white/[0.04]'
                                : isWeekend
                                ? 'bg-surface-container-low/25 hover:bg-surface-container-low/70'
                                : 'hover:bg-surface-container-low/60'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <span
                                className={`w-7 h-7 flex items-center justify-center rounded-full text-[12px] font-bold transition-all ${
                                  isToday
                                    ? 'bg-primary text-on-primary shadow-xs'
                                    : isSelected
                                    ? 'bg-primary-container text-on-primary-container ring-1 ring-outline/40'
                                    : 'text-on-surface group-hover:bg-surface-container'
                                }`}
                              >
                                {day.getDate()}
                              </span>
                              {dayExamsList.length > 0 && (
                                <span className="text-[10px] font-semibold text-on-surface-variant/80 tabular-nums">
                                  {dayExamsList.length}
                                </span>
                              )}
                            </div>

                            <div className="space-y-1 overflow-hidden">
                              {dayExamsList.slice(0, 2).map((e) => {
                                const st = STATUS_STYLE[e.status] || STATUS_STYLE.DRAFT;
                                return (
                                  <button
                                    key={e._id}
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleExamClick(e);
                                    }}
                                    className={`w-full text-left cal-event ${st.event}`}
                                    title={`${formatTime(e.scheduledAt!)} · ${e.title}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                                    <span className="truncate">
                                      {formatTime(e.scheduledAt!)} {e.title}
                                    </span>
                                  </button>
                                );
                              })}
                              {dayExamsList.length > 2 && (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setCurrentDate(day);
                                    setView('D');
                                  }}
                                  className="text-[10.5px] font-semibold px-1.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                                >
                                  +{dayExamsList.length - 2} more
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : view === 'W' ? (
              /* ── WEEK VIEW ── */
              <div className="card overflow-hidden">
                <div className="overflow-x-auto no-scrollbar">
                  <div className="min-w-[680px]">
                    <div className="grid grid-cols-7 border-b border-outline-variant bg-surface-container-low/75">
                      {weekDays.map((d, i) => {
                        const isToday = isSameDay(d, today);
                        const isSelected = isSameDay(d, currentDate);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setCurrentDate(d)}
                            className={`py-3 text-center border-r last:border-r-0 border-outline-variant/60 transition-colors cursor-pointer ${
                              isSelected ? 'bg-primary/[0.04]' : 'hover:bg-surface-container'
                            }`}
                          >
                            <p className="text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant">
                              {DAYS[d.getDay()]}
                            </p>
                            <div
                              className={`w-8 h-8 mx-auto mt-1.5 flex items-center justify-center rounded-full text-[13px] font-bold transition-all ${
                                isToday
                                  ? 'bg-primary text-on-primary shadow-xs'
                                  : isSelected
                                  ? 'bg-primary-container text-on-primary-container'
                                  : 'text-on-surface'
                              }`}
                            >
                              {d.getDate()}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-7 divide-x divide-outline-variant/60 min-h-[340px]">
                      {weekDays.map((d, i) => {
                        const dayList = getExamsForDay(d);
                        return (
                          <div
                            key={i}
                            className={`p-2 space-y-2 ${
                              dayList.length === 0 ? 'bg-surface-container-low/25' : ''
                            }`}
                          >
                            {dayList.map((e) => {
                              const st = STATUS_STYLE[e.status] || STATUS_STYLE.DRAFT;
                              return (
                                <button
                                  key={e._id}
                                  type="button"
                                  onClick={() => handleExamClick(e)}
                                  className={`w-full text-left p-2.5 rounded-xl border border-outline-variant/50 transition-all hover:-translate-y-0.5 hover:shadow-sm cursor-pointer ${st.event} block`}
                                  style={{ display: 'block', whiteSpace: 'normal' }}
                                >
                                  <div className="flex items-center gap-1.5 mb-1">
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                                    <span className="text-[10px] font-bold uppercase tracking-wide opacity-80">
                                      {formatTime(e.scheduledAt!)}
                                    </span>
                                  </div>
                                  <p className="text-[12px] font-bold leading-snug line-clamp-2">
                                    {e.title}
                                  </p>
                                  <p className="text-[10.5px] opacity-75 mt-1">
                                    {e.group} · {e.duration}m
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* ── DAY VIEW (Timeline Agenda) ── */
              <div className="card overflow-hidden">
                <div className="px-5 py-4 border-b border-outline-variant bg-surface-container-low/75 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-bold text-on-surface">
                      {formatFullDateLabel(currentDate)}
                    </p>
                    <p className="text-[12px] text-on-surface-variant mt-0.5">
                      {selectedDayExams.length === 0
                        ? 'No papers scheduled for this date'
                        : `${selectedDayExams.length} ${selectedDayExams.length === 1 ? 'paper' : 'papers'} scheduled`}
                    </p>
                  </div>
                  {isSameDay(currentDate, today) && (
                    <Badge variant="default" size="sm" dot>
                      Today
                    </Badge>
                  )}
                </div>

                {selectedDayExams.length === 0 ? (
                  <div className="py-16 px-6 text-center">
                    <CalendarEmptyIllustration className="w-24 h-24 mx-auto mb-3" />
                    <p className="text-[15px] font-semibold text-on-surface">No exams scheduled</p>
                    <p className="text-[13px] text-on-surface-variant mt-1">
                      Select another date or switch to Month view to inspect upcoming tests.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 sm:p-5 space-y-3">
                    {selectedDayExams.map((e) => {
                      const st = STATUS_STYLE[e.status] || STATUS_STYLE.DRAFT;
                      return (
                        <div
                          key={e._id}
                          onClick={() => handleExamClick(e)}
                          className="group flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4 rounded-2xl border border-outline-variant/75 bg-surface-container-low/45 hover:bg-surface-container transition-all cursor-pointer"
                        >
                          <div className="flex items-center gap-3 sm:w-28 shrink-0">
                            <span className={`w-1.5 h-9 rounded-full shrink-0 ${st.rail}`} />
                            <div>
                              <p className="text-[13.5px] font-bold font-mono text-on-surface tabular-nums">
                                {formatTime(e.scheduledAt!)}
                              </p>
                              <p className="text-[11px] text-on-surface-variant">{e.duration} min</p>
                            </div>
                          </div>

                          <div className="flex-1 min-w-0">
                            <p className="text-[15px] font-bold text-on-surface truncate">
                              {e.title}
                            </p>
                            <p className="text-[12.5px] text-on-surface-variant mt-0.5">
                              {e.className} · {e.group}
                            </p>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                            <Badge variant={st.badge} size="sm" dot>
                              {st.label}
                            </Badge>
                            <Icon
                              name="arrow_forward"
                              size={17}
                              className="text-on-surface-variant group-hover:translate-x-0.5 group-hover:text-on-surface transition-all"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Right / Bottom Agenda Rail ──────────────────────────────── */}
          <div className="xl:col-span-4 space-y-4">
            {/* Selected Day Card */}
            <div className="card p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Selected Day
                  </p>
                  <p className="text-[15px] font-bold text-on-surface mt-0.5">
                    {formatDateLabel(currentDate)}
                  </p>
                </div>
                {view !== 'D' && selectedDayExams.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setView('D')}
                    className="text-[12px] font-semibold text-on-surface hover:underline cursor-pointer"
                  >
                    Open Day
                  </button>
                )}
              </div>

              {selectedDayExams.length === 0 ? (
                <div className="rounded-2xl bg-surface-container-low/70 border border-outline-variant/50 px-4 py-6 text-center">
                  <p className="text-[13px] font-medium text-on-surface-variant">
                    No exams on this date
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDayExams.map((e) => {
                    const st = STATUS_STYLE[e.status] || STATUS_STYLE.DRAFT;
                    return (
                      <button
                        key={e._id}
                        type="button"
                        onClick={() => handleExamClick(e)}
                        className="w-full text-left p-3 rounded-2xl bg-surface-container-low/75 hover:bg-surface-container border border-outline-variant/50 transition-all cursor-pointer flex items-center gap-3 group"
                      >
                        <span className={`w-1 h-8 rounded-full shrink-0 ${st.rail}`} />
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-bold text-on-surface truncate">
                            {e.title}
                          </p>
                          <p className="text-[11.5px] text-on-surface-variant mt-0.5">
                            {formatTime(e.scheduledAt!)} · {e.group} · {e.duration}m
                          </p>
                        </div>
                        <Badge variant={st.badge} size="sm">
                          {st.label}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Upcoming List */}
            <div className="card p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Upcoming Schedule
                </p>
                <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                  Next {upcomingExams.length}
                </span>
              </div>

              {upcomingExams.length === 0 ? (
                <div className="py-6 text-center">
                  <CalendarEmptyIllustration className="w-16 h-16 mx-auto mb-2" />
                  <p className="text-[13px] text-on-surface-variant">No upcoming exams</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {upcomingExams.map((e) => {
                    const st = STATUS_STYLE[e.status] || STATUS_STYLE.DRAFT;
                    const d = new Date(e.scheduledAt!);
                    return (
                      <button
                        key={e._id}
                        type="button"
                        onClick={() => handleExamClick(e)}
                        className="w-full text-left p-3 rounded-2xl border border-outline-variant/60 hover:border-outline/70 hover:bg-surface-container-low/70 transition-all cursor-pointer flex items-center gap-3 group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-surface-container flex flex-col items-center justify-center shrink-0 border border-outline-variant/50">
                          <span className="text-[9.5px] font-bold uppercase text-on-surface-variant leading-none">
                            {MONTHS[d.getMonth()].slice(0, 3)}
                          </span>
                          <span className="text-[15px] font-extrabold text-on-surface leading-tight mt-0.5 tabular-nums">
                            {d.getDate()}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                            <p className="text-[13px] font-bold text-on-surface truncate">
                              {e.title}
                            </p>
                          </div>
                          <p className="text-[11.5px] text-on-surface-variant mt-0.5 truncate">
                            {formatTime(e.scheduledAt!)} · {e.className} · {e.group}
                          </p>
                        </div>
                        <Icon
                          name="chevron_right"
                          size={16}
                          className="text-on-surface-variant group-hover:translate-x-0.5 transition-transform shrink-0"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
