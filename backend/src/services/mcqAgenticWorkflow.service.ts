import { Types } from 'mongoose';
import { BankQuestion, IBankQuestion, IQaIssue } from '../models/BankQuestion.model';
import { IQuestionBankQaSummary, QuestionBank } from '../models/QuestionBank.model';
import {
  auditSingleQuestion,
  buildBankDuplicateContext,
  buildQuestionDuplicateKey,
  findKatexParseErrors,
  hasUnbalancedMathDelimiters,
  hasRawLatexOutsideMath,
  normalizeSemanticText,
  sanitizeDeterministicFormatting,
} from './questionQaValidator.service';

export type QaAuditMode = 'issues_only' | 'verify_all';

interface AiQaItemResult {
  id: string;
  fixedQuestionText: string;
  fixedOptions: string[];
  fixedExplanation: string;
  solvedOptionIndex: number;
  isMarkedAnswerCorrect: boolean;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  qaNotes: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export class McqAgenticWorkflowService {
  private activeAudits = new Set<string>();

  private getApiKey(): string {
    return (process.env.GEMINI_API_KEY || '').trim();
  }

  public isAuditRunning(directoryId: string): boolean {
    return this.activeAudits.has(directoryId);
  }

  /**
   * Computes and saves the rolled-up QA summary counters on QuestionBank from its BankQuestions.
   */
  public async recomputeBankQaSummary(
    directoryId: string,
    autoFixedDelta = 0
  ): Promise<IQuestionBankQaSummary> {
    const questions = await BankQuestion.find({ directoryId }).lean();
    let passedCount = 0;
    let needsReviewCount = 0;
    let failedCount = 0;
    let missingAnswerCount = 0;
    let symbolIssueCount = 0;
    let aiSolvedCount = 0;
    let answerMismatchCount = 0;

    for (const q of questions) {
      if (q.qaStatus === 'PASSED') passedCount++;
      else if (q.qaStatus === 'NEEDS_REVIEW') needsReviewCount++;
      else if (q.qaStatus === 'FAILED') failedCount++;

      if (q.correctOptionIndex < 0 || q.correctOptionIndex > 3) {
        missingAnswerCount++;
      }
      if (q.answerSource === 'AI_SOLVED') {
        aiSolvedCount++;
      }

      const issues = q.qaIssues || [];
      if (
        issues.some((i) =>
          [
            'UNBALANCED_MATH_DELIMITERS',
            'LATEX_SYNTAX_ERROR',
            'RAW_LATEX_OUTSIDE_MATH',
            'SYMBOL_CORRUPTION',
          ].includes(i.code)
        )
      ) {
        symbolIssueCount++;
      }
      if (issues.some((i) => i.code === 'AI_ANSWER_MISMATCH' || i.code === 'ANSWER_EXPLANATION_CONFLICT')) {
        answerMismatchCount++;
      }
    }

    const existing = await QuestionBank.findById(directoryId).select('qaSummary').lean();
    const summary: IQuestionBankQaSummary = {
      totalAudited: questions.length,
      passedCount,
      needsReviewCount,
      failedCount,
      missingAnswerCount,
      symbolIssueCount,
      aiSolvedCount,
      answerMismatchCount,
      autoFixedCount: (existing?.qaSummary?.autoFixedCount ?? 0) + autoFixedDelta,
      lastAuditedAt: new Date(),
    };

    await QuestionBank.findByIdAndUpdate(directoryId, {
      $set: { qaSummary: summary },
    });

    return summary;
  }

  /**
   * Scores a BankQuestion candidate to pick the highest-quality canonical keeper when merging duplicates.
   */
  private scoreCanonicalQuestion(q: IBankQuestion): number {
    let score = 0;
    if (q.answerSource === 'TEACHER_EDITED') score += 40;
    if (q.hasDiagram && (q.diagramUrl || '').trim()) score += 50;
    if (typeof q.correctOptionIndex === 'number' && q.correctOptionIndex >= 0 && q.correctOptionIndex <= 3) {
      score += 30;
    }
    if (q.qaStatus === 'PASSED') score += 20;
    if ((q.explanation || '').trim().length >= 5) score += 15;
    const issuePenalty = Math.min(10, (q.qaIssues?.length || 0) * 2);
    score += 10 - issuePenalty;
    if ((q.questionText || '').includes('$') || (q.options || []).some((o) => (o || '').includes('$'))) {
      score += 5;
    }
    return score;
  }

  /**
   * Safely auto-merges exact duplicate questions (same normalized stem, option set regardless of order,
   * and compatible diagram state) whose marked answer values agree (or where only one copy is answered).
   * Preserves conflicting-answer duplicates for manual review with DUPLICATE_ANSWER_CONFLICT.
   */
  public async resolveDuplicateQuestions(
    directoryId: string,
    options?: { skipReaudit?: boolean }
  ): Promise<{
    removedCount: number;
    mergedGroupsCount: number;
    conflictGroupsCount: number;
    totalQuestions: number;
    qaSummary: IQuestionBankQaSummary | null;
  }> {
    const questions = await BankQuestion.find({ directoryId }).sort({ questionNumber: 1 });
    if (questions.length === 0) {
      return {
        removedCount: 0,
        mergedGroupsCount: 0,
        conflictGroupsCount: 0,
        totalQuestions: 0,
        qaSummary: options?.skipReaudit ? null : await this.recomputeBankQaSummary(directoryId, 0),
      };
    }

    const groups = new Map<string, IBankQuestion[]>();
    for (const q of questions) {
      const key = buildQuestionDuplicateKey(q);
      if (!key) continue;
      const list = groups.get(key) || [];
      list.push(q);
      groups.set(key, list);
    }

    const idsToDelete: any[] = [];
    const deletedIdSet = new Set<string>();
    const keeperUpdates: any[] = [];
    const conflictDetailsById = new Map<string, string>();
    let mergedGroupsCount = 0;
    let conflictGroupsCount = 0;

    for (const [, group] of groups.entries()) {
      if (group.length < 2) continue;

      const uniqueAnswers = new Set<string>();
      for (const item of group) {
        if (
          typeof item.correctOptionIndex === 'number' &&
          item.correctOptionIndex >= 0 &&
          item.correctOptionIndex <= 3
        ) {
          const normAns = normalizeSemanticText(item.options[item.correctOptionIndex] || '');
          if (normAns) uniqueAnswers.add(normAns);
        }
      }

      if (uniqueAnswers.size > 1) {
        // Conflicting answer keys: NEVER delete — annotate all copies clearly for manual review.
        conflictGroupsCount++;
        const summaryParts = group.map(
          (item) =>
            `Q${item.questionNumber} (${item.correctOptionIndex >= 0 ? `Option ${OPTION_LETTERS[item.correctOptionIndex]}` : 'Unset'})`
        );
        const msg = `Duplicate question matches ${summaryParts.join(', ')}, but marked answers disagree. Kept for manual review.`;
        for (const item of group) {
          conflictDetailsById.set(item._id.toString(), msg);
        }
        continue;
      }

      // Safe merge group (<= 1 distinct normalized answer value across all copies)
      mergedGroupsCount++;
      const sorted = [...group].sort((a, b) => {
        const diff = this.scoreCanonicalQuestion(b) - this.scoreCanonicalQuestion(a);
        if (diff !== 0) return diff;
        const numDiff = (a.questionNumber ?? 0) - (b.questionNumber ?? 0);
        if (numDiff !== 0) return numDiff;
        return a._id.toString().localeCompare(b._id.toString());
      });

      const keeper = sorted[0];
      const duplicates = sorted.slice(1);
      const patch: Record<string, any> = {};

      // Backfill missing diagram URL if present on a duplicate
      if (!(keeper.diagramUrl || '').trim()) {
        const donorWithImg = duplicates.find((d) => (d.diagramUrl || '').trim().length > 0);
        if (donorWithImg) {
          patch.diagramUrl = donorWithImg.diagramUrl!.trim();
          patch.hasDiagram = true;
          keeper.diagramUrl = patch.diagramUrl;
          keeper.hasDiagram = true;
        }
      }

      // Backfill longer explanation if keeper's explanation is missing or very short
      const keeperExp = (keeper.explanation || '').trim();
      if (keeperExp.length < 5) {
        const bestExpDonor = duplicates
          .filter((d) => (d.explanation || '').trim().length >= 5)
          .sort((a, b) => (b.explanation || '').trim().length - (a.explanation || '').trim().length)[0];
        if (bestExpDonor) {
          patch.explanation = bestExpDonor.explanation.trim();
          keeper.explanation = patch.explanation;
        }
      }

      // Backfill missing answer key matched by normalized option text (handles shuffled option orders!)
      if ((keeper.correctOptionIndex < 0 || keeper.correctOptionIndex > 3) && uniqueAnswers.size === 1) {
        const [onlyNormAns] = Array.from(uniqueAnswers);
        const mappedIdx = (keeper.options || []).findIndex(
          (opt) => normalizeSemanticText(opt) === onlyNormAns
        );
        if (mappedIdx >= 0 && mappedIdx <= 3) {
          const donor = duplicates.find(
            (d) =>
              d.correctOptionIndex >= 0 &&
              d.correctOptionIndex <= 3 &&
              normalizeSemanticText(d.options[d.correctOptionIndex] || '') === onlyNormAns
          );
          patch.correctOptionIndex = mappedIdx;
          keeper.correctOptionIndex = mappedIdx;
          if (donor?.answerSource && donor.answerSource !== 'UNSET') {
            patch.answerSource = donor.answerSource;
            keeper.answerSource = donor.answerSource;
          }
          patch.aiSuggestedOptionIndex = null;
          keeper.aiSuggestedOptionIndex = null;
        }
      }

      // Backfill generic or missing chapter
      const keeperChapter = (keeper.chapter || '').trim().toLowerCase();
      if (!keeperChapter || keeperChapter === 'general' || keeperChapter === 'unknown') {
        const donorWithChapter = duplicates.find((d) => {
          const c = (d.chapter || '').trim().toLowerCase();
          return c && c !== 'general' && c !== 'unknown';
        });
        if (donorWithChapter) {
          patch.chapter = donorWithChapter.chapter.trim();
          keeper.chapter = patch.chapter;
        }
      }

      if (Object.keys(patch).length > 0) {
        keeperUpdates.push({
          updateOne: {
            filter: { _id: keeper._id },
            update: { $set: patch },
          },
        });
      }

      for (const dup of duplicates) {
        idsToDelete.push(dup._id);
        deletedIdSet.add(dup._id.toString());
      }
    }

    if (keeperUpdates.length > 0) {
      await BankQuestion.bulkWrite(keeperUpdates);
    }

    if (idsToDelete.length > 0) {
      await BankQuestion.deleteMany({ _id: { $in: idsToDelete }, directoryId });
    }

    const remaining = questions.filter((q) => !deletedIdSet.has(q._id.toString()));
    const totalQuestions = remaining.length;

    if (idsToDelete.length > 0) {
      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: { totalQuestions },
      });
    }

    if (options?.skipReaudit) {
      return {
        removedCount: idsToDelete.length,
        mergedGroupsCount,
        conflictGroupsCount,
        totalQuestions,
        qaSummary: null,
      };
    }

    // Re-audit remaining questions deterministically so stale DUPLICATE_QUESTION_TEXT notes clear
    // immediately on keepers and false positives, and conflict notes stay accurate.
    const dupContext = buildBankDuplicateContext(remaining);
    const reauditOps: any[] = [];

    for (const q of remaining) {
      const qIdStr = q._id.toString();
      const baseAudit = auditSingleQuestion(
        {
          _id: q._id,
          questionNumber: q.questionNumber,
          chapter: q.chapter,
          questionText: q.questionText,
          options: q.options,
          correctOptionIndex: q.correctOptionIndex,
          explanation: q.explanation,
          hasDiagram: q.hasDiagram,
          diagramUrl: q.diagramUrl,
          answerSource: q.answerSource,
          aiSuggestedOptionIndex: q.aiSuggestedOptionIndex,
        },
        dupContext
      );

      const conflictDetail = conflictDetailsById.get(qIdStr);
      const issues: IQaIssue[] = baseAudit.qaIssues.map((iss) =>
        iss.code === 'DUPLICATE_ANSWER_CONFLICT' && conflictDetail
          ? { ...iss, message: conflictDetail }
          : iss
      );

      // Preserve active AI_ANSWER_MISMATCH warning when AI suggestion still disagrees with marked answer
      const hasAiMismatch =
        q.aiSuggestedOptionIndex !== null &&
        q.aiSuggestedOptionIndex !== undefined &&
        q.aiSuggestedOptionIndex >= 0 &&
        q.aiSuggestedOptionIndex !== q.correctOptionIndex;

      if (hasAiMismatch) {
        issues.push({
          code: 'AI_ANSWER_MISMATCH',
          severity: 'CRITICAL',
          field: 'correctOptionIndex',
          message: `Marked answer is Option ${OPTION_LETTERS[q.correctOptionIndex] ?? '?'}, while AI QA Agent derived Option ${OPTION_LETTERS[q.aiSuggestedOptionIndex!]}. ${q.aiVerificationNote || ''}`.trim(),
        });
      }

      const finalScore = hasAiMismatch ? Math.min(baseAudit.qaScore, 65) : baseAudit.qaScore;
      const finalStatus = issues.some((i) => i.severity === 'CRITICAL')
        ? 'FAILED'
        : baseAudit.qaStatus;

      reauditOps.push({
        updateOne: {
          filter: { _id: q._id },
          update: {
            $set: {
              qaIssues: issues,
              qaScore: finalScore,
              qaStatus: finalStatus,
              qaCheckedAt: new Date(),
            },
          },
        },
      });
    }

    if (reauditOps.length > 0) {
      await BankQuestion.bulkWrite(reauditOps);
    }

    const qaSummary = await this.recomputeBankQaSummary(directoryId, idsToDelete.length);
    console.log(
      `[McqAgenticQA] Deduplicated ${directoryId}: merged ${mergedGroupsCount} group(s), removed ${idsToDelete.length} redundant cop(ies), flagged ${conflictGroupsCount} answer-conflict group(s).`
    );

    return {
      removedCount: idsToDelete.length,
      mergedGroupsCount,
      conflictGroupsCount,
      totalQuestions,
      qaSummary,
    };
  }

  /**
   * Audits a single question document deterministically (preserving any AI mismatch warning
   * only if aiSuggestedOptionIndex still disagrees with correctOptionIndex) and saves QA fields.
   */
  public async auditAndUpdateQuestion(q: IBankQuestion): Promise<IBankQuestion> {
    const sanitized = sanitizeDeterministicFormatting({
      questionText: q.questionText,
      options: q.options,
      explanation: q.explanation,
      correctOptionIndex: q.correctOptionIndex,
    });
    if (sanitized.autoFixed) {
      q.questionText = sanitized.questionText;
      q.options = sanitized.options;
      q.explanation = sanitized.explanation;
    }

    const baseAudit = auditSingleQuestion({
      _id: q._id,
      questionNumber: q.questionNumber,
      chapter: q.chapter,
      questionText: q.questionText,
      options: q.options,
      correctOptionIndex: q.correctOptionIndex,
      explanation: q.explanation,
      hasDiagram: q.hasDiagram,
      diagramUrl: q.diagramUrl,
      answerSource: q.answerSource,
      aiSuggestedOptionIndex: q.aiSuggestedOptionIndex,
    });

    const issues: IQaIssue[] = [...baseAudit.qaIssues];
    if (
      q.aiSuggestedOptionIndex !== null &&
      q.aiSuggestedOptionIndex !== undefined &&
      q.aiSuggestedOptionIndex >= 0 &&
      q.aiSuggestedOptionIndex !== q.correctOptionIndex
    ) {
      issues.push({
        code: 'AI_ANSWER_MISMATCH',
        severity: 'CRITICAL',
        field: 'correctOptionIndex',
        message: `Marked answer is Option ${OPTION_LETTERS[q.correctOptionIndex] ?? '?'}, while AI QA Agent derived Option ${OPTION_LETTERS[q.aiSuggestedOptionIndex]}. ${q.aiVerificationNote || ''}`.trim(),
      });
    }

    q.qaIssues = issues;
    q.qaScore = issues.some((i) => i.code === 'AI_ANSWER_MISMATCH')
      ? Math.min(baseAudit.qaScore, 65)
      : baseAudit.qaScore;
    q.qaStatus = issues.some((i) => i.severity === 'CRITICAL')
      ? 'FAILED'
      : baseAudit.qaStatus;
    q.qaCheckedAt = new Date();

    await q.save();
    await this.recomputeBankQaSummary(q.directoryId.toString());
    return q;
  }

  /**
   * Calls Gemini for a single batch of MCQs with automatic retry and model fallback.
   */
  private async runAiBatchAudit(
    ai: any,
    candidateModels: string[],
    subject: string,
    batchPayload: Array<{
      id: string;
      questionNumber: number;
      chapter: string;
      questionText: string;
      options: string[];
      correctOptionIndex: number;
      explanation: string;
      hasDiagram: boolean;
      diagramUrl?: string;
      detectedIssues: string[];
    }>
  ): Promise<AiQaItemResult[]> {
    const { Type } = await import('@google/genai');

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        results: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              fixedQuestionText: { type: Type.STRING },
              fixedOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
              fixedExplanation: { type: Type.STRING },
              solvedOptionIndex: {
                type: Type.INTEGER,
                description: '0 for A, 1 for B, 2 for C, 3 for D; or -1 if cannot determine without missing diagram',
              },
              isMarkedAnswerCorrect: {
                type: Type.BOOLEAN,
                description: 'True if input correctOptionIndex is scientifically/mathematically valid, or true if input was -1',
              },
              confidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
              qaNotes: { type: Type.STRING },
            },
            required: [
              'id',
              'fixedQuestionText',
              'fixedOptions',
              'fixedExplanation',
              'solvedOptionIndex',
              'isMarkedAnswerCorrect',
              'confidence',
              'qaNotes',
            ],
          },
        },
      },
      required: ['results'],
    };

    const prompt = `You are a Senior MHT-CET ${subject} Quality Assurance & LaTeX Formatting Agent.
Review the batch of extracted MCQs below and perform two strict checks on EVERY question:

TASK 1 — SYMBOL, EQUATION & LATEX FORMAT REPAIR:
- Ensure ALL mathematical symbols, powers, fractions, vectors, Greek letters, chemical formulas, and units render cleanly in KaTeX inside single-dollar delimiters ($...$).
- Fix unbalanced $ signs, unclosed braces { }, broken LaTeX commands, OCR glyph corruption, or raw LaTeX tokens sitting outside $...$.
- Strip any leftover "(A)", "(B)", "1.", "a)" prefixes from options. Keep exactly 4 clean options.
- Preserve exact problem numbers and numerical values; do NOT invent new numbers or alter question meaning.

TASK 2 — ANSWER KEY SOLVING & VERIFICATION:
- Solve the MCQ carefully step-by-step.
- If input "correctOptionIndex" is -1 (missing answer key): set "solvedOptionIndex" to 0..3 and provide a concise step-by-step "fixedExplanation". Only set -1 with confidence "LOW" if the question strictly depends on a missing diagram ("hasDiagram": true and no "diagramUrl").
- If input "correctOptionIndex" is 0..3: verify whether that marked answer matches your derivation. Set "isMarkedAnswerCorrect": true if it matches; if it is clearly wrong, set "isMarkedAnswerCorrect": false, "solvedOptionIndex" to the correct 0..3 index, "confidence": "HIGH", and explain the discrepancy clearly in "qaNotes" and "fixedExplanation".

INPUT QUESTIONS (JSON):
${JSON.stringify(batchPayload)}`;

    let lastErr: any = null;
    for (const model of candidateModels) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response: any = await Promise.race([
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                temperature: 0.1,
                responseMimeType: 'application/json',
                responseSchema,
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`QA Model ${model} timed out`)), 45000)
            ),
          ]);
          const txt = (response?.text || '{}')
            .replace(/^```json\s*/i, '')
            .replace(/```\s*$/i, '')
            .trim();
          const parsed = JSON.parse(txt);
          if (Array.isArray(parsed.results)) {
            return parsed.results;
          }
          return [];
        } catch (err: any) {
          lastErr = err;
          const msg = err?.message || '';
          if (msg.includes('404') || msg.includes('NOT_FOUND') || msg.includes('timed out')) break;
          if (msg.includes('429') || msg.includes('503')) {
            await new Promise((r) => setTimeout(r, 2500 * attempt));
            continue;
          }
          break;
        }
      }
    }

    console.warn('[McqAgenticQA] Batch AI call fell back to deterministic checks:', lastErr?.message || lastErr);
    return [];
  }

  /**
   * Checks whether an AI-rewritten question improves or preserves valid KaTeX formatting.
   */
  private isSafeFormattedRewrite(
    originalText: string,
    candidateText: string,
    originalOpts: string[],
    candidateOpts: string[]
  ): boolean {
    if (!candidateText || candidateText.trim().length < 8) return false;
    if (!Array.isArray(candidateOpts) || candidateOpts.length !== 4) return false;
    if (candidateOpts.some((o) => !o || !o.trim())) return false;

    const allCandidate = [candidateText, ...candidateOpts];
    if (allCandidate.some((s) => hasUnbalancedMathDelimiters(s))) return false;
    if (allCandidate.some((s) => findKatexParseErrors(s).length > 0)) return false;

    // Also guard against AI introducing raw LaTeX outside math delimiters
    const origRawCount = [originalText, ...originalOpts].filter((s) => hasRawLatexOutsideMath(s)).length;
    const candRawCount = allCandidate.filter((s) => hasRawLatexOutsideMath(s)).length;
    if (candRawCount > origRawCount) return false;

    return true;
  }

  /**
   * Executes the full Multi-Stage Agentic QA Workflow on a Question Bank:
   * - Stage 1: Deterministic sanitation & multi-criteria structural/KaTeX audit
   * - Stage 2: AI Agentic verification, symbol repair & missing-answer solving
   * - Stage 3: Post-repair validation gate & summary persistence
   */
  public async auditQuestionBank(
    directoryId: string,
    mode: QaAuditMode = 'issues_only'
  ): Promise<IQuestionBankQaSummary | null> {
    if (this.activeAudits.has(directoryId)) {
      console.log(`[McqAgenticQA] Audit already running for directory ${directoryId}`);
      return null;
    }

    this.activeAudits.add(directoryId);
    try {
      const qBank = await QuestionBank.findById(directoryId);
      if (!qBank) return null;

      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          qaStatus: 'AUDITING',
          qaProgress: 'Stage 1/3: Merging exact duplicates & scanning LaTeX symbols, KaTeX syntax, options & answer keys...',
        },
      });

      // Automatically merge safe exact duplicates before Stage 1/2 so AI never wastes work on redundant copies
      const dedupResult = await this.resolveDuplicateQuestions(directoryId, { skipReaudit: true });

      const questions = await BankQuestion.find({ directoryId }).sort({ questionNumber: 1 });
      if (questions.length === 0) {
        const emptySummary: IQuestionBankQaSummary = {
          totalAudited: 0,
          passedCount: 0,
          needsReviewCount: 0,
          failedCount: 0,
          missingAnswerCount: 0,
          symbolIssueCount: 0,
          aiSolvedCount: 0,
          answerMismatchCount: 0,
          autoFixedCount: dedupResult.removedCount,
          lastAuditedAt: new Date(),
        };
        await QuestionBank.findByIdAndUpdate(directoryId, {
          $set: { qaStatus: 'COMPLETED', qaSummary: emptySummary },
          $unset: { qaProgress: 1 },
        });
        return emptySummary;
      }

      // STAGE 1: Deterministic Safe Auto-Fix + Initial Audit
      let autoFixedCount = dedupResult.removedCount;
      const workingCopies = questions.map((q) => {
        const sanitized = sanitizeDeterministicFormatting({
          questionText: q.questionText,
          options: q.options,
          explanation: q.explanation,
          correctOptionIndex: q.correctOptionIndex,
        });
        if (sanitized.autoFixed) {
          q.questionText = sanitized.questionText;
          q.options = sanitized.options;
          q.explanation = sanitized.explanation;
          autoFixedCount++;
        }
        if (!q.answerSource || q.answerSource === 'UNSET') {
          q.answerSource = q.correctOptionIndex >= 0 && q.correctOptionIndex <= 3 ? 'PDF_KEY' : 'UNSET';
        }
        return q;
      });

      const dupContext = buildBankDuplicateContext(workingCopies);
      const stage1Audits = new Map<string, ReturnType<typeof auditSingleQuestion>>();
      const aiTargets: IBankQuestion[] = [];

      for (const q of workingCopies) {
        const audit = auditSingleQuestion(q, dupContext);
        stage1Audits.set(q._id.toString(), audit);

        const needsAiRepair = audit.qaIssues.some((i) =>
          [
            'MISSING_ANSWER',
            'UNBALANCED_MATH_DELIMITERS',
            'LATEX_SYNTAX_ERROR',
            'RAW_LATEX_OUTSIDE_MATH',
            'SYMBOL_CORRUPTION',
            'ANSWER_EXPLANATION_CONFLICT',
            'INCOMPLETE_STEM',
            'DUPLICATE_OPTIONS',
          ].includes(i.code)
        );

        if (needsAiRepair || (mode === 'verify_all' && (!q.hasDiagram || Boolean(q.diagramUrl)))) {
          aiTargets.push(q);
        }
      }

      // STAGE 2: AI Agentic Verification & Symbol Repair
      const apiKey = this.getApiKey();
      const aiFindingsMap = new Map<string, AiQaItemResult>();

      if (apiKey && aiTargets.length > 0) {
        const { GoogleGenAI } = await import('@google/genai');
        const ai = new GoogleGenAI({ apiKey });
        const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
        const candidateModels = Array.from(
          new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'])
        );

        const BATCH_SIZE = 10;
        const totalBatches = Math.ceil(aiTargets.length / BATCH_SIZE);

        for (let b = 0; b < totalBatches; b++) {
          const slice = aiTargets.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
          await QuestionBank.findByIdAndUpdate(directoryId, {
            $set: {
              qaProgress: `Stage 2/3: AI QA Agent reviewing batch ${b + 1}/${totalBatches} (${slice.length} questions)...`,
            },
          });

          const payload = slice.map((q) => ({
            id: q._id.toString(),
            questionNumber: q.questionNumber,
            chapter: q.chapter,
            questionText: q.questionText,
            options: q.options,
            correctOptionIndex: q.correctOptionIndex,
            explanation: q.explanation || '',
            hasDiagram: Boolean(q.hasDiagram),
            diagramUrl: q.diagramUrl,
            detectedIssues: (stage1Audits.get(q._id.toString())?.qaIssues || []).map((i) => i.code),
          }));

          const batchResults = await this.runAiBatchAudit(
            ai,
            candidateModels,
            qBank.subject,
            payload
          );
          for (const resItem of batchResults) {
            if (resItem.id) {
              aiFindingsMap.set(resItem.id, resItem);
            }
          }
        }
      }

      // STAGE 3: Post-Repair Validation Gate & Bulk Save
      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          qaProgress: 'Stage 3/3: Re-validating repaired KaTeX formulas & finalizing QA scorecard...',
        },
      });

      let passedCount = 0;
      let needsReviewCount = 0;
      let failedCount = 0;
      let missingAnswerCount = 0;
      let symbolIssueCount = 0;
      let aiSolvedCount = 0;
      let answerMismatchCount = 0;

      const bulkOps: any[] = [];

      for (const q of workingCopies) {
        const qIdStr = q._id.toString();
        const aiRes = aiFindingsMap.get(qIdStr);
        let suggestedIdx: number | null = q.aiSuggestedOptionIndex ?? null;
        let verificationNote = q.aiVerificationNote || '';
        let mismatchIssue: IQaIssue | null = null;

        if (aiRes) {
          // Safe gate for text & options rewrite
          if (
            this.isSafeFormattedRewrite(
              q.questionText,
              aiRes.fixedQuestionText,
              q.options,
              aiRes.fixedOptions
            )
          ) {
            const changed =
              aiRes.fixedQuestionText.trim() !== q.questionText.trim() ||
              aiRes.fixedOptions.some((o, i) => o.trim() !== (q.options[i] || '').trim());
            if (changed) {
              q.questionText = aiRes.fixedQuestionText.trim();
              q.options = aiRes.fixedOptions.map((o) => o.trim());
              autoFixedCount++;
            }
          }

          if (
            aiRes.fixedExplanation &&
            aiRes.fixedExplanation.trim() &&
            (!q.explanation || q.explanation.trim().length < 5) &&
            !hasUnbalancedMathDelimiters(aiRes.fixedExplanation)
          ) {
            q.explanation = aiRes.fixedExplanation.trim();
          }

          // Missing answer filling
          const validSolved =
            typeof aiRes.solvedOptionIndex === 'number' &&
            aiRes.solvedOptionIndex >= 0 &&
            aiRes.solvedOptionIndex <= 3;

          if (q.correctOptionIndex < 0 && validSolved && aiRes.confidence !== 'LOW') {
            q.correctOptionIndex = aiRes.solvedOptionIndex;
            q.answerSource = 'AI_SOLVED';
            suggestedIdx = null;
            verificationNote = `Solved by AI QA Agent (${aiRes.confidence} confidence). ${aiRes.qaNotes || ''}`.trim();
          } else if (
            q.correctOptionIndex >= 0 &&
            aiRes.isMarkedAnswerCorrect === false &&
            validSolved &&
            aiRes.solvedOptionIndex !== q.correctOptionIndex &&
            aiRes.confidence === 'HIGH'
          ) {
            suggestedIdx = aiRes.solvedOptionIndex;
            verificationNote = aiRes.qaNotes || 'AI mathematical verification suggests a different option.';
            mismatchIssue = {
              code: 'AI_ANSWER_MISMATCH',
              severity: 'CRITICAL',
              field: 'correctOptionIndex',
              message: `Marked answer is Option ${OPTION_LETTERS[q.correctOptionIndex]}, but AI QA Agent derived Option ${OPTION_LETTERS[aiRes.solvedOptionIndex]}. ${verificationNote}`,
            };
          } else if (q.correctOptionIndex >= 0 && aiRes.isMarkedAnswerCorrect) {
            suggestedIdx = null;
            verificationNote = aiRes.qaNotes || 'Verified consistent by AI QA Agent.';
          } else if (aiRes.qaNotes) {
            verificationNote = aiRes.qaNotes;
          }
        }

        // Re-run deterministic audit after Stage 1 & Stage 2 repairs
        const finalAudit = auditSingleQuestion(
          {
            _id: q._id,
            questionNumber: q.questionNumber,
            chapter: q.chapter,
            questionText: q.questionText,
            options: q.options,
            correctOptionIndex: q.correctOptionIndex,
            explanation: q.explanation,
            hasDiagram: q.hasDiagram,
            diagramUrl: q.diagramUrl,
            answerSource: q.answerSource,
            aiSuggestedOptionIndex: suggestedIdx,
          },
          dupContext
        );

        const finalIssues: IQaIssue[] = [...finalAudit.qaIssues];
        if (mismatchIssue) {
          finalIssues.push(mismatchIssue);
        }

        const finalScore = mismatchIssue
          ? Math.min(finalAudit.qaScore, 65)
          : finalAudit.qaScore;
        const finalStatus = mismatchIssue ? 'FAILED' : finalAudit.qaStatus;

        if (finalStatus === 'PASSED') passedCount++;
        else if (finalStatus === 'NEEDS_REVIEW') needsReviewCount++;
        else if (finalStatus === 'FAILED') failedCount++;

        if (q.correctOptionIndex < 0 || q.correctOptionIndex > 3) missingAnswerCount++;
        if (q.answerSource === 'AI_SOLVED') aiSolvedCount++;
        if (
          finalIssues.some((i) =>
            [
              'UNBALANCED_MATH_DELIMITERS',
              'LATEX_SYNTAX_ERROR',
              'RAW_LATEX_OUTSIDE_MATH',
              'SYMBOL_CORRUPTION',
            ].includes(i.code)
          )
        ) {
          symbolIssueCount++;
        }
        if (
          finalIssues.some(
            (i) => i.code === 'AI_ANSWER_MISMATCH' || i.code === 'ANSWER_EXPLANATION_CONFLICT'
          )
        ) {
          answerMismatchCount++;
        }

        bulkOps.push({
          updateOne: {
            filter: { _id: new Types.ObjectId(qIdStr) },
            update: {
              $set: {
                questionText: q.questionText,
                options: q.options,
                explanation: q.explanation,
                correctOptionIndex: q.correctOptionIndex,
                answerSource: q.answerSource,
                aiSuggestedOptionIndex: suggestedIdx,
                aiVerificationNote: verificationNote,
                qaStatus: finalStatus,
                qaScore: finalScore,
                qaIssues: finalIssues,
                qaCheckedAt: new Date(),
              },
            },
          },
        });
      }

      if (bulkOps.length > 0) {
        await BankQuestion.bulkWrite(bulkOps);
      }

      const summary: IQuestionBankQaSummary = {
        totalAudited: workingCopies.length,
        passedCount,
        needsReviewCount,
        failedCount,
        missingAnswerCount,
        symbolIssueCount,
        aiSolvedCount,
        answerMismatchCount,
        autoFixedCount,
        lastAuditedAt: new Date(),
      };

      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          qaStatus: 'COMPLETED',
          qaSummary: summary,
        },
        $unset: { qaProgress: 1 },
      });

      console.log(
        `[McqAgenticQA] Completed audit for ${directoryId}: ${passedCount}/${workingCopies.length} PASSED, ${needsReviewCount} NEEDS_REVIEW, ${failedCount} FAILED (${aiSolvedCount} AI-solved, ${autoFixedCount} auto-fixed).`
      );

      return summary;
    } catch (err) {
      console.error(`[McqAgenticQA] Audit error for ${directoryId}:`, err);
      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: { qaStatus: 'COMPLETED' },
        $unset: { qaProgress: 1 },
      }).catch(() => {});
      return null;
    } finally {
      this.activeAudits.delete(directoryId);
    }
  }
}

export const mcqAgenticWorkflow = new McqAgenticWorkflowService();
