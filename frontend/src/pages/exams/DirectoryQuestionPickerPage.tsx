import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { KaTeXRenderer } from '../../components/KaTeXRenderer';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { api } from '../../lib/api';
import {
  type CanonicalSubject,
  SUBJECT_SUBCATEGORIES,
  inferSubcategory,
} from '../../lib/subjectTaxonomy';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Search,
  FolderOpen,
  Image as ImageIcon,
  Shuffle,
  Loader2,
  Download,
  Check,
  ChevronRight,
  Layers,
  ShieldCheck,
  X,
} from 'lucide-react';

interface BankOption {
  _id: string;
  name: string;
  originalFileName?: string;
  className: string;
  clusters: string[];
  subject: string;
  subcategory?: string;
  totalQuestions: number;
  status: string;
  qaSummary?: {
    totalAudited: number;
    passedCount: number;
    failedCount: number;
  };
}

interface ChapterOption {
  name: string;
  count: number;
}

interface BankQuestionItem {
  _id: string;
  directoryId: string;
  questionNumber: number;
  className: string;
  clusters: string[];
  subject: string;
  chapter: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  hasDiagram: boolean;
  diagramUrl?: string;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const PAGE_CHUNK = 50;

function toDirectorySubject(raw: string): CanonicalSubject {
  const s = (raw || '').toUpperCase();
  if (s === 'PHYSICS') return 'Physics';
  if (s === 'CHEMISTRY') return 'Chemistry';
  if (s === 'MATHS' || s === 'MATHEMATICS') return 'Mathematics';
  if (s === 'BIOLOGY') return 'Biology';
  return 'Physics';
}

function compactClassLabel(className: string): string {
  if (/11\s*&\s*12|comprehensive|both/i.test(className)) return '11 & 12';
  if (/12/.test(className)) return 'Class 12';
  if (/11/.test(className)) return 'Class 11';
  return className;
}

export const DirectoryQuestionPickerPage: React.FC = () => {
  const { id: examId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const rawSubject = (searchParams.get('subject') || 'PHYSICS').toUpperCase();
  const normalizedSubject = useMemo(() => toDirectorySubject(rawSubject), [rawSubject]);
  const isCommonCetSubject =
    normalizedSubject === 'Physics' || normalizedSubject === 'Chemistry';

  const [examMeta, setExamMeta] = useState<{
    title: string;
    className: string;
    group: string;
  } | null>(null);

  const [banks, setBanks] = useState<BankOption[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(true);
  const [bankSearch, setBankSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [activeBank, setActiveBank] = useState<BankOption | null>(null);
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [questions, setQuestions] = useState<BankQuestionItem[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [questionSearch, setQuestionSearch] = useState<string>('');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_CHUNK);

  const [selectedQIds, setSelectedQIds] = useState<Set<string>>(new Set());
  const [randomCount, setRandomCount] = useState<number>(5);
  const [importing, setImporting] = useState(false);

  // Load exam title + subject banks
  useEffect(() => {
    if (!examId) return;

    api
      .get(`/exams/${examId}`)
      .then((res) => {
        const ex = res.data.exam;
        if (ex) {
          setExamMeta({
            title: ex.title,
            className: ex.className,
            group: ex.group,
          });
        }
      })
      .catch(() => {});
  }, [examId]);

  useEffect(() => {
    const fetchBanks = async () => {
      setLoadingBanks(true);
      try {
        const params: Record<string, string> = { subject: normalizedSubject };
        if (classFilter !== 'ALL') params.className = classFilter;
        if (!isCommonCetSubject && examMeta?.group) {
          params.cluster = examMeta.group;
        }
        const res = await api.get('/directory', { params });
        const readyBanks: BankOption[] = (res.data.directories || []).filter(
          (b: BankOption) => b.status === 'ready'
        );
        setBanks(readyBanks);
      } catch {
        toast.error('Failed to load question banks');
      } finally {
        setLoadingBanks(false);
      }
    };

    fetchBanks();
  }, [normalizedSubject, classFilter, isCommonCetSubject, examMeta?.group]);

  // Open a bank and fetch its chapters + questions
  const openBank = async (bank: BankOption) => {
    setActiveBank(bank);
    setSelectedChapter('ALL');
    setQuestionSearch('');
    setVisibleLimit(PAGE_CHUNK);
    setLoadingQuestions(true);
    try {
      const res = await api.get(`/directory/${bank._id}/questions`);
      setChapters(res.data.chapters || []);
      setQuestions(res.data.questions || []);
    } catch {
      toast.error('Failed to load questions from bank');
    } finally {
      setLoadingQuestions(false);
    }
  };

  useEffect(() => {
    setVisibleLimit(PAGE_CHUNK);
  }, [selectedChapter, questionSearch]);

  // Group banks into Subject Subcategories (Mechanics, Electromagnetism, Organic Chemistry, etc.)
  const categorySections = useMemo(() => {
    const query = bankSearch.trim().toLowerCase();
    const catMap = new Map<string, BankOption[]>();

    for (const b of banks) {
      const cat =
        b.subcategory?.trim() ||
        inferSubcategory(normalizedSubject, b.name, b.originalFileName || '');

      if (query) {
        const match =
          b.name.toLowerCase().includes(query) ||
          cat.toLowerCase().includes(query) ||
          b.className.toLowerCase().includes(query);
        if (!match) continue;
      }

      if (!catMap.has(cat)) catMap.set(cat, []);
      catMap.get(cat)!.push(b);
    }

    const canonicalOrder = SUBJECT_SUBCATEGORIES[normalizedSubject] || [];
    return Array.from(catMap.entries())
      .sort(([a], [b]) => {
        const ia = canonicalOrder.indexOf(a);
        const ib = canonicalOrder.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      })
      .map(([name, items]) => ({
        name,
        items,
        totalQuestions: items.reduce((s, item) => s + (item.totalQuestions || 0), 0),
      }));
  }, [banks, bankSearch, normalizedSubject]);

  const visibleCategorySections = useMemo(() => {
    if (selectedCategory === 'ALL') return categorySections;
    return categorySections.filter((s) => s.name === selectedCategory);
  }, [categorySections, selectedCategory]);

  // Filtered questions inside active bank
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (selectedChapter !== 'ALL' && q.chapter !== selectedChapter) return false;
      if (questionSearch.trim()) {
        const query = questionSearch.toLowerCase();
        const matchesText = q.questionText.toLowerCase().includes(query);
        const matchesOptions = q.options.some((opt) => opt.toLowerCase().includes(query));
        const matchesChapter = q.chapter.toLowerCase().includes(query);
        const matchesNumber = `q${q.questionNumber}`.includes(query);
        if (!matchesText && !matchesOptions && !matchesChapter && !matchesNumber) return false;
      }
      return true;
    });
  }, [questions, selectedChapter, questionSearch]);

  const displayedQuestions = useMemo(
    () => filteredQuestions.slice(0, visibleLimit),
    [filteredQuestions, visibleLimit]
  );

  const toggleQuestion = (qId: string) => {
    setSelectedQIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      return next;
    });
  };

  const allFilteredSelected =
    filteredQuestions.length > 0 && filteredQuestions.every((q) => selectedQIds.has(q._id));

  const toggleSelectAllFiltered = () => {
    const ids = filteredQuestions.map((q) => q._id);
    setSelectedQIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) ids.forEach((qid) => next.delete(qid));
      else ids.forEach((qid) => next.add(qid));
      return next;
    });
  };

  const handlePickRandom = () => {
    const pool = filteredQuestions.filter((q) => !selectedQIds.has(q._id));
    const source = pool.length > 0 ? pool : filteredQuestions;
    if (source.length === 0) return;

    const n = Math.min(Math.max(1, randomCount), source.length);
    const shuffled = [...source].sort(() => 0.5 - Math.random());
    const picked = shuffled.slice(0, n);

    setSelectedQIds((prev) => {
      const next = new Set(prev);
      picked.forEach((q) => next.add(q._id));
      return next;
    });
    toast.success(`Added ${picked.length} random question${picked.length > 1 ? 's' : ''}`);
  };

  const handleImport = async () => {
    if (!examId || selectedQIds.size === 0) {
      toast.error('Select at least one question to import');
      return;
    }

    setImporting(true);
    try {
      const res = await api.post('/directory/import-to-exam', {
        examId,
        subject: rawSubject,
        questionIds: Array.from(selectedQIds),
      });
      toast.success(
        res.data.message || `Imported ${selectedQIds.size} question(s) into ${normalizedSubject}`
      );
      navigate(`/exams/${examId}?subject=${rawSubject}`);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to import questions');
    } finally {
      setImporting(false);
    }
  };

  const goBackToExam = () => {
    navigate(`/exams/${examId}?subject=${rawSubject}`);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 pb-24 animate-fade-in">
        {/* ── Top Bar ────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={activeBank ? () => setActiveBank(null) : goBackToExam}
              aria-label={activeBank ? 'Back to Categories' : 'Back to Exam'}
              className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant hover:bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12px] font-semibold text-on-surface-variant truncate">
                  {examMeta ? `${examMeta.title} · ${examMeta.className}` : 'Exam Paper'}
                </span>
                <Badge variant="default" size="sm">
                  {normalizedSubject}
                </Badge>
                {isCommonCetSubject && (
                  <Badge variant="green" size="sm">
                    PCM &amp; PCB Common
                  </Badge>
                )}
              </div>
              <h1 className="text-[20px] sm:text-[24px] font-bold tracking-tight text-on-surface mt-0.5 truncate">
                {activeBank ? activeBank.name : `Choose ${normalizedSubject} Question Bank`}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeBank && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveBank(null)}
                leftIcon={<Layers className="w-3.5 h-3.5" />}
              >
                All Categories
              </Button>
            )}
            <Button
              variant="primary"
              size="md"
              onClick={handleImport}
              disabled={selectedQIds.size === 0 || importing}
              isLoading={importing}
              leftIcon={<Download className="w-4 h-4" />}
            >
              Import {selectedQIds.size > 0 ? `(${selectedQIds.size})` : ''}
            </Button>
          </div>
        </div>

        {/* ── STAGE 1: Category-Grouped Banks ─────────────────────────── */}
        {!activeBank ? (
          <div className="space-y-5">
            {/* Simple Search + Class Filter + Category Quick Pills */}
            <div className="card p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder={`Search ${normalizedSubject} chapters or categories…`}
                    className="w-full h-10 pl-10 pr-9 rounded-full bg-surface-container-low border border-outline-variant text-[13px] font-medium text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all"
                  />
                  {bankSearch && (
                    <button
                      type="button"
                      onClick={() => setBankSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="form-select !min-h-[40px] !w-full sm:!w-48 !rounded-full text-[12.5px] font-semibold"
                >
                  <option value="ALL">All Classes</option>
                  <option value="Class 11">Class 11</option>
                  <option value="Class 12">Class 12</option>
                  <option value="Class 11 & 12 (Comprehensive)">Class 11 &amp; 12</option>
                </select>
              </div>

              {/* Category Filter Pills (e.g. Mechanics, Heat & Thermodynamics, Optics...) */}
              {categorySections.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all border cursor-pointer ${
                      selectedCategory === 'ALL'
                        ? 'bg-primary text-on-primary border-primary shadow-2xs'
                        : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                    }`}
                  >
                    All Categories ({banks.length})
                  </button>
                  {categorySections.map((cat) => {
                    const active = selectedCategory === cat.name;
                    return (
                      <button
                        key={cat.name}
                        type="button"
                        onClick={() => setSelectedCategory(cat.name)}
                        className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all border cursor-pointer ${
                          active
                            ? 'bg-primary text-on-primary border-primary shadow-2xs'
                            : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                        }`}
                      >
                        {cat.name}{' '}
                        <span className="opacity-75 tabular-nums">({cat.items.length})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Category Sections & Bank Cards */}
            {loadingBanks ? (
              <div className="card p-16 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-on-surface-variant mx-auto mb-3" />
                <p className="text-sm font-semibold text-on-surface">
                  Loading {normalizedSubject} categories…
                </p>
              </div>
            ) : visibleCategorySections.length === 0 ? (
              <div className="card p-14 text-center">
                <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center mx-auto mb-3 text-on-surface-variant">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <h2 className="text-[15px] font-bold text-on-surface">
                  No {normalizedSubject} banks found
                </h2>
                <p className="text-[13px] text-on-surface-variant mt-1">
                  Try clearing filters or upload a PDF bank in Directory first.
                </p>
              </div>
            ) : (
              <div className="space-y-7">
                {visibleCategorySections.map((section) => (
                  <section key={section.name} className="space-y-3">
                    <div className="flex items-center gap-3">
                      <h2 className="text-[13px] font-bold uppercase tracking-widest text-on-surface-variant shrink-0">
                        {section.name}
                      </h2>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant tabular-nums">
                        {section.items.length}{' '}
                        {section.items.length === 1 ? 'bank' : 'banks'} ·{' '}
                        {section.totalQuestions.toLocaleString()} MCQs
                      </span>
                      <div className="flex-1 h-px bg-outline-variant/65" />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {section.items.map((bank) => {
                        const qaPct =
                          bank.qaSummary && bank.qaSummary.totalAudited > 0
                            ? Math.round(
                                (bank.qaSummary.passedCount / bank.qaSummary.totalAudited) * 100
                              )
                            : null;

                        return (
                          <button
                            key={bank._id}
                            type="button"
                            onClick={() => openBank(bank)}
                            className="group card card-hover p-4 sm:p-5 text-left flex flex-col justify-between gap-4 cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <h3 className="text-[15px] font-bold text-on-surface leading-snug line-clamp-2">
                                {bank.name}
                              </h3>
                              <div className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant group-hover:bg-primary group-hover:text-on-primary transition-all shrink-0">
                                <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-outline-variant/45">
                              <div className="flex items-center gap-2 text-[12px]">
                                <span className="px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-semibold text-[11px]">
                                  {compactClassLabel(bank.className)}
                                </span>
                                <span className="font-bold text-on-surface tabular-nums">
                                  {bank.totalQuestions} MCQs
                                </span>
                              </div>

                              {qaPct !== null && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums ${
                                    bank.qaSummary!.failedCount > 0
                                      ? 'text-warning'
                                      : 'text-emerald-600 dark:text-emerald-300'
                                  }`}
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  {qaPct}% QA
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* ── STAGE 2: Pick Questions from Active Bank ───────────────── */
          <div className="space-y-4">
            {/* Simple Controls Card */}
            <div className="card p-4 space-y-3.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Search inside bank */}
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={questionSearch}
                    onChange={(e) => setQuestionSearch(e.target.value)}
                    placeholder="Search questions, options, or Q#…"
                    className="w-full h-10 pl-10 pr-9 rounded-full bg-surface-container-low border border-outline-variant text-[13px] font-medium text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:bg-surface-container-lowest transition-all"
                  />
                  {questionSearch && (
                    <button
                      type="button"
                      onClick={() => setQuestionSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Simple Selection Tools */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    disabled={filteredQuestions.length === 0}
                    className="h-9 px-3.5 rounded-full bg-surface-container-low border border-outline-variant hover:bg-surface-container text-[12px] font-semibold text-on-surface transition-colors cursor-pointer disabled:opacity-45"
                  >
                    {allFilteredSelected ? 'Deselect All' : `Select All (${filteredQuestions.length})`}
                  </button>

                  <div className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full bg-surface-container-low border border-outline-variant">
                    <span className="text-[11.5px] font-semibold text-on-surface-variant">
                      Random
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={randomCount}
                      onChange={(e) =>
                        setRandomCount(Math.max(1, parseInt(e.target.value, 10) || 1))
                      }
                      className="w-11 h-7 rounded-full bg-surface-container-lowest border border-outline-variant text-center text-xs font-bold text-on-surface focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handlePickRandom}
                      disabled={filteredQuestions.length === 0}
                      className="h-7 px-3 rounded-full bg-primary text-on-primary text-[11.5px] font-semibold inline-flex items-center gap-1 hover:brightness-110 transition-all cursor-pointer disabled:opacity-45"
                    >
                      <Shuffle className="w-3 h-3" />
                      Pick
                    </button>
                  </div>
                </div>
              </div>

              {/* Chapter filter pills (shown when bank has multiple chapters) */}
              {chapters.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedChapter('ALL')}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all border cursor-pointer ${
                      selectedChapter === 'ALL'
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                    }`}
                  >
                    All Chapters ({questions.length})
                  </button>
                  {chapters.map((ch) => {
                    const active = selectedChapter === ch.name;
                    return (
                      <button
                        key={ch.name}
                        type="button"
                        onClick={() => setSelectedChapter(ch.name)}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all border cursor-pointer ${
                          active
                            ? 'bg-primary text-on-primary border-primary'
                            : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container hover:text-on-surface'
                        }`}
                      >
                        {ch.name} <span className="opacity-75 tabular-nums">({ch.count})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Question Cards */}
            {loadingQuestions ? (
              <div className="card p-16 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-on-surface-variant mx-auto mb-3" />
                <p className="text-sm font-semibold text-on-surface">Loading MCQs…</p>
              </div>
            ) : filteredQuestions.length === 0 ? (
              <div className="card p-14 text-center">
                <p className="text-[15px] font-bold text-on-surface">No matching questions</p>
                <p className="text-[13px] text-on-surface-variant mt-1">
                  Try clearing your search or switching chapter pills.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {displayedQuestions.map((q) => {
                  const selected = selectedQIds.has(q._id);
                  return (
                    <div
                      key={q._id}
                      onClick={() => toggleQuestion(q._id)}
                      className={`card p-5 space-y-3.5 cursor-pointer transition-all ${
                        selected
                          ? 'border-primary ring-1 ring-primary bg-primary/[0.03] dark:bg-white/[0.03]'
                          : 'hover:border-outline/75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center border transition-all shrink-0 ${
                              selected
                                ? 'bg-primary border-primary text-on-primary'
                                : 'bg-surface-container-low border-outline-variant'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                          </span>

                          <span className="text-[12px] font-extrabold font-mono text-on-surface bg-surface-container px-2.5 py-0.5 rounded-full tabular-nums">
                            Q{q.questionNumber}
                          </span>

                          <span className="text-[12px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full">
                            {q.chapter}
                          </span>

                          {q.hasDiagram && (
                            <Badge variant="blue" size="sm">
                              <ImageIcon className="w-3 h-3" />
                              Diagram
                            </Badge>
                          )}

                          {q.correctOptionIndex >= 0 && (
                            <Badge variant="green" size="sm">
                              Option {OPTION_LABELS[q.correctOptionIndex]}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="text-[14.5px] font-medium text-on-surface leading-relaxed pl-8">
                        <KaTeXRenderer content={q.questionText} />
                      </div>

                      {q.hasDiagram && q.diagramUrl && (
                        <div className="pl-8">
                          <div className="inline-block rounded-2xl bg-white p-2 border border-outline-variant">
                            <img
                              src={q.diagramUrl}
                              alt="Question Diagram"
                              className="max-h-40 object-contain rounded-lg"
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-8">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect = q.correctOptionIndex === optIdx;
                          return (
                            <div
                              key={optIdx}
                              className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl border text-[13px] ${
                                isCorrect
                                  ? 'bg-tertiary-container/45 border-emerald-500/45 text-on-surface font-semibold'
                                  : 'bg-surface-container-low/65 border-outline-variant/60 text-on-surface-variant'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10.5px] font-bold shrink-0 mt-0.5 ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
                                }`}
                              >
                                {OPTION_LABELS[optIdx]}
                              </span>
                              <div className="flex-1 min-w-0">
                                <KaTeXRenderer
                                  content={opt || '—'}
                                  inline={!(opt || '').includes('merit-table-wrap')}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {filteredQuestions.length > displayedQuestions.length && (
                  <div className="card p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <p className="text-[12.5px] text-on-surface-variant tabular-nums">
                      Showing {displayedQuestions.length} of {filteredQuestions.length} questions
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setVisibleLimit((v) => v + PAGE_CHUNK)}
                      >
                        Load {Math.min(PAGE_CHUNK, filteredQuestions.length - displayedQuestions.length)} More
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setVisibleLimit(filteredQuestions.length)}
                      >
                        Show All ({filteredQuestions.length})
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Persistent Floating Bottom Bar portaled to body so it always floats over the viewport while scrolling */}
      {(activeBank || selectedQIds.size > 0) &&
        createPortal(
          <div className="fixed bottom-20 lg:bottom-6 inset-x-0 z-50 px-3 sm:px-6 pointer-events-none flex justify-center lg:pl-[264px]">
            <div className="pointer-events-auto w-full max-w-2xl rounded-full bg-surface-container-lowest/95 backdrop-blur-md border border-outline-variant shadow-2xl px-2.5 sm:px-3.5 py-2 flex items-center justify-between gap-2 sm:gap-3">
              {/* Floating Back Option */}
              <button
                type="button"
                onClick={activeBank ? () => setActiveBank(null) : goBackToExam}
                className="h-9 px-3.5 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{activeBank ? 'Back' : 'Exam'}</span>
              </button>

              {/* Selection Counter */}
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center tabular-nums shrink-0 ${
                    selectedQIds.size > 0
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {selectedQIds.size}
                </span>
                <span className="text-[12.5px] font-semibold text-on-surface truncate hidden sm:inline">
                  {selectedQIds.size === 0
                    ? 'Select questions'
                    : `question${selectedQIds.size > 1 ? 's' : ''} selected`}
                </span>
                {selectedQIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedQIds(new Set())}
                    className="px-2 py-1 rounded-full text-[11px] font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Floating Import Option */}
              <Button
                variant={selectedQIds.size > 0 ? 'primary' : 'outline'}
                size="sm"
                onClick={handleImport}
                disabled={selectedQIds.size === 0 || importing}
                isLoading={importing}
                leftIcon={<Download className="w-3.5 h-3.5" />}
                className="shrink-0"
              >
                Import{selectedQIds.size > 0 ? ` (${selectedQIds.size})` : ''}
              </Button>
            </div>
          </div>,
          document.body
        )}
    </DashboardLayout>
  );
};
