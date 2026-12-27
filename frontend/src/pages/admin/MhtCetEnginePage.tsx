import { useState, useEffect } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Icon } from '../../components/ui/Icon';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';

type DataSource = {
  _id: string;
  code: string;
  name: string;
  sourceType: string;
  sourceUrl: string;
  examYear: number;
  examGroup: string;
  verificationStatus: string;
  confidenceLevel: string;
  description: string;
  extractedAt: string;
};

type ReferenceDataset = {
  _id: string;
  name: string;
  version: string;
  datasetKind: 'SCORE_DISTRIBUTION' | 'PERCENTILE_ESTIMATE' | 'STATE_MERIT_MAPPING' | 'EXAM_RULE_CONFIG';
  examYear: number;
  examGroup: 'PCM' | 'PCB';
  attemptNumber?: number | null;
  sessionId?: string | null;
  sourceName: string;
  sourceType: string;
  sourceUrl: string;
  verificationStatus: 'VERIFIED_OFFICIAL' | 'SECONDARY_ESTIMATE' | 'UNVERIFIED';
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  isActive: boolean;
  isFrozen: boolean;
  recordCount: number;
  coverageSummary?: {
    minScore?: number;
    maxScore?: number;
    minPercentile?: number;
    maxPercentile?: number;
    totalAppeared?: number;
    totalMeritCandidates?: number;
    excludedNonCetCount?: number;
    sessionsCovered?: string[];
  };
  yearRules?: {
    attemptsAllowed: number;
    bestAttemptRule: 'BEST_TOTAL_PERCENTILE' | 'LATEST_ATTEMPT' | 'SINGLE_ATTEMPT';
    subjectPercentilesIndependent: boolean;
    totalMarks: number;
    durationMinutes: number;
    negativeMarking: boolean;
    notes?: string;
  };
  lastUpdatedAt: string;
  notes?: string;
};

const SAMPLE_CSV = `exam_year,exam_group,attempt,session_id,subject,raw_score,candidate_count,total_appeared,source_url
2026,PCM,1,S1_D1_B1,TOTAL,160,5,1000,https://cetcell.mahacet.org/official-session-distribution
2026,PCM,1,S1_D1_B1,TOTAL,140,45,1000,https://cetcell.mahacet.org/official-session-distribution
2026,PCM,1,S1_D1_B1,TOTAL,120,150,1000,https://cetcell.mahacet.org/official-session-distribution
2026,PCM,1,S1_D1_B1,TOTAL,100,300,1000,https://cetcell.mahacet.org/official-session-distribution
2026,PCM,1,S1_D1_B1,TOTAL,80,300,1000,https://cetcell.mahacet.org/official-session-distribution
2026,PCM,1,S1_D1_B1,TOTAL,50,200,1000,https://cetcell.mahacet.org/official-session-distribution`;

type TabId = 'datasets' | 'simulator' | 'upload_csv' | 'upload_estimate' | 'compare' | 'rules' | 'sources';

export function MhtCetEnginePage() {
  const [activeTab, setActiveTab] = useState<TabId>('datasets');
  const [sources, setSources] = useState<DataSource[]>([]);
  const [datasets, setDatasets] = useState<ReferenceDataset[]>([]);
  const [mockPredictionCount, setMockPredictionCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Simulator state
  const [simGroup, setSimGroup] = useState<'PCM' | 'PCB'>('PCM');
  const [simScore, setSimScore] = useState('142');
  const [simMaxMarks, setSimMaxMarks] = useState('200');
  const [simYear, setSimYear] = useState('2026');
  const [simSessionId, setSimSessionId] = useState('');
  const [simResult, setSimResult] = useState<any>(null);
  const [simulating, setSimulating] = useState(false);

  // Mode A CSV upload state
  const [csvName, setCsvName] = useState('Official Session Distribution');
  const [csvSourceName, setCsvSourceName] = useState('State CET Cell');
  const [csvSourceUrl, setCsvSourceUrl] = useState('https://cetcell.mahacet.org/');
  const [csvVerification, setCsvVerification] = useState<'VERIFIED_OFFICIAL' | 'UNVERIFIED'>('VERIFIED_OFFICIAL');
  const [csvText, setCsvText] = useState('');
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<{ errors?: string[]; warnings?: string[] } | null>(null);

  // Mode B Estimate upload state
  const [estName, setEstName] = useState('');
  const [estYear, setEstYear] = useState('2026');
  const [estGroup, setEstGroup] = useState<'PCM' | 'PCB'>('PCM');
  const [estSourceName, setEstSourceName] = useState('');
  const [estSourceUrl, setEstSourceUrl] = useState('');
  const [estConfidence, setEstConfidence] = useState<'HIGH' | 'MEDIUM' | 'LOW'>('MEDIUM');
  const [estJson, setEstJson] = useState(
    JSON.stringify(
      [
        { rawScoreMin: 0, rawScoreMax: 59, percentileMin: 0, percentileMax: 60 },
        { rawScoreMin: 60, rawScoreMax: 99, percentileMin: 60, percentileMax: 88 },
        { rawScoreMin: 100, rawScoreMax: 139, percentileMin: 88, percentileMax: 97.5 },
        { rawScoreMin: 140, rawScoreMax: 200, percentileMin: 97.5, percentileMax: 100 },
      ],
      null,
      2
    )
  );
  const [uploadingEst, setUploadingEst] = useState(false);

  // Compare state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareResult, setCompareResult] = useState<any>(null);
  const [comparing, setComparing] = useState(false);

  // Year rules state
  const [ruleYear, setRuleYear] = useState('2026');
  const [ruleGroup, setRuleGroup] = useState<'PCM' | 'PCB'>('PCM');
  const [ruleAttempts, setRuleAttempts] = useState('2');
  const [rulePolicy, setRulePolicy] = useState<'BEST_TOTAL_PERCENTILE' | 'LATEST_ATTEMPT' | 'SINGLE_ATTEMPT'>('BEST_TOTAL_PERCENTILE');
  const [ruleSubjectIndep, setRuleSubjectIndep] = useState(false);
  const [ruleSourceUrl, setRuleSourceUrl] = useState(
    'https://cetcell.mahacet.org/wp-content/uploads/2023/12/MHT-CET-2026-Information-Brochure-Updated-on-10.02.2026.pdf'
  );
  const [savingRules, setSavingRules] = useState(false);

  useEffect(() => {
    fetchOverview();
  }, []);

  const fetchOverview = async () => {
    setLoading(true);
    try {
      const res = await api.get('/mhtcet/admin/overview');
      setSources(res.data.sources || []);
      setDatasets(res.data.datasets || []);
      setMockPredictionCount(res.data.mockPredictionCount || 0);
    } catch {
      toast.error('Failed to load MHT-CET reference datasets');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleDataset = async (ds: ReferenceDataset) => {
    try {
      await api.patch(`/mhtcet/admin/datasets/${ds._id}/toggle`, { isActive: !ds.isActive });
      toast.success(`${ds.name} ${ds.isActive ? 'deactivated' : 'activated'}`);
      fetchOverview();
    } catch {
      toast.error('Failed to update dataset status');
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimulating(true);
    try {
      const res = await api.post('/mhtcet/predict', {
        examGroup: simGroup,
        totalScore: Number(simScore),
        maxMarks: Number(simMaxMarks),
        examYear: Number(simYear),
        sessionId: simSessionId.trim() || null,
      });
      setSimResult(res.data.prediction);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Simulation failed');
    } finally {
      setSimulating(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleUploadCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setCsvFeedback(null);
    setUploadingCsv(true);
    try {
      const res = await api.post('/mhtcet/admin/upload-distribution-csv', {
        csvText,
        name: csvName,
        sourceName: csvSourceName,
        sourceUrl: csvSourceUrl,
        verificationStatus: csvVerification,
        activateImmediately: true,
      });
      toast.success(`Ingested ${res.data.datasets?.length || 1} session distribution dataset(s)!`);
      if (res.data.warnings?.length) setCsvFeedback({ warnings: res.data.warnings });
      fetchOverview();
    } catch (err: any) {
      const data = err.response?.data;
      setCsvFeedback({ errors: data?.errors || [data?.error || 'Upload failed'], warnings: data?.warnings });
      toast.error('CSV validation failed');
    } finally {
      setUploadingCsv(false);
    }
  };

  const handleUploadEstimate = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadingEst(true);
    try {
      const intervals = JSON.parse(estJson);
      const res = await api.post('/mhtcet/admin/upload-estimates', {
        name: estName,
        examYear: Number(estYear),
        examGroup: estGroup,
        sourceName: estSourceName,
        sourceUrl: estSourceUrl,
        confidenceLevel: estConfidence,
        intervals,
      });
      toast.success(`Uploaded ${res.data.dataset?.version} (${res.data.dataset?.recordCount} intervals)`);
      fetchOverview();
      setActiveTab('datasets');
    } catch (err: any) {
      const data = err.response?.data;
      toast.error(data?.errors?.[0] || data?.error || 'Invalid intervals or JSON');
    } finally {
      setUploadingEst(false);
    }
  };

  const handleCompare = async () => {
    if (compareIds.length < 2) {
      toast.error('Select at least 2 datasets of the same kind to compare');
      return;
    }
    setComparing(true);
    try {
      const res = await api.get(`/mhtcet/admin/datasets/compare?ids=${compareIds.join(',')}`);
      setCompareResult(res.data);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Comparison failed');
    } finally {
      setComparing(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      await api.post('/mhtcet/admin/year-rules', {
        examYear: Number(ruleYear),
        examGroup: ruleGroup,
        sourceUrl: ruleSourceUrl,
        rules: {
          attemptsAllowed: Number(ruleAttempts),
          bestAttemptRule: rulePolicy,
          subjectPercentilesIndependent: ruleSubjectIndep,
          totalMarks: 200,
          durationMinutes: 180,
          negativeMarking: false,
        },
      });
      toast.success(`Saved ${ruleYear} ${ruleGroup} exam rules`);
      fetchOverview();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save rules');
    } finally {
      setSavingRules(false);
    }
  };

  const toggleCompareId = (id: string) => {
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const officialCount = datasets.filter((d) => d.verificationStatus === 'VERIFIED_OFFICIAL').length;
  const estimateCount = datasets.filter((d) => d.datasetKind === 'PERCENTILE_ESTIMATE').length;
  const meritCount = datasets.filter((d) => d.datasetKind === 'STATE_MERIT_MAPPING').length;

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-6xl mx-auto pb-12 animate-fade-in">
        {/* Header */}
        <div
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
          className="rounded-3xl border p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-light)', color: 'var(--accent)' }}
            >
              <Icon name="analytics" size={26} filled />
            </div>
            <div>
              <h1 style={{ color: 'var(--text)' }} className="text-xl sm:text-2xl font-black tracking-tight">
                MHT-CET State Percentile Engine
              </h1>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs sm:text-sm mt-1">
                Manage official CAP merit lists, session distributions (Mode A), historical estimate curves (Mode B), and year rules.
              </p>
            </div>
          </div>

          <Button variant="secondary" size="sm" onClick={fetchOverview}>
            <Icon name="refresh" size={16} /> Refresh
          </Button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Official Datasets', val: officialCount, sub: 'CAP Merit & Rules' },
            { label: 'Estimate Curves', val: estimateCount, sub: 'Secondary PCM/PCB' },
            { label: 'CAP Merit Lists', val: meritCount, sub: '2025 & 2026 PCM' },
            { label: 'Mock Predictions', val: mockPredictionCount, sub: 'Stored Snapshots' },
          ].map((k) => (
            <div
              key={k.label}
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
              className="rounded-2xl border p-4"
            >
              <p style={{ color: 'var(--text-muted)' }} className="text-[11px] font-bold uppercase tracking-wider">
                {k.label}
              </p>
              <p style={{ color: 'var(--text)' }} className="text-2xl font-black mt-1 tabular-nums">
                {k.val}
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-[11px] mt-0.5">
                {k.sub}
              </p>
            </div>
          ))}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          {(
            [
              { id: 'datasets', label: 'Reference Datasets' },
              { id: 'simulator', label: 'Prediction Simulator' },
              { id: 'upload_csv', label: 'Upload Session CSV (Mode A)' },
              { id: 'upload_estimate', label: 'Add Estimate Reference (Mode B)' },
              { id: 'compare', label: 'Compare Datasets' },
              { id: 'rules', label: 'Year Rules (2026 Attempts)' },
              { id: 'sources', label: 'Data Sources' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              style={
                activeTab === t.id
                  ? { background: 'var(--primary)', color: 'var(--primary-text)' }
                  : { background: 'var(--surface)', color: 'var(--text-muted)', borderColor: 'var(--border)' }
              }
              className="px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer"
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="py-20 flex justify-center">
            <LoadingSpinner />
          </div>
        ) : activeTab === 'datasets' ? (
          <div className="table-shell">
            <div className="overflow-x-auto">
              <table className="data-table text-xs">
                <thead>
                  <tr>
                    <th>Dataset & Source</th>
                    <th>Kind</th>
                    <th>Year / Group</th>
                    <th>Version</th>
                    <th>Verification</th>
                    <th>Records & Coverage</th>
                    <th className="text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {datasets.map((ds) => (
                    <tr key={ds._id} className="hover:bg-[var(--table-row-hover)]">
                      <td className="px-4 py-3 max-w-xs">
                        <p style={{ color: 'var(--text)' }} className="font-bold text-[13px]">
                          {ds.name}
                        </p>
                        <a
                          href={ds.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-indigo-600 hover:underline truncate block"
                        >
                          {ds.sourceName}
                        </a>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant="default" size="sm">{ds.datasetKind}</Badge>
                      </td>
                      <td className="px-3 py-3 font-mono font-bold">
                        {ds.examYear} · {ds.examGroup}
                        {ds.sessionId && <div className="text-[10px] text-gray-400">Session: {ds.sessionId}</div>}
                      </td>
                      <td className="px-3 py-3 font-mono">v{ds.version}</td>
                      <td className="px-3 py-3">
                        <Badge
                          variant={ds.verificationStatus === 'VERIFIED_OFFICIAL' ? 'green' : 'amber'}
                          size="sm"
                        >
                          {ds.verificationStatus}
                        </Badge>
                        <div className="text-[10px] text-gray-400 mt-0.5">Conf: {ds.confidenceLevel}</div>
                      </td>
                      <td className="px-3 py-3 text-[11px] text-gray-600">
                        <span className="font-bold">{ds.recordCount.toLocaleString('en-IN')} rows</span>
                        {ds.coverageSummary?.totalMeritCandidates && (
                          <div>{ds.coverageSummary.totalMeritCandidates.toLocaleString('en-IN')} CET CAP candidates</div>
                        )}
                        {ds.coverageSummary?.excludedNonCetCount ? (
                          <div className="text-[10px] text-gray-400">
                            Excluded {ds.coverageSummary.excludedNonCetCount} non-CET
                          </div>
                        ) : null}
                        {ds.coverageSummary?.minScore !== undefined && (
                          <div>
                            Marks: {ds.coverageSummary.minScore}–{ds.coverageSummary.maxScore}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleToggleDataset(ds)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                            ds.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                          }`}
                        >
                          {ds.isActive ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'simulator' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleSimulate}
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
              className="rounded-2xl border p-5 space-y-4"
            >
              <h2 style={{ color: 'var(--text)' }} className="text-sm font-bold">
                Test Percentile & CAP Merit Prediction
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Group</label>
                  <select
                    value={simGroup}
                    onChange={(e) => setSimGroup(e.target.value as 'PCM' | 'PCB')}
                    className="form-select !h-9 !text-xs"
                  >
                    <option value="PCM">PCM</option>
                    <option value="PCB">PCB</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Ref Year</label>
                  <input
                    type="number"
                    value={simYear}
                    onChange={(e) => setSimYear(e.target.value)}
                    className="form-input !h-9 !text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Raw Score</label>
                  <input
                    type="number"
                    step="0.5"
                    value={simScore}
                    onChange={(e) => setSimScore(e.target.value)}
                    className="form-input !h-9 !text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Max Marks</label>
                  <input
                    type="number"
                    value={simMaxMarks}
                    onChange={(e) => setSimMaxMarks(e.target.value)}
                    className="form-input !h-9 !text-xs"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">
                  Session ID (Optional, Mode A)
                </label>
                <input
                  type="text"
                  value={simSessionId}
                  onChange={(e) => setSimSessionId(e.target.value)}
                  placeholder="Leave blank for Mode B estimate"
                  className="form-input !h-9 !text-xs"
                />
              </div>
              <Button type="submit" variant="primary" className="w-full" disabled={simulating}>
                {simulating ? 'Calculating…' : 'Run Prediction'}
              </Button>
            </form>

            <div
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
              className="lg:col-span-2 rounded-2xl border p-5 space-y-4"
            >
              {!simResult ? (
                <div className="py-16 text-center text-xs text-gray-400">
                  Enter a mock score and click Run Prediction to inspect Mode A/B/C output and provenance.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <Badge variant={simResult.isOfficialPercentile ? 'green' : 'blue'} size="sm">
                      Mode: {simResult.calculationMode}
                    </Badge>
                    <span className="text-xs font-bold text-gray-500">
                      Confidence: {simResult.confidenceLevel} ({simResult.confidenceScore}/100)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-100">
                      <p className="text-[11px] font-bold text-indigo-700 uppercase">
                        {simResult.isOfficialPercentile
                          ? 'Official MHT-CET Percentile'
                          : 'Estimated MHT-CET State-Level Percentile'}
                      </p>
                      <p className="text-2xl font-black text-indigo-950 font-mono mt-1">
                        {simResult.isOfficialPercentile && simResult.officialPercentile !== null
                          ? `${simResult.officialPercentile.toFixed(7)}%`
                          : simResult.estimatedPercentileMin !== null
                          ? `${simResult.estimatedPercentileMin.toFixed(2)}% – ${simResult.estimatedPercentileMax.toFixed(2)}%`
                          : 'Insufficient Data'}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100">
                      <p className="text-[11px] font-bold text-emerald-700 uppercase">
                        Estimated Maharashtra State Merit Number
                      </p>
                      <p className="text-xl font-black text-emerald-950 font-mono mt-1">
                        {simResult.estimatedMeritNoMin !== null
                          ? `${simResult.estimatedMeritNoMin.toLocaleString('en-IN')} – ${simResult.estimatedMeritNoMax.toLocaleString('en-IN')}`
                          : 'Unavailable'}
                      </p>
                      {simResult.meritReferenceYear && (
                        <p className="text-[11px] text-emerald-700 mt-1">
                          FE{simResult.meritReferenceYear} CAP ({simResult.meritEligiblePoolSize?.toLocaleString('en-IN')} CET candidates)
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-gray-600 bg-gray-50 p-3 rounded-xl border border-gray-100">
                    {simResult.explanation}
                  </p>
                  <p className="text-[11px] text-gray-500">{simResult.meritDisclaimer}</p>

                  {simResult.sourceBreakdown?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-gray-500 uppercase">Source Breakdown</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {simResult.sourceBreakdown.map((sb: any) => (
                          <div key={sb.datasetId} className="p-2.5 rounded-xl border border-gray-200 text-xs flex justify-between">
                            <span className="font-semibold truncate pr-2">{sb.sourceName} ({sb.examYear})</span>
                            <span className="font-mono font-bold text-indigo-700">
                              {sb.percentileMin}–{sb.percentileMax}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : activeTab === 'upload_csv' ? (
          <form
            onSubmit={handleUploadCsv}
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-6 space-y-4 max-w-3xl"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 style={{ color: 'var(--text)' }} className="text-sm font-bold">
                  Upload Anonymized Session Score-Frequency CSV (Mode A)
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Required columns: exam_year, exam_group, attempt, session_id, subject, raw_score, candidate_count, total_appeared, source_url
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCsvText(SAMPLE_CSV)}
              >
                Load Sample CSV
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={csvName}
                onChange={(e) => setCsvName(e.target.value)}
                placeholder="Dataset Name"
                className="form-input !h-9 !text-xs"
                required
              />
              <input
                type="text"
                value={csvSourceName}
                onChange={(e) => setCsvSourceName(e.target.value)}
                placeholder="Source Name"
                className="form-input !h-9 !text-xs"
                required
              />
              <input
                type="url"
                value={csvSourceUrl}
                onChange={(e) => setCsvSourceUrl(e.target.value)}
                placeholder="Source URL"
                className="form-input !h-9 !text-xs"
                required
              />
              <select
                value={csvVerification}
                onChange={(e) => setCsvVerification(e.target.value as any)}
                className="form-select !h-9 !text-xs"
              >
                <option value="VERIFIED_OFFICIAL">VERIFIED_OFFICIAL (Activates Mode A)</option>
                <option value="UNVERIFIED">UNVERIFIED (Staging only)</option>
              </select>
            </div>

            <div>
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="text-xs mb-2 block" />
              <textarea
                rows={8}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Paste CSV content here..."
                className="w-full rounded-xl border border-gray-200 p-3 font-mono text-xs bg-gray-50 focus:outline-none focus:border-indigo-500"
                required
              />
            </div>

            {csvFeedback?.errors && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1">
                {csvFeedback.errors.map((err, i) => (
                  <p key={i}>• {err}</p>
                ))}
              </div>
            )}
            {csvFeedback?.warnings && csvFeedback.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-700 space-y-1">
                {csvFeedback.warnings.map((w, i) => (
                  <p key={i}>• {w}</p>
                ))}
              </div>
            )}

            <Button type="submit" variant="primary" disabled={uploadingCsv}>
              {uploadingCsv ? 'Validating & Importing…' : 'Validate & Import Session CSV'}
            </Button>
          </form>
        ) : activeTab === 'upload_estimate' ? (
          <form
            onSubmit={handleUploadEstimate}
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-6 space-y-4 max-w-3xl"
          >
            <h2 style={{ color: 'var(--text)' }} className="text-sm font-bold">
              Add Secondary Historical Marks-vs-Percentile Reference (Mode B)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={estName}
                onChange={(e) => setEstName(e.target.value)}
                placeholder="Dataset Title"
                className="form-input !h-9 !text-xs sm:col-span-2"
                required
              />
              <select
                value={estGroup}
                onChange={(e) => setEstGroup(e.target.value as 'PCM' | 'PCB')}
                className="form-select !h-9 !text-xs"
              >
                <option value="PCM">PCM</option>
                <option value="PCB">PCB</option>
              </select>
              <input
                type="number"
                value={estYear}
                onChange={(e) => setEstYear(e.target.value)}
                placeholder="Exam Year"
                className="form-input !h-9 !text-xs"
                required
              />
              <input
                type="text"
                value={estSourceName}
                onChange={(e) => setEstSourceName(e.target.value)}
                placeholder="Publisher / Institute Name"
                className="form-input !h-9 !text-xs"
                required
              />
              <select
                value={estConfidence}
                onChange={(e) => setEstConfidence(e.target.value as any)}
                className="form-select !h-9 !text-xs"
              >
                <option value="HIGH">HIGH Confidence</option>
                <option value="MEDIUM">MEDIUM Confidence</option>
                <option value="LOW">LOW Confidence</option>
              </select>
            </div>
            <input
              type="url"
              value={estSourceUrl}
              onChange={(e) => setEstSourceUrl(e.target.value)}
              placeholder="Source URL"
              className="form-input !h-9 !text-xs"
              required
            />
            <div>
              <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">
                Intervals JSON Array (rawScoreMin, rawScoreMax, percentileMin, percentileMax)
              </label>
              <textarea
                rows={8}
                value={estJson}
                onChange={(e) => setEstJson(e.target.value)}
                className="w-full rounded-xl border border-gray-200 p-3 font-mono text-xs bg-gray-50 focus:outline-none focus:border-indigo-500"
                required
              />
            </div>
            <Button type="submit" variant="primary" disabled={uploadingEst}>
              {uploadingEst ? 'Validating…' : 'Validate & Save Reference Table'}
            </Button>
          </form>
        ) : activeTab === 'compare' ? (
          <div className="space-y-4">
            <div
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
              className="rounded-2xl border p-5 space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <p className="text-xs font-semibold text-gray-600">
                  Select 2 or more datasets of the same kind (Estimate Curves or CAP Merit Lists) to compare:
                </p>
                <Button variant="primary" size="sm" onClick={handleCompare} disabled={comparing}>
                  {comparing ? 'Comparing…' : `Compare Selected (${compareIds.length})`}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {datasets
                  .filter((d) => d.datasetKind === 'PERCENTILE_ESTIMATE' || d.datasetKind === 'STATE_MERIT_MAPPING')
                  .map((d) => (
                    <label
                      key={d._id}
                      className={`px-3 py-1.5 rounded-xl border text-xs cursor-pointer flex items-center gap-2 ${
                        compareIds.includes(d._id)
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-800 font-bold'
                          : 'bg-gray-50 border-gray-200 text-gray-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={compareIds.includes(d._id)}
                        onChange={() => toggleCompareId(d._id)}
                      />
                      <span>
                        [{d.datasetKind === 'STATE_MERIT_MAPPING' ? 'CAP' : 'EST'}] {d.name} ({d.examYear} {d.examGroup})
                      </span>
                    </label>
                  ))}
              </div>
            </div>

            {compareResult && (
              <div className="table-shell overflow-x-auto">
                <table className="data-table text-xs">
                  <thead>
                    <tr>
                      <th>
                        {compareResult.kind === 'PERCENTILE_ESTIMATE' ? 'Score (/200)' : 'Percentile'}
                      </th>
                      {compareResult.series?.map((s: any) => (
                        <th key={s.datasetId}>
                          {s.name} ({s.examYear})
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {compareResult.checkpoints?.map((cp: number, idx: number) => (
                      <tr key={cp}>
                        <td className="py-2 px-3 font-mono font-bold">{cp}</td>
                        {compareResult.series?.map((s: any) => {
                          const pt = s.points[idx];
                          return (
                            <td key={s.datasetId} className="py-2 px-3 font-mono">
                              {compareResult.kind === 'PERCENTILE_ESTIMATE'
                                ? pt?.min !== null
                                  ? `${pt.min}% – ${pt.max}%`
                                  : '—'
                                : pt?.minMeritNo !== null
                                ? `#${pt.minMeritNo.toLocaleString('en-IN')} – #${pt.maxMeritNo.toLocaleString('en-IN')}`
                                : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'rules' ? (
          <form
            onSubmit={handleSaveRules}
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-6 space-y-4 max-w-2xl"
          >
            <h2 style={{ color: 'var(--text)' }} className="text-sm font-bold">
              Configure Examination Year Rules (Best-Attempt & Pattern Policy)
            </h2>
            <p className="text-xs text-gray-500">
              In MHT-CET 2026, two attempts were conducted and only the higher total percentile across attempts was used for CAP admission (subject percentiles were not combined independently across attempts).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Exam Year</label>
                <input
                  type="number"
                  value={ruleYear}
                  onChange={(e) => setRuleYear(e.target.value)}
                  className="form-input !h-9 !text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Group</label>
                <select
                  value={ruleGroup}
                  onChange={(e) => setRuleGroup(e.target.value as 'PCM' | 'PCB')}
                  className="form-select !h-9 !text-xs"
                >
                  <option value="PCM">PCM</option>
                  <option value="PCB">PCB</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Attempts Allowed</label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={ruleAttempts}
                  onChange={(e) => setRuleAttempts(e.target.value)}
                  className="form-input !h-9 !text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Best Attempt Rule</label>
                <select
                  value={rulePolicy}
                  onChange={(e) => setRulePolicy(e.target.value as any)}
                  className="form-select !h-9 !text-xs"
                >
                  <option value="BEST_TOTAL_PERCENTILE">BEST_TOTAL_PERCENTILE (2026 Rule)</option>
                  <option value="SINGLE_ATTEMPT">SINGLE_ATTEMPT</option>
                  <option value="LATEST_ATTEMPT">LATEST_ATTEMPT</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={ruleSubjectIndep}
                onChange={(e) => setRuleSubjectIndep(e.target.checked)}
              />
              Allow independent best subject percentiles across attempts (disabled for 2026)
            </label>
            <input
              type="url"
              value={ruleSourceUrl}
              onChange={(e) => setRuleSourceUrl(e.target.value)}
              placeholder="Official Brochure / Notification URL"
              className="form-input !h-9 !text-xs"
              required
            />
            <Button type="submit" variant="primary" disabled={savingRules}>
              {savingRules ? 'Saving Version…' : 'Save New Rule Version'}
            </Button>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sources.map((src) => (
              <div
                key={src._id}
                style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
                className="rounded-2xl border p-5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p style={{ color: 'var(--text)' }} className="font-bold text-sm">
                    {src.name}
                  </p>
                  <Badge
                    variant={src.verificationStatus === 'VERIFIED_OFFICIAL' ? 'green' : 'amber'}
                    size="sm"
                  >
                    {src.verificationStatus}
                  </Badge>
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs leading-relaxed">
                  {src.description}
                </p>
                <div className="pt-2 flex items-center justify-between text-[11px] text-gray-500">
                  <span>
                    Year: {src.examYear} · Group: {src.examGroup} · Confidence: {src.confidenceLevel}
                  </span>
                  <a
                    href={src.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-600 font-semibold hover:underline"
                  >
                    Source Link ↗
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
