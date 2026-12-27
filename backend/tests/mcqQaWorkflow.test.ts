import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import {
  auditSingleQuestion,
  buildBankDuplicateContext,
  buildQuestionDuplicateKey,
  findKatexParseErrors,
  findSymbolCorruption,
  hasRawLatexOutsideMath,
  hasUnbalancedMathDelimiters,
  normalizeSemanticText,
  sanitizeDeterministicFormatting,
} from '../src/services/questionQaValidator.service';
import { McqAgenticWorkflowService } from '../src/services/mcqAgenticWorkflow.service';
import { QuestionBank } from '../src/models/QuestionBank.model';
import { BankQuestion } from '../src/models/BankQuestion.model';

jest.mock('../src/models/QuestionBank.model');
jest.mock('../src/models/BankQuestion.model');

describe('Agentic MCQ Quality Assurance & Validation Workflow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. LaTeX, KaTeX & Symbol Formatting Checks
  // =========================================================================
  describe('Symbol, Delimiter & KaTeX Validation', () => {
    it('detects unbalanced math delimiters and passes balanced math', () => {
      expect(hasUnbalancedMathDelimiters('Find $\\vec{P} + \\vec{Q}$.')).toBe(false);
      expect(hasUnbalancedMathDelimiters('Find $\\vec{P} + \\vec{Q}.')).toBe(true);
      expect(hasUnbalancedMathDelimiters('Evaluate \\(x^2 + 1')).toBe(true);
      expect(hasUnbalancedMathDelimiters('Display $$E = mc^2$$ equation')).toBe(false);
    });

    it('detects real KaTeX syntax errors inside delimited math', () => {
      expect(findKatexParseErrors('Velocity is $v = \\frac{ds}{dt}$')).toHaveLength(0);
      const errs = findKatexParseErrors('Velocity is $v = \\frac{ds}{dt$');
      expect(errs.length).toBeGreaterThan(0);
    });

    it('detects raw LaTeX commands and braced exponents outside $...$', () => {
      expect(hasRawLatexOutsideMath('Force is $\\vec{F} = m\\vec{a}$.')).toBe(false);
      expect(hasRawLatexOutsideMath('Force is \\vec{F} = m\\vec{a}.')).toBe(true);
      expect(hasRawLatexOutsideMath('Unit is m^{2}/s^{2}')).toBe(true);
    });

    it('detects PDF PUA glyphs, replacement chars, and leaked HTML entities', () => {
      expect(findSymbolCorruption('A \uF0AE B')).toContain('Private-Use-Area');
      expect(findSymbolCorruption('Value is \uFFFD')).toContain('replacement character');
      expect(findSymbolCorruption('Angle 30&deg;')).toContain('HTML entities');
      expect(findSymbolCorruption('Clean text with $30^{\\circ}$')).toBeNull();
    });
  });

  // =========================================================================
  // 2. Deterministic Sanitization & Multi-Criteria Auditing
  // =========================================================================
  describe('Deterministic Sanitation & Auditing', () => {
    it('auto-sanitizes option prefixes, PUA arrows, HTML entities, and isolated LaTeX', () => {
      const sanitized = sanitizeDeterministicFormatting({
        questionText: 'Calculate \\vec{F} when angle is 30&deg; and A \uF0AE B.',
        options: ['(A) 10 N', 'B. 20&times;10^{2} N', '3) \\frac{1}{2}', '  40 N  '],
        correctOptionIndex: 0,
        explanation: '',
      });

      expect(sanitized.autoFixed).toBe(true);
      expect(sanitized.questionText).toContain('$\\vec{F}$');
      expect(sanitized.questionText).toContain('$\\rightarrow$');
      expect(sanitized.options[0]).toBe('10 N');
      expect(sanitized.options[1]).toContain('$\\times$');
      expect(sanitized.options[2]).toContain('$\\frac{1}{2}$');
      expect(sanitized.options[3]).toBe('40 N');
    });

    it('flags missing answers, duplicate options, truncated stems, and explanation conflicts', () => {
      const missingRes = auditSingleQuestion({
        questionNumber: 1,
        chapter: 'Rotational Dynamics',
        questionText: 'What is the moment of inertia of a solid sphere about its diameter?',
        options: ['$\\frac{2}{5}MR^2$', '$\\frac{2}{3}MR^2$', '$\\frac{1}{2}MR^2$', '$MR^2$'],
        correctOptionIndex: -1,
      });
      expect(missingRes.qaStatus).toBe('FAILED');
      expect(missingRes.qaIssues.some((i) => i.code === 'MISSING_ANSWER')).toBe(true);

      const conflictAndDupRes = auditSingleQuestion({
        questionNumber: 2,
        chapter: 'General',
        questionText: 'Given the circuit shown in the figure find current...',
        options: ['2 A', '2 a', '4 A', '6 A'],
        correctOptionIndex: 0,
        explanation: 'Solving V = IR gives I = 4 A. Hence correct answer is (C).',
        hasDiagram: false,
      });
      const codes = conflictAndDupRes.qaIssues.map((i) => i.code);
      expect(codes).toContain('INCOMPLETE_STEM');
      expect(codes).toContain('DUPLICATE_OPTIONS');
      expect(codes).toContain('ANSWER_EXPLANATION_CONFLICT');
      expect(codes).toContain('MISSING_CHAPTER');
      expect(codes).toContain('MISSING_DIAGRAM_FLAG');
      expect(conflictAndDupRes.qaStatus).toBe('FAILED');
    });

    it('detects duplicate question numbers and duplicate stems in bank context', () => {
      const ctx = buildBankDuplicateContext([
        { questionNumber: 1, questionText: 'Find the dimensional formula of Planck constant.', options: ['a', 'b', 'c', 'd'], correctOptionIndex: 0 },
        { questionNumber: 1, questionText: 'Find the dimensional formula of Planck constant.', options: ['a', 'b', 'c', 'd'], correctOptionIndex: 0 },
      ]);
      expect(ctx.duplicateQuestionNumbers.has(1)).toBe(true);
      expect(ctx.duplicateKeys.size).toBe(1);
      expect(ctx.duplicateConflictKeys.size).toBe(0);
    });

    it('normalizes math formatting and handles shuffled options while avoiding diagram false positives', () => {
      expect(normalizeSemanticText('$4 : 3$')).toBe(normalizeSemanticText('4 : 3'));
      expect(normalizeSemanticText('$6300\\ \\text{\\AA}$')).toBe(normalizeSemanticText('6300 Å'));
      expect(normalizeSemanticText('$8\\pi^2$')).not.toBe(normalizeSemanticText('$4\\pi^2$'));

      const q1 = {
        questionNumber: 56,
        chapter: 'Optics',
        questionText: 'Find the ratio of intensities for the given coherent waves.',
        options: ['$1:1$', '$1:10$', '$1:100$', '$1:1000$'],
        correctOptionIndex: 1,
        hasDiagram: false,
      };
      const q2 = {
        questionNumber: 302,
        chapter: 'Optics',
        questionText: 'Find the ratio of intensities for the given coherent waves',
        options: ['1:1000', '1:1', '1:10', '1:100'],
        correctOptionIndex: 2, // Same value 1:10
        hasDiagram: false,
      };
      expect(buildQuestionDuplicateKey(q1)).toBe(buildQuestionDuplicateKey(q2));

      const diagUnlinked1 = {
        questionNumber: 1,
        questionText: 'What is the IUPAC name of the following compound?',
        options: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 0,
        hasDiagram: true,
      };
      const diagUnlinked2 = {
        questionNumber: 2,
        questionText: 'What is the IUPAC name of the following compound?',
        options: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        hasDiagram: true,
      };
      expect(buildQuestionDuplicateKey(diagUnlinked1)).toBeNull();
      const diagCtx = buildBankDuplicateContext([diagUnlinked1, diagUnlinked2]);
      expect(diagCtx.duplicateKeys.size).toBe(0);
      expect(diagCtx.duplicateConflictKeys.size).toBe(0);
    });
  });

  // =========================================================================
  // 2b. Safe Duplicate Auto-Merge & Conflict Preservation
  // =========================================================================
  describe('Duplicate Question Resolution', () => {
    it('auto-merges exact/shuffled duplicates with agreeing answers, backfills missing answer/explanation, and keeps conflicts', async () => {
      const workflow = new McqAgenticWorkflowService();
      const bankId = '65f1a2b3c4d5e6f7a8b9c099';

      const docs = [
        // Safe merge group (shuffled options, one missing answer, one has answer + explanation)
        {
          _id: 'dup-keep-unset',
          directoryId: bankId,
          questionNumber: 10,
          chapter: 'General',
          questionText: 'What is the ratio of wavelengths of two stars at given temperatures?',
          options: ['$1:1$', '$1:10$', '$1:100$', '$1:1000$'],
          correctOptionIndex: -1,
          explanation: '',
          hasDiagram: false,
          qaStatus: 'FAILED',
          qaIssues: [{ code: 'DUPLICATE_QUESTION_TEXT', severity: 'MEDIUM', field: 'questionText', message: 'old' }],
        },
        {
          _id: 'dup-donor-answered',
          directoryId: bankId,
          questionNumber: 42,
          chapter: 'Radiation',
          questionText: 'What is the ratio of wavelengths of two stars at given temperatures',
          options: ['1:1000', '1:1', '1:10', '1:100'],
          correctOptionIndex: 2, // 1:10
          answerSource: 'PDF_KEY',
          explanation: 'Using Wien displacement law gives 1:10.',
          hasDiagram: false,
          qaStatus: 'PASSED',
          qaIssues: [],
        },
        // Conflicting answer group (MUST NOT delete either copy!)
        {
          _id: 'conflict-1',
          directoryId: bankId,
          questionNumber: 108,
          chapter: 'SHM',
          questionText: 'Find the force constant for the given simple harmonic oscillator.',
          options: ['$2\\pi^2$', '$4\\pi^2$', '$8\\pi^2$', '$16\\pi^2$'],
          correctOptionIndex: 2, // 8pi^2
          explanation: '',
          hasDiagram: false,
          qaStatus: 'NEEDS_REVIEW',
          qaIssues: [],
        },
        {
          _id: 'conflict-2',
          directoryId: bankId,
          questionNumber: 146,
          chapter: 'SHM',
          questionText: 'Find the force constant for the given simple harmonic oscillator.',
          options: ['16\\pi^2', '8\\pi^2', '2\\pi^2', '4\\pi^2'],
          correctOptionIndex: 3, // 4pi^2 (disagrees!)
          explanation: '',
          hasDiagram: false,
          qaStatus: 'NEEDS_REVIEW',
          qaIssues: [],
        },
      ];

      (BankQuestion.find as any)
        .mockReturnValueOnce({
          sort: jest.fn<() => Promise<any>>().mockResolvedValue(docs),
        })
        .mockReturnValueOnce({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue(docs.filter((d) => d._id !== 'dup-keep-unset')),
        });
      (BankQuestion.bulkWrite as any).mockResolvedValue({});
      (BankQuestion.deleteMany as any).mockResolvedValue({ deletedCount: 1 });
      (QuestionBank.findById as any).mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn<() => Promise<any>>().mockResolvedValue({ qaSummary: { autoFixedCount: 2 } }),
        }),
      });
      (QuestionBank.findByIdAndUpdate as any).mockResolvedValue({});

      const result = await workflow.resolveDuplicateQuestions(bankId);
      expect(result.mergedGroupsCount).toBe(1);
      expect(result.removedCount).toBe(1);
      expect(result.conflictGroupsCount).toBe(1);
      expect(result.totalQuestions).toBe(3);

      // Deleted the lower-scoring unset copy; kept the answered copy
      expect(BankQuestion.deleteMany).toHaveBeenCalledWith({
        _id: { $in: ['dup-keep-unset'] },
        directoryId: bankId,
      });

      // Re-audit cleared duplicate note on keeper and marked conflict copies with DUPLICATE_ANSWER_CONFLICT
      const reauditCalls = (BankQuestion.bulkWrite as any).mock.calls;
      const reauditOps = reauditCalls[reauditCalls.length - 1][0];
      const keeperOp = reauditOps.find((op: any) => op.updateOne.filter._id === 'dup-donor-answered');
      expect(keeperOp.updateOne.update.$set.qaIssues.some((i: any) => i.code === 'DUPLICATE_QUESTION_TEXT')).toBe(false);

      const conflict1Op = reauditOps.find((op: any) => op.updateOne.filter._id === 'conflict-1');
      const conflict2Op = reauditOps.find((op: any) => op.updateOne.filter._id === 'conflict-2');
      expect(conflict1Op.updateOne.update.$set.qaIssues.some((i: any) => i.code === 'DUPLICATE_ANSWER_CONFLICT')).toBe(true);
      expect(conflict2Op.updateOne.update.$set.qaIssues.some((i: any) => i.code === 'DUPLICATE_ANSWER_CONFLICT')).toBe(true);
      expect(result.qaSummary?.autoFixedCount).toBe(3); // previous 2 + 1 removed
    });
  });

  // =========================================================================
  // 3. Agentic Workflow Integration (Stage 1 -> Stage 2 -> Stage 3 Gate)
  // =========================================================================
  describe('McqAgenticWorkflowService Pipeline', () => {
    it('executes Stage 1 auto-repair, Stage 2 AI solve/mismatch flagging, and Stage 3 validation gate', async () => {
      const workflow = new McqAgenticWorkflowService();
      process.env.GEMINI_API_KEY = 'test-fake-key';

      const bankDoc = {
        _id: '65f1a2b3c4d5e6f7a8b9c011',
        subject: 'Physics',
        qaStatus: 'IDLE',
      };

      const q1Id = '65f1a2b3c4d5e6f7a8b9c101';
      const q2Id = '65f1a2b3c4d5e6f7a8b9c102';
      const qDocs = [
        {
          _id: q1Id,
          directoryId: bankDoc._id,
          questionNumber: 1,
          chapter: 'Vectors',
          questionText: 'Find magnitude of \\vec{A} = 3\\hat{i} + 4\\hat{j}.',
          options: ['(A) 3', '4', '5', '7'],
          correctOptionIndex: -1, // Missing answer -> should be solved by AI
          explanation: '',
          hasDiagram: false,
        },
        {
          _id: q2Id,
          directoryId: bankDoc._id,
          questionNumber: 2,
          chapter: 'Kinematics',
          questionText: 'If $v = u + at$ with $u=0, a=2, t=5$, find $v$.',
          options: ['5 m/s', '10 m/s', '15 m/s', '20 m/s'],
          correctOptionIndex: 0, // Wrong PDF key (0 instead of 1) -> should flag AI_ANSWER_MISMATCH without overwriting
          explanation: '',
          hasDiagram: false,
        },
      ];

      (QuestionBank.findById as any).mockResolvedValue(bankDoc);
      (QuestionBank.findByIdAndUpdate as any).mockResolvedValue({});
      (BankQuestion.find as any).mockReturnValue({
        sort: jest.fn<() => Promise<any>>().mockResolvedValue(qDocs),
      });
      (BankQuestion.bulkWrite as any).mockResolvedValue({ modifiedCount: 2 });

      // Stub AI batch call cleanly
      jest.spyOn(workflow as any, 'runAiBatchAudit').mockResolvedValue([
        {
          id: q1Id,
          fixedQuestionText: 'Find magnitude of $\\vec{A} = 3\\hat{i} + 4\\hat{j}$.',
          fixedOptions: ['3', '4', '5', '7'],
          fixedExplanation: '$|\\vec{A}| = \\sqrt{3^2 + 4^2} = 5$.',
          solvedOptionIndex: 2,
          isMarkedAnswerCorrect: true,
          confidence: 'HIGH',
          qaNotes: 'Wrapped LaTeX in $...$ and solved missing key.',
        },
        {
          id: q2Id,
          fixedQuestionText: 'If $v = u + at$ with $u=0, a=2, t=5$, find $v$.',
          fixedOptions: ['5 m/s', '10 m/s', '15 m/s', '20 m/s'],
          fixedExplanation: '$v = 0 + 2 \\times 5 = 10\\text{ m/s}$, so Option B is correct.',
          solvedOptionIndex: 1,
          isMarkedAnswerCorrect: false,
          confidence: 'HIGH',
          qaNotes: 'Derived 10 m/s (Option B) rather than 5 m/s (Option A).',
        },
      ]);

      const summary = await workflow.auditQuestionBank(bankDoc._id, 'verify_all');
      expect(summary).not.toBeNull();
      expect(summary!.totalAudited).toBe(2);
      expect(summary!.passedCount).toBe(1); // Q1 repaired & solved -> PASSED
      expect(summary!.failedCount).toBe(1); // Q2 mismatch flagged -> FAILED
      expect(summary!.aiSolvedCount).toBe(1);
      expect(summary!.answerMismatchCount).toBe(1);

      const bulkArg = (BankQuestion.bulkWrite as any).mock.calls[0][0];
      // Q1 received AI-solved answer 2 and sanitized text
      expect(bulkArg[0].updateOne.update.$set.correctOptionIndex).toBe(2);
      expect(bulkArg[0].updateOne.update.$set.answerSource).toBe('AI_SOLVED');
      expect(bulkArg[0].updateOne.update.$set.qaStatus).toBe('PASSED');

      // Q2 kept original PDF key (0) untouched, suggested 1, and flagged AI_ANSWER_MISMATCH
      expect(bulkArg[1].updateOne.update.$set.correctOptionIndex).toBe(0);
      expect(bulkArg[1].updateOne.update.$set.aiSuggestedOptionIndex).toBe(1);
      expect(bulkArg[1].updateOne.update.$set.qaStatus).toBe('FAILED');
      expect(
        bulkArg[1].updateOne.update.$set.qaIssues.some((i: any) => i.code === 'AI_ANSWER_MISMATCH')
      ).toBe(true);
    });
  });
});
