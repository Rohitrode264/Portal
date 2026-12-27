# MHT-CET State-Level Percentile Prediction Engine

## Overview

The MHT-CET State-Level Percentile Prediction Engine extends the institute assessment portal to estimate how a student's mock-exam performance relates to Maharashtra state-wide MHT-CET score distributions and Centralized Admission Process (CAP) engineering merit rankings, while keeping **Institute Percentile** strictly separate from **State-Level Percentile** and clearly distinguishing **Estimated** ranges from **Official** CET results.

---

## 1. Official Data Acquisition & Provenance

All reference files are seeded via `backend/src/services/mhtcetSeeder.service.ts` from verified extractions in `backend/src/data/mhtcet/`.

| Dataset / Reference | Status | Coverage & Provenance |
|---|---|---|
| CET Cell Result Processing Methodology (2026) | Official (`VERIFIED_OFFICIAL`) | Normalization formula to 7 decimals; independent subject and total percentiles; never averaged (`MHT-CET-2026-Result-Processing-Methodology.pdf`). |
| CET Cell Information Brochure (2026) | Official (`VERIFIED_OFFICIAL`) | PCM/PCB 200-mark pattern, 180-min duration, no negative marking, and AY 2026-27 two-attempt best-total-percentile rule. |
| MHT-CET 2026 PCM Attempt 1 & Attempt 2 Press Notes | Official (`VERIFIED_OFFICIAL`) | Attempt 1 (16 sessions, 454,069 appeared, 26 scorers at 100.0000000%ile); Attempt 2 (11 sessions, 285,121 appeared, 12 scorers at 100.0000000%ile). |
| FE2026 Final Maharashtra State CAP PCM Merit List | Official CAP (`VERIFIED_OFFICIAL`) | `229,563` MHT-CET-PCM candidates (`3,965` distinct 7-decimal percentile bands from `0.0038469` to `100`, excluding `2,351` Diploma/D.Voc routes, PII stripped). |
| FE2025 Final Maharashtra State CAP PCM Merit List | Official CAP (`VERIFIED_OFFICIAL`) | `203,766` MHT-CET-PCM candidates (`2,254` distinct 7-decimal percentile bands from `0.0034328` to `100`, excluding `774` Diploma/D.Voc routes, PII stripped). |
| Secondary Marks-vs-Percentile Curves (PCM & PCB) | Secondary Estimates | Published historical trend compilations (Careers360, Collegedunia, Shiksha/coaching compilations) stored separately with source URL, year, score ranges, and confidence level (`MEDIUM` / `LOW`). |

### Unavailable Public Data
Official Maharashtra CET Cell **does not publicly release raw-score-frequency distributions** by examination session/shift. Accordingly, no official marks-to-percentile tables are fabricated or inferred via Gaussian curves.

---

## 2. Calculation Modes

### Mode A: Exact MHT-CET Session Percentile (`EXACT_SESSION`)
Implemented in `computeOfficialSessionPercentile` and `MHTCETEngineService.calculateExactSessionPercentile`:
$$\text{Percentile} = 100 \times \frac{N_{\text{raw} \le S}}{N_{\text{total}}}$$
- Rounded to **7 decimal places** (`round7`).
- Calculates Total, Physics, Chemistry, and Maths/Biology percentiles **independently** (never averages subject percentiles).
- Supports dynamic session IDs (never assumes 4 fixed sessions).
- Activates **only** when a complete, verified (`VERIFIED_OFFICIAL`) session-level score-frequency distribution is uploaded via CSV (`sum(candidate_count) === total_appeared`).

### Mode B: Historical State-Level Estimation (`HISTORICAL_ESTIMATE`)
Implemented in `interpolateScoreToPercentileRange` and `MHTCETEngineService.estimateStatePercentile`:
- Scales mock scores proportionally to the 200-mark CET pattern when mock exams have non-200 `maxMarks` (clamping negative mock scores to `0`, since MHT-CET has no negative marking).
- Evaluates every active historical curve independently via piecewise linear interpolation, then aggregates the union bounds (`min`, `max`, midpoint, and inter-source `spread`).
- Returns `INSUFFICIENT_DATA` (with zero fabricated outputs) if no active reference datasets exist for the target exam group or if `totalScore > maxMarks`.

### Mode C: Percentile-to-State CAP Merit Number (`lookupMeritInSortedMappings`)
Implemented in `lookupMeritInSortedMappings` and `MHTCETEngineService.mapPercentileToStateMerit`:
- Maps estimated/official percentile ranges against FE2025 or FE2026 Final Maharashtra State PCM CAP merit records via binary search on descending percentile bands.
- Handles equal-percentile ties natively by returning the full `[minMeritNo, maxMeritNo]` band and tie count (e.g., `100.0000000` maps to `[1, 35]` in FE2026).
- Always surfaces the explicit CAP disclaimer clarifying that CAP Merit Numbers represent **only eligible MHT-CET-PCM candidates who registered for CAP engineering counselling** (e.g., `229,563` in FE2026 vs `454,069` appearing in CET Attempt 1 alone) and are **not** All-India JEE Main ranks.

---

## 3. Configurable Examination Year Rules

Stored per `(examYear, examGroup)` under `datasetKind: 'EXAM_RULE_CONFIG'` and editable by Admins:
- **2026 Two-Attempt Policy**: `attemptsAllowed = 2`, `bestAttemptRule = 'BEST_TOTAL_PERCENTILE'`, `subjectPercentilesIndependent = false`. Selects the single attempt with the higher total percentile and keeps that attempt's subject scores/percentiles intact (never combines Physics from Attempt 1 with Maths from Attempt 2).
- **2025 Policy**: `attemptsAllowed = 1`, `bestAttemptRule = 'SINGLE_ATTEMPT'`.

---

## 4. Database Architecture (MongoDB / Mongoose)

1. `mhtcet_data_sources` (`MHTCETDataSource`): Source registry, provenance URLs, verification status, confidence.
2. `mhtcet_reference_datasets` (`MHTCETReferenceDataset`): Versioned, toggleable (`isActive`, `isFrozen`) datasets and year-rule configs.
3. `mhtcet_score_distributions` (`MHTCETScoreDistribution`): Session-level raw score frequency rows for Mode A.
4. `mhtcet_percentile_estimates` (`MHTCETPercentileEstimate`): Secondary marks-vs-percentile interval curves for Mode B.
5. `mhtcet_state_merit_mappings` (`MHTCETStateMeritMapping`): Compact PII-free CAP percentile-band -> `[minMeritNo, maxMeritNo]` mappings for Mode C.
6. `mhtcet_mock_results` (`MHTCETMockResult`): Frozen historical prediction snapshots stored per student mock attempt so future dataset updates never silently alter past student results.

---

## 5. API Endpoints (`/api/mhtcet`)

### Student & Staff
- `GET /api/mhtcet/prediction/:examId` — Retrieves (or computes & freezes) the student's MHT-CET prediction snapshot (also embedded in `GET /api/student/exams/:id/result` as `statePrediction`).
- `POST /api/mhtcet/predict` — Staff/Admin ad-hoc prediction simulator.
- `GET /api/mhtcet/merit-lookup` — Direct Mode C CAP merit-number range lookup (`percentileMin`, `percentileMax`, `year`, `group`).
- `POST /api/mhtcet/admission-attempts` — Evaluates multi-attempt scores under configured year rules.

### Admin Dataset Management (`ADMIN` role)
- `GET /api/mhtcet/admin/overview` — Lists all datasets, sources, record counts, coverage, and year rules.
- `POST /api/mhtcet/admin/upload-distribution-csv` — Validates & imports Mode A session score-frequency CSV (`exam_year, exam_group, attempt, session_id, subject, raw_score, candidate_count, total_appeared, source_url`).
- `POST /api/mhtcet/admin/upload-estimates` — Validates monotonicity/bounds & imports Mode B secondary curve.
- `PATCH /api/mhtcet/admin/datasets/:id/toggle` — Activates or deactivates a dataset.
- `POST /api/mhtcet/admin/year-rules` — Saves year-configurable attempt/scoring rules.
- `GET /api/mhtcet/admin/datasets/compare` — Compares Mode B curves over a target raw score.
- `POST /api/mhtcet/admin/reseed` — Re-runs idempotent official reference seeding.

---

## 6. Statistical Validation & Limitations

Validation in `mhtcetValidation.service.ts` enforces:
- CSV column presence, score bounds (`TOTAL <= 200`, `MATHS/BIOLOGY <= 100`, `PHYSICS/CHEMISTRY <= 50`), non-negative integer counts, duplicate key rejection, and `sum(candidate_count) === total_appeared`.
- Interval non-overlap, bounds checking, and strict percentile monotonicity (`percentileMin <= percentileMax`, non-decreasing across ascending mark brackets).

**Key Limitations**:
1. Without official shift-wise CET Cell raw score distributions, mock state-level predictions are **estimates across secondary historical shift curves**, so difficulty differences between shifts create irreducible uncertainty represented by `[estimatedPercentileMin, estimatedPercentileMax]` and `sourceSpread`.
2. Proportional score scaling (`mockScore / maxMarks * 200`) assumes comparable mock difficulty and negative-marking-adjusted score equivalence; institute negative marking mocks are clamped to `0` at the lower bound.
3. FE CAP merit numbers reflect only CAP-registered engineering candidates for PCM and exclude PCB / non-CAP examinees.
