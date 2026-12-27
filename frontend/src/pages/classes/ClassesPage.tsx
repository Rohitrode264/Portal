import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { useNavigate } from 'react-router-dom';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { Icon } from '../../components/ui/Icon';
import { SearchBar } from '../../components/ui/SearchBar';
import toast from 'react-hot-toast';

type SectionConfig = { sectionName: string; coordinatorCpId: string };
type GroupConfig = { classStrength: number; sections: SectionConfig[] };
type AcademicClass = {
  id: string;
  name: string;
  academicYear: string;
  pcm: GroupConfig;
  pcb: GroupConfig;
};

const GROUP_META = {
  PCM: {
    label: 'PCM Stream',
    short: 'PCM',
    fullLabel: 'Physics · Chemistry · Maths',
    icon: 'calculate',
    iconBg: 'bg-primary text-on-primary',
  },
  PCB: {
    label: 'PCB Stream',
    short: 'PCB',
    fullLabel: 'Physics · Chemistry · Biology',
    icon: 'eco',
    iconBg: 'bg-tertiary-container text-on-tertiary-container',
  },
} as const;

function getBatchShortCode(name: string) {
  const num = name.match(/\d+/)?.[0];
  if (num) return num;
  return name.slice(0, 2).toUpperCase();
}

function GroupCard({
  group,
  cfg,
  onClick,
}: {
  group: 'PCM' | 'PCB';
  cfg: GroupConfig;
  onClick: () => void;
}) {
  const meta = GROUP_META[group];
  const totalSections = cfg.sections.length;
  const assignedCoordinators = cfg.sections.filter((s) => Boolean(s.coordinatorCpId)).length;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full flex items-center justify-between gap-3 p-4 rounded-2xl border border-outline-variant/65 bg-surface-container-low/65 hover:bg-surface-container hover:border-outline/70 transition-all duration-200 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.99] text-left cursor-pointer"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${meta.iconBg}`}
        >
          <Icon name={meta.icon} size={20} filled />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[14.5px] font-bold text-on-surface tracking-tight">
              {meta.label}
            </span>
            <span className="text-[11px] font-medium text-on-surface-variant hidden sm:inline">
              {meta.fullLabel}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-2 mt-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant/60 text-[11px] font-semibold text-on-surface-variant tabular-nums">
              <Icon name="grid_view" size={12} />
              {totalSections} {totalSections === 1 ? 'section' : 'sections'}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant/60 text-[11px] font-semibold text-on-surface-variant tabular-nums">
              <Icon name="chair_alt" size={12} />
              {cfg.classStrength} seats/sec
            </span>
            {totalSections > 0 && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                  assignedCoordinators === totalSections
                    ? 'bg-tertiary-container/70 text-on-tertiary-container'
                    : 'bg-warning-container/70 text-on-warning-container'
                }`}
              >
                {assignedCoordinators}/{totalSections} assigned
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="w-8 h-8 rounded-full bg-surface-container-lowest border border-outline-variant/60 flex items-center justify-center text-on-surface-variant group-hover:bg-primary group-hover:text-on-primary group-hover:border-primary transition-all shrink-0">
        <Icon
          name="arrow_forward"
          size={16}
          className="group-hover:translate-x-0.5 transition-transform"
        />
      </div>
    </button>
  );
}

export function ClassesPage() {
  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [exportingClass, setExportingClass] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    fetchClasses();
  }, []);

  const fetchClasses = async () => {
    try {
      const res = await api.get('/classes');
      setClasses(res.data.classes || []);
    } catch {
      toast.error('Failed to load classes');
    } finally {
      setLoading(false);
    }
  };

  const filteredClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.academicYear.toLowerCase().includes(q)
    );
  }, [classes, search]);

  const handleExport = async (cls: AcademicClass) => {
    setExportingClass(cls.id);
    try {
      const response = await api.get(`/classes/${cls.id}/export`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute(
        'download',
        `${cls.name.replace(/ /g, '_')}_${cls.academicYear.replace(/ /g, '_')}_Students.xlsx`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success('Export successful');
    } catch (error) {
      console.error(error);
      toast.error('Failed to export students');
    } finally {
      setExportingClass(null);
    }
  };

  if (loading) {
    return (
      <DashboardLayout>
        <LoadingSpinner fullPage />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in max-w-5xl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary text-on-primary flex items-center justify-center shrink-0">
              <Icon name="school" size={20} filled />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-on-surface leading-none">
                  CET Batches
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-[11.5px] font-semibold tabular-nums">
                  {classes.length} active
                </span>
              </div>
              <p className="text-[13.5px] text-on-surface-variant mt-1">
                Select a batch and stream to manage sections, invigilators, and exams.
              </p>
            </div>
          </div>

          {classes.length > 2 && (
            <div className="w-full sm:w-64">
              <SearchBar
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter batches…"
              />
            </div>
          )}
        </div>

        {/* Batches Grid */}
        {filteredClasses.length === 0 ? (
          <div className="card py-16 px-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-surface-container mx-auto mb-3 flex items-center justify-center">
              <Icon name="school" size={26} className="text-on-surface-variant" />
            </div>
            <p className="text-[15px] font-bold text-on-surface">
              {search ? `No batches matching "${search}"` : 'No active batches'}
            </p>
            <p className="text-[13px] text-on-surface-variant mt-1">
              {search
                ? 'Try a different class name or academic year.'
                : 'No active CET batches are linked from the Finance System.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 stagger">
            {filteredClasses.map((cls) => {
              const totalSections = cls.pcm.sections.length + cls.pcb.sections.length;
              return (
                <div
                  key={cls.id}
                  className="card card-hover overflow-hidden flex flex-col"
                >
                  {/* Batch Card Header */}
                  <div className="px-5 py-4 border-b border-outline-variant/65 bg-surface-container-low/45 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-surface-container-high border border-outline-variant/70 text-on-surface flex items-center justify-center font-extrabold text-[15px] shrink-0">
                        {getBatchShortCode(cls.name)}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[16px] font-bold text-on-surface leading-tight truncate">
                          {cls.name}
                        </h2>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11.5px] font-semibold text-on-surface-variant">
                            AY {cls.academicYear}
                          </span>
                          <span className="text-outline">·</span>
                          <span className="text-[11.5px] font-medium text-on-surface-variant tabular-nums">
                            {totalSections} {totalSections === 1 ? 'section' : 'sections'} total
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleExport(cls)}
                      disabled={exportingClass === cls.id}
                      title="Export batch students to Excel"
                      className="h-9 px-3 rounded-full bg-surface-container-lowest border border-outline-variant hover:bg-surface-container text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1.5 text-[12px] font-semibold transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {exportingClass === cls.id ? (
                        <span className="w-3.5 h-3.5 border-2 border-on-surface-variant border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Icon name="file_download" size={16} />
                      )}
                      <span className="hidden sm:inline">Export</span>
                    </button>
                  </div>

                  {/* Streams */}
                  <div className="p-4 space-y-2.5">
                    <GroupCard
                      group="PCM"
                      cfg={cls.pcm}
                      onClick={() => navigate(`/classes/${cls.id}/group/PCM`)}
                    />
                    <GroupCard
                      group="PCB"
                      cfg={cls.pcb}
                      onClick={() => navigate(`/classes/${cls.id}/group/PCB`)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
