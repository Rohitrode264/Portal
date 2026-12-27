import fs from 'fs';
import path from 'path';
import { MHTCETDataSource } from '../models/MHTCETDataSource.model';
import { MHTCETReferenceDataset } from '../models/MHTCETReferenceDataset.model';
import { MHTCETPercentileEstimate } from '../models/MHTCETPercentileEstimate.model';
import { MHTCETStateMeritMapping } from '../models/MHTCETStateMeritMapping.model';

const DATA_DIR = path.resolve(__dirname, '../data/mhtcet');

/**
 * Idempotently seeds authentic MHT-CET reference sources, year exam rules,
 * secondary historical marks-vs-percentile tables, and official FE2025/FE2026
 * Maharashtra State CAP PCM merit mappings into MongoDB.
 */
export async function seedMHTCETReferenceData(): Promise<void> {
  try {
    // 1. Official metadata, sources, and year rules
    const metaPath = path.join(DATA_DIR, 'official_exam_metadata.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

      for (const src of meta.sources || []) {
        await MHTCETDataSource.findOneAndUpdate(
          { code: src.code },
          {
            $setOnInsert: {
              ...src,
              extractedAt: new Date(meta.extractedAt || Date.now()),
              isActive: true,
            },
          },
          { upsert: true }
        );
      }

      for (const yr of meta.yearRules || []) {
        const exists = await MHTCETReferenceDataset.findOne({
          datasetKind: 'EXAM_RULE_CONFIG',
          examYear: yr.examYear,
          examGroup: yr.examGroup,
        });
        if (!exists) {
          await MHTCETReferenceDataset.create({
            name: `MHT-CET ${yr.examYear} ${yr.examGroup} Examination Rules`,
            version: yr.version,
            datasetKind: 'EXAM_RULE_CONFIG',
            examYear: yr.examYear,
            examGroup: yr.examGroup,
            sourceName: `Official MHT-CET ${yr.examYear} Brochure`,
            sourceType: 'OFFICIAL_CET_CELL',
            sourceUrl: yr.sourceUrl,
            verificationStatus: 'VERIFIED_OFFICIAL',
            confidenceLevel: 'HIGH',
            isActive: true,
            isFrozen: true,
            recordCount: 1,
            coverageSummary: {},
            yearRules: yr.rules,
            extractedAt: new Date(meta.extractedAt || Date.now()),
            lastUpdatedAt: new Date(),
            notes: yr.rules.notes,
          });
        }
      }
    }

    // 2. Secondary historical marks-vs-percentile estimates
    const estPath = path.join(DATA_DIR, 'secondary_marks_vs_percentile.json');
    if (fs.existsSync(estPath)) {
      const estData = JSON.parse(fs.readFileSync(estPath, 'utf8'));
      for (const ds of estData.datasets || []) {
        // Ensure source entry exists
        await MHTCETDataSource.findOneAndUpdate(
          { code: ds.code },
          {
            $setOnInsert: {
              code: ds.code,
              name: ds.name,
              sourceType: 'SECONDARY_PUBLISHED',
              sourceUrl: ds.sourceUrl,
              examYear: ds.examYear,
              examGroup: ds.examGroup,
              verificationStatus: ds.verificationStatus,
              confidenceLevel: ds.confidenceLevel,
              description: ds.notes,
              reportedScoreRange: ds.reportedScoreRange,
              extractedAt: new Date(),
              isActive: true,
            },
          },
          { upsert: true }
        );

        const existingDs = await MHTCETReferenceDataset.findOne({
          datasetKind: 'PERCENTILE_ESTIMATE',
          examYear: ds.examYear,
          examGroup: ds.examGroup,
          sourceName: ds.sourceName,
          version: ds.version,
        });

        if (!existingDs) {
          const created = await MHTCETReferenceDataset.create({
            name: ds.name,
            version: ds.version,
            datasetKind: 'PERCENTILE_ESTIMATE',
            examYear: ds.examYear,
            examGroup: ds.examGroup,
            sourceName: ds.sourceName,
            sourceType: 'SECONDARY_PUBLISHED',
            sourceUrl: ds.sourceUrl,
            verificationStatus: 'SECONDARY_ESTIMATE',
            confidenceLevel: ds.confidenceLevel,
            isActive: true,
            isFrozen: false,
            recordCount: ds.intervals.length,
            coverageSummary: {
              minScore: ds.intervals[0].rawScoreMin,
              maxScore: ds.intervals[ds.intervals.length - 1].rawScoreMax,
              minPercentile: ds.intervals[0].percentileMin,
              maxPercentile: ds.intervals[ds.intervals.length - 1].percentileMax,
            },
            extractedAt: new Date(),
            lastUpdatedAt: new Date(),
            notes: ds.notes,
          });

          await MHTCETPercentileEstimate.insertMany(
            ds.intervals.map((iv: any) => ({
              datasetId: created._id,
              examYear: ds.examYear,
              examGroup: ds.examGroup,
              totalMarks: ds.totalMarks,
              rawScoreMin: iv.rawScoreMin,
              rawScoreMax: iv.rawScoreMax,
              percentileMin: iv.percentileMin,
              percentileMax: iv.percentileMax,
              sourceName: ds.sourceName,
              sourceUrl: ds.sourceUrl,
              reportedScoreRange: ds.reportedScoreRange,
              confidenceLevel: ds.confidenceLevel,
              weight: ds.weight,
            }))
          );
        }
      }
    }

    // 3. Official Maharashtra State CAP Final Merit Lists (2026 and 2025)
    const meritConfigs = [
      {
        file: 'fe2026_pcm_merit.json',
        year: 2026,
        name: 'FE2026 Maharashtra State Final PCM Merit List (CAP)',
        version: '2026.1-official',
        sourceName: 'State CET Cell FE2026 Final Merit List',
        sourceUrl:
          'https://cappublicdocs2026.blob.core.windows.net/meritlists/final/FE2026_PCMMH_MeritList_Final.pdf',
      },
      {
        file: 'fe2025_pcm_merit.json',
        year: 2025,
        name: 'FE2025 Maharashtra State Final PCM Merit List (CAP)',
        version: '2025.1-official',
        sourceName: 'State CET Cell FE2025 Final Merit List',
        sourceUrl:
          'https://fe2025.mahacet.org/MeritListFiles/Final/FE2025_PCMMH_MeritList_Final.pdf',
      },
    ];

    for (const cfg of meritConfigs) {
      const filePath = path.join(DATA_DIR, cfg.file);
      if (!fs.existsSync(filePath)) continue;

      const existingMerit = await MHTCETReferenceDataset.findOne({
        datasetKind: 'STATE_MERIT_MAPPING',
        examYear: cfg.year,
        examGroup: 'PCM',
        version: cfg.version,
      });
      if (existingMerit) continue;

      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const records = parsed.records || [];
      if (records.length === 0) continue;

      const created = await MHTCETReferenceDataset.create({
        name: cfg.name,
        version: cfg.version,
        datasetKind: 'STATE_MERIT_MAPPING',
        examYear: cfg.year,
        examGroup: 'PCM',
        sourceName: cfg.sourceName,
        sourceType: 'OFFICIAL_CAP_MERIT',
        sourceUrl: cfg.sourceUrl,
        verificationStatus: 'VERIFIED_OFFICIAL',
        confidenceLevel: 'HIGH',
        isActive: true,
        isFrozen: true,
        recordCount: records.length,
        coverageSummary: {
          minPercentile: parsed.minPercentile,
          maxPercentile: parsed.maxPercentile,
          totalMeritCandidates: parsed.mhtCetCount,
          excludedNonCetCount: parsed.excludedNonCetCount,
        },
        extractedAt: new Date(),
        lastUpdatedAt: new Date(),
        notes: `Extracted ${parsed.mhtCetCount} MHT-CET-PCM CAP candidates; excluded ${parsed.excludedNonCetCount} non-CET entries (${JSON.stringify(parsed.excludedTypes || {})}). All PII stripped.`,
      });

      const BATCH = 1000;
      for (let i = 0; i < records.length; i += BATCH) {
        const slice = records.slice(i, i + BATCH).map((r: any) => ({
          datasetId: created._id,
          examYear: cfg.year,
          examGroup: 'PCM',
          totalPercentile: r.p,
          minMeritNo: r.minMerit,
          maxMeritNo: r.maxMerit,
          candidateCount: r.count,
          mathPercentileMin: r.mathMin,
          mathPercentileMax: r.mathMax,
          physicsPercentileMin: r.phyMin,
          physicsPercentileMax: r.phyMax,
          chemistryPercentileMin: r.chemMin,
          chemistryPercentileMax: r.chemMax,
        }));
        await MHTCETStateMeritMapping.insertMany(slice);
      }

      console.log(
        `[MHT-CET Seeder] Loaded ${cfg.year} CAP PCM merit mapping (${records.length} percentile bands covering ${parsed.mhtCetCount} candidates).`
      );
    }
  } catch (err) {
    console.error('[MHT-CET Seeder] Failed to seed reference data:', err);
  }
}
