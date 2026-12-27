import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import { Loader2, ArrowLeft, Users, ShieldCheck, Download } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import toast from 'react-hot-toast';

type PortalSection = {
  sectionName: string;
  coordinatorCpId: string | null;
  students: any[];
};

export function SectionStudentsPage() {
  const { classId, group, sectionName } = useParams<{ classId: string; group: string; sectionName: string }>();
  const [section, setSection] = useState<PortalSection | null>(null);
  const [classMeta, setClassMeta] = useState<{ className: string; academicYear: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [staff, setStaff] = useState<any[]>([]);
  const [exporting, setExporting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    fetchData();
  }, [classId, group, sectionName]);

  const fetchData = async () => {
    if (!classId || !group || !sectionName) return;
    setLoading(true);
    try {
      const [studentsRes, staffRes] = await Promise.all([
        api.get(`/classes/${classId}/students?group=${group}`),
        api.get('/teachers/staff')
      ]);
      const sections = studentsRes.data.sections || [];
      const foundSection = sections.find((s: PortalSection) => s.sectionName === sectionName);
      setSection(foundSection || null);
      setClassMeta({ className: studentsRes.data.className || 'Class', academicYear: studentsRes.data.academicYear || '' });
      setStaff(staffRes.data.staff || []);
    } catch {
      toast.error('Failed to load section data');
    } finally {
      setLoading(false);
    }
  };

  const coordinatorName = section?.coordinatorCpId
    ? staff.find(s => s.cpId === section.coordinatorCpId)?.name || section.coordinatorCpId
    : null;

  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await api.get(`/classes/${classId}/export?group=${group}&sectionName=${sectionName}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;

      let fileName = `${group}_Section_${sectionName}_Students.xlsx`;
      if (classMeta) {
        fileName = `${classMeta.className}_${classMeta.academicYear}_${group}_Sec_${sectionName}.xlsx`.replace(/ /g, '_');
      }
      link.setAttribute('download', fileName);

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success('Export successful');
    } catch (error) {
      console.error(error);
      toast.error('Failed to export section students');
    } finally {
      setExporting(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 animate-fade-in max-w-5xl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => navigate(`/classes/${classId}/group/${group}`)}
              aria-label="Back to sections"
              className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-[20px] sm:text-[24px] font-bold text-on-surface flex items-center gap-2.5 tracking-tight">
                <span className="w-8 h-8 rounded-xl bg-primary text-on-primary flex items-center justify-center text-[14px] font-extrabold shrink-0">
                  {sectionName}
                </span>
                Section {sectionName} Roster
              </h1>
              <p className="text-[13px] text-on-surface-variant mt-1">
                {classMeta?.className ? `${classMeta.className} · ` : ''}
                {group} Stream
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="md"
            onClick={handleExport}
            isLoading={exporting}
            leftIcon={<Download size={15} />}
          >
            Export Excel
          </Button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="animate-spin text-on-surface-variant" size={26} />
          </div>
        ) : !section ? (
          <div className="card p-14 flex flex-col items-center text-center gap-2">
            <Users size={30} className="text-on-surface-variant opacity-40 mb-1" />
            <p className="text-[15px] font-semibold text-on-surface">Section not found</p>
            <p className="text-[13px] text-on-surface-variant">
              This section might not exist or has been repartitioned.
            </p>
          </div>
        ) : (
          <div className="table-shell">
            <div className="px-5 py-4 border-b border-outline-variant/75 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-surface-container-low/75">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-on-surface">
                <ShieldCheck size={16} className={coordinatorName ? 'text-emerald-500' : 'text-on-surface-variant'} />
                <span>Coordinator: {coordinatorName || 'Not Assigned'}</span>
              </div>
              <Badge variant="default" size="md">
                {section.students.length} {section.students.length === 1 ? 'student' : 'students'}
              </Badge>
            </div>

            {section.students.length === 0 ? (
              <div className="p-10 text-center text-[13.5px] text-on-surface-variant">
                No students in this section
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="w-12">#</th>
                      <th>Student</th>
                      <th>Admission ID</th>
                      <th className="text-right">Contact</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.students.map((student, index) => (
                      <tr
                        key={student.id}
                        onClick={() => navigate(`/students/${student.id}`)}
                        className="cursor-pointer"
                      >
                        <td className="font-mono text-xs text-on-surface-variant">
                          {index + 1}
                        </td>
                        <td>
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-surface-container text-on-surface border border-outline-variant/60 flex items-center justify-center text-xs font-bold shrink-0">
                              {student.name?.charAt(0)?.toUpperCase() || '?'}
                            </div>
                            <span className="text-[13.5px] font-semibold text-on-surface">
                              {student.name}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="font-mono text-[12px] px-2.5 py-1 rounded-lg bg-surface-container-low text-on-surface-variant">
                            {student.admissionNumber}
                          </span>
                        </td>
                        <td className="text-right font-mono text-[12.5px] text-on-surface-variant">
                          {student.whatsappNumber || student.phone || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
