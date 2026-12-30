import { Request, Response } from "express";
import { Types } from "mongoose";
import { Exam } from "../models/Exam.model";
import { ExamSession } from "../models/ExamSession.model";
import { Student } from "../models/Student.model";
import { Enrollment } from "../models/Enrollment.model";
import { Session } from "../models/Session.model";
import { ClassConfig } from "../models/ClassConfig.model";
import { sectionService } from "../services/section.service";
import { mhtcetEngine } from "../services/mhtcetEngine.service";
import {
  applyOptionPermutation,
  createSeededRandom,
  getOptionPermutation,
  getStringSeed,
  mapCanonicalToDisplayed,
  mapDisplayedToCanonical,
  OptionLetter,
} from "../utils/examShuffle";

const VALID_OPTION_LETTERS = new Set<string>(["A", "B", "C", "D"]);
const OFFLINE_GAP_THRESHOLD_MS = 40_000; // 40s silence on 20s±3s heartbeat = genuine drop/airplane mode
const DEADLINE_GRACE_MS = 3_000;
const SUBMIT_GRACE_MS = 10_000;
const DEFAULT_MAX_TAB_SWITCHES = 3;

function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim().slice(0, 80);
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return String(xff[0]).split(",")[0].trim().slice(0, 80);
  }
  return String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 80);
}

function getUserAgent(req: Request): string {
  return String(req.headers["user-agent"] || "unknown").slice(0, 220);
}

function getExamEndTimeMs(exam: any): number | null {
  if (!exam || exam.status !== "LIVE") return null;
  const startRef = exam.scheduledAt
    ? new Date(exam.scheduledAt).getTime()
    : new Date(exam.updatedAt).getTime();
  return startRef + exam.duration * 60 * 1000;
}

function getMaxStrikes(exam: any): number {
  const raw = exam?.maxTabSwitches;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) {
    return Math.min(10, Math.floor(raw));
  }
  return DEFAULT_MAX_TAB_SWITCHES;
}

async function isStudentEnrolledInExam(studentCpId: string, exam: any): Promise<boolean> {
  const student = await Student.findOne({
    admissionNumber: studentCpId,
    status: "ACTIVE",
    cetBucket: exam.group,
  }).select("_id");
  if (!student) return false;

  const enrollment = await Enrollment.findOne({
    studentId: student._id,
    academicClassId: exam.classId,
    status: "ONGOING",
  }).select("_id");
  return Boolean(enrollment);
}

function computeAlternatingIpAlert(ipHistory: Array<{ ip: string; seenAt: Date }> = []): boolean {
  if (!Array.isArray(ipHistory) || ipHistory.length < 3) return false;
  // Detect A -> B -> A switching within a short window (classic proxy/shared-session signature,
  // unlike normal cellular tower handoff which moves A -> B cleanly)
  for (let i = 2; i < ipHistory.length; i++) {
    const a = ipHistory[i - 2];
    const b = ipHistory[i - 1];
    const c = ipHistory[i];
    if (a.ip !== b.ip && c.ip === a.ip) {
      const spanMs = new Date(c.seenAt).getTime() - new Date(a.seenAt).getTime();
      if (spanMs <= 10 * 60 * 1000) return true;
    }
  }
  return false;
}

function computeRapidBurstCount(answers: Array<{ answeredAt?: Date }> = []): number {
  const times = answers
    .map((a) => (a.answeredAt ? new Date(a.answeredAt).getTime() : 0))
    .filter((t) => t > 0)
    .sort((a, b) => a - b);
  if (times.length < 15) return 0;

  let maxInMinute = 0;
  let left = 0;
  for (let right = 0; right < times.length; right++) {
    while (times[right] - times[left] > 60_000) left++;
    const count = right - left + 1;
    if (count > maxInMinute) maxInMinute = count;
  }
  return maxInMinute >= 15 ? maxInMinute : 0;
}

function findQuestionInExam(exam: any, questionId: string): any | null {
  for (const sec of exam.sections || []) {
    for (const q of sec.questions || []) {
      if (q._id && q._id.toString() === questionId) {
        return q;
      }
    }
  }
  return null;
}

async function autoFinalizeSingleSession(examId: string, session: any, studentCpId: string): Promise<void> {
  session.status = "AUTO_SUBMITTED";
  session.submittedAt = new Date();
  await session.save();
  await Session.updateMany(
    { userId: studentCpId },
    { isExamLocked: false, lockedExamId: null }
  );
  mhtcetEngine.syncPredictionsForExam(examId, [studentCpId]).catch(() => {});
}

export class LiveExamController {
  // --- TEACHER ACTIONS ---

  // Teacher marks student as PRESENT (allows them to start exam)
  async markAttendance(req: Request, res: Response): Promise<void> {
    try {
      const { examId, studentCpId } = req.body;
      const userCpId = (req as any).user.userId;
      const userRole = (req as any).user.role;

      const examObj = await Exam.findById(examId);
      if (!examObj) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }
      
      const allowedStudentCpIds = await sectionService.getAllowedStudentCpIds(examObj.classId, examObj.group as 'PCM' | 'PCB', userRole, userCpId);
      if (allowedStudentCpIds !== null && !allowedStudentCpIds.includes(studentCpId)) {
          res.status(403).json({ error: "Forbidden: You are not authorized to mark attendance for this student." });
          return;
      }

      const isLive = examObj.status === "LIVE";

      const session = await ExamSession.findOne({ examId, studentCpId });
      
      // Check if student is actively waiting (heartbeat within last 60 seconds)
      const isWaiting = session && 
                        session.status === "ABSENT" && 
                        session.heartbeatLastSeen && 
                        (Date.now() - new Date(session.heartbeatLastSeen).getTime() < 60000);

      if (!isWaiting) {
        res.status(400).json({ error: "Student is not currently waiting online to join." });
        return;
      }

      session.status = isLive ? "IN_PROGRESS" : "PRESENT";
      session.markedPresentAt = new Date();
      if (isLive) {
        session.startedAt = new Date();
        // Proactively bind lockedSessionId to student's current active portal session
        const activePortalSession = await Session.findOne({ userId: studentCpId }).select("sessionId");
        if (activePortalSession?.sessionId) {
          session.lockedSessionId = activePortalSession.sessionId;
        }
        if (session.optionsShuffled === undefined) {
          session.optionsShuffled = examObj.shuffleOptions !== false;
        }
      }
      
      await session.save();

      if (isLive) {
        await Session.updateMany(
          { userId: studentCpId },
          { isExamLocked: true, lockedExamId: examId as string },
        );
      }

      res.json({
        message: isLive
          ? "Late student admitted and exam started immediately!"
          : "Student marked present",
      });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to mark attendance" });
    }
  }

  // Coordinator submits attendance list and releases exam for all physically present students
  async releaseAllPresent(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params; // examId
      const userCpId = (req as any).user.userId;
      const userRole = (req as any).user.role;
      const now = new Date();
      const examObj = await Exam.findById(id);
      if (!examObj) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }

      const allowedStudentCpIds = await sectionService.getAllowedStudentCpIds(examObj.classId, examObj.group as 'PCM' | 'PCB', userRole, userCpId);
      
      const filter: any = { examId: id, status: "PRESENT" };
      if (allowedStudentCpIds !== null) {
          filter.studentCpId = { $in: allowedStudentCpIds };
      }

      const liveStart = now;

      // Capture present sessions before bulk status change so we can lock portal_sessions & bind lockedSessionId
      const targetPresent = await ExamSession.find(filter).select("_id studentCpId optionsShuffled");
      const targetCpIds = targetPresent.map((s) => s.studentCpId);
      const activePortalSessions = targetCpIds.length > 0
        ? await Session.find({ userId: { $in: targetCpIds } }).select("userId sessionId")
        : [];
      const portalSessionMap = new Map(activePortalSessions.map((p) => [p.userId, p.sessionId]));

      const result = await ExamSession.updateMany(
        filter,
        {
          status: "IN_PROGRESS",
          startedAt: now,
        },
      );

      // Proactively bind lockedSessionId per released student & snapshot optionsShuffled for new launches
      const shouldShuffle = examObj.shuffleOptions !== false;
      if (targetPresent.length > 0) {
        await Promise.all(
          targetPresent.map((ps) => {
            const setFields: any = {};
            const sid = portalSessionMap.get(ps.studentCpId);
            if (sid) setFields.lockedSessionId = sid;
            if (ps.optionsShuffled === undefined) setFields.optionsShuffled = shouldShuffle;
            return Object.keys(setFields).length > 0
              ? ExamSession.updateOne({ _id: ps._id }, { $set: setFields })
              : Promise.resolve();
          })
        );
      }

      // Also lock all these students in portal_sessions so they cannot get new OTPs!
      const presentSessions = await ExamSession.find({
        examId: id,
        status: "IN_PROGRESS",
      });
      const studentCpIds = presentSessions.map((s) => s.studentCpId);
      if (studentCpIds.length > 0) {
        await Session.updateMany(
          { userId: { $in: studentCpIds } },
          { isExamLocked: true, lockedExamId: id as string },
        );
      }
      // Transition Exam status to LIVE once paper is launched by coordinator
      await Exam.findByIdAndUpdate(id, {
        status: "LIVE",
        scheduledAt: liveStart,
      });
      res.json({
        message:
          "Attendance submitted. Exam launched for all present students.",
        releasedCount: result.modifiedCount,
      });
    } catch (error: any) {
      console.error("releaseAllPresent error:", error);
      res
        .status(500)
        .json({ error: "Failed to release exam for present students" });
    }
  }

  // Teacher gets live status of all students in exam (complete CET class roster)
  async getLiveStatus(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params; // examId
      const userCpId = (req as any).user.userId;
      const userRole = (req as any).user.role;

      const exam = await Exam.findById(id);
      if (!exam) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }

      // Fetch class configuration to determine sections and access
      const data = await sectionService.getSectionsData(exam.classId, exam.group as 'PCM' | 'PCB');
      
      const allowedStudents: any[] = [];
      let isCoordinator = false;

      for (const section of data.sections) {
         if (userRole === "ADMIN" || section.coordinatorCpId === userCpId) {
             allowedStudents.push(...section.students);
             if (section.coordinatorCpId === userCpId) isCoordinator = true;
         }
      }

      if (userRole !== "ADMIN" && !isCoordinator) {
          res.status(403).json({ error: "Forbidden: You are not assigned as a coordinator for any sections of this exam." });
          return;
      }

      // 5. Fetch existing exam sessions
      const sessions = await ExamSession.find({ examId: id });

      const maxTabSwitches = getMaxStrikes(exam);

      // 6. Map students to roster list with anti-cheat forensics
      const roster = allowedStudents.map((student) => {
        const session = sessions.find(
          (s) => s.studentCpId === student.admissionNumber,
        );
        const offlineGaps = (session?.offlineGaps || []) as Array<{ startedAt: Date; endedAt: Date; durationSec: number }>;
        const maxOfflineGapSec = offlineGaps.reduce((mx, g) => Math.max(mx, g.durationSec || 0), 0);
        const ipHistory = (session?.ipHistory || []) as Array<{ ip: string; seenAt: Date; userAgent?: string }>;
        const distinctIps = new Set(ipHistory.map((e) => e.ip).filter(Boolean));
        const userAgentChanged = Boolean(
          session?.initialUserAgent &&
          ipHistory.some((e) => e.userAgent && e.userAgent !== session.initialUserAgent)
        );
        const alternatingIpAlert = computeAlternatingIpAlert(ipHistory);
        const rapidAnswerBurst = computeRapidBurstCount((session?.answers || []) as any[]);
        const tabSwitchLog = (session?.tabSwitchLog || []).slice(-15);

        return {
          studentCpId: student.admissionNumber,
          name: `${student.firstName} ${student.lastName}`,
          whatsappNumber: student.whatsappNumber || "",
          status: session ? session.status : "ABSENT",
          markedPresentAt: session?.markedPresentAt || null,
          startedAt: session?.startedAt || null,
          submittedAt: session?.submittedAt || null,
          tabSwitchCount: session?.tabSwitchCount || 0,
          totalViolations: session?.totalViolations ?? session?.tabSwitchCount ?? 0,
          maxTabSwitches,
          resumeCount: (session?.resumeHistory || []).length,
          offlineGapsCount: offlineGaps.length,
          maxOfflineGapSec,
          ipChangeCount: Math.max(0, distinctIps.size - 1),
          alternatingIpAlert,
          userAgentChanged,
          rapidAnswerBurst,
          tabSwitchLog,
          heartbeatLastSeen: session?.heartbeatLastSeen || null,
          hasGrievance: session?.hasGrievance || false,
        };
      });

      res.json({ roster, maxTabSwitches });
    } catch (error: any) {
      console.error("getLiveStatus error:", error);
      res.status(500).json({ error: "Failed to fetch live status" });
    }
  }

  // --- STUDENT ACTIONS ---

  // 1. Student requests to start exam
  async startExam(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params; // examId
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;

      const exam = await Exam.findById(id);
      if (!exam || (exam.status !== "LIVE" && exam.status !== "PUBLISHED")) {
        res
          .status(400)
          .json({ error: "Exam is not currently published or live" });
        return;
      }

      // Enforce enrollment & PCM/PCB group match so students cannot enter another batch's exam
      const enrolled = await isStudentEnrolledInExam(userCpId, exam);
      if (!enrolled) {
        res.status(403).json({
          error: "Access Denied: You are not enrolled in this exam's class or stream group.",
        });
        return;
      }

      const clientIp = getClientIp(req);
      const clientUa = getUserAgent(req);

      let session = await ExamSession.findOne({
        examId: new Types.ObjectId(id as string),
        studentCpId: userCpId,
      });

      // If student is not present yet, set/update their heartbeat to place them in approval queue
      if (!session || session.status === "ABSENT") {
        if (!session) {
          session = await ExamSession.create({
            examId: new Types.ObjectId(id as string),
            studentCpId: userCpId,
            status: "ABSENT",
            heartbeatLastSeen: new Date(),
            initialIp: clientIp,
            initialUserAgent: clientUa,
          });
        } else {
          session.heartbeatLastSeen = new Date();
          await session.save();
        }
        res.status(202).json({
          waitingApproval: true,
          message: "Exam coordinator is yet to take you in. Please wait.",
        });
        return;
      }

      if (
        session.status === "SUBMITTED" ||
        session.status === "AUTO_SUBMITTED"
      ) {
        res
          .status(400)
          .json({ error: "You have already submitted this exam." });
        return;
      }

      // Enforce hard server-side deadline on LIVE exams
      const examEndMs = getExamEndTimeMs(exam);
      if (examEndMs !== null && Date.now() > examEndMs + DEADLINE_GRACE_MS && session.status === "IN_PROGRESS") {
        await autoFinalizeSingleSession(id as string, session, userCpId);
        res.status(400).json({ error: "Exam time has ended. Your saved answers were auto-submitted." });
        return;
      }

      if (session.status === "PRESENT") {
        // Student is verified present by coordinator. Waiting for coordinator to release test paper!
        session.heartbeatLastSeen = new Date();
        await session.save();
        res.status(202).json({
          waitingApproval: true,
          message:
            "Verified present! Waiting for coordinator to launch the exam paper.",
        });
        return;
      } else if (session.status === "IN_PROGRESS") {
        // If lockedSessionId is not bound yet, bind it now
        if (!session.lockedSessionId) {
          session.lockedSessionId = currentSessionId;
          session.startedAt = session.startedAt || new Date();
        } else if (session.lockedSessionId !== currentSessionId) {
          res.status(403).json({
            error:
              "SECURITY LOCKOUT: Exam started on another device/session. You cannot resume here.",
          });
          return;
        }

        // Snapshot optionsShuffled only on first active start (preserves legacy unshuffled sessions!)
        if (session.optionsShuffled === undefined) {
          session.optionsShuffled =
            exam.shuffleOptions !== false && (session.answers || []).length === 0;
        }

        if (!session.initialIp) session.initialIp = clientIp;
        if (!session.initialUserAgent) session.initialUserAgent = clientUa;

        const ipHist = session.ipHistory || [];
        const lastIpEvent = ipHist[ipHist.length - 1];
        if (!lastIpEvent || lastIpEvent.ip !== clientIp || lastIpEvent.userAgent !== clientUa) {
          ipHist.push({ ip: clientIp, seenAt: new Date(), userAgent: clientUa });
          if (ipHist.length > 20) ipHist.splice(0, ipHist.length - 20);
          session.ipHistory = ipHist;
        }

        session.heartbeatLastSeen = new Date();
        await session.save();

        await Session.updateOne(
          { userId: userCpId },
          { isExamLocked: true, lockedExamId: id as string },
        );
      }

      // Calculate synchronized remaining time
      let remainingSeconds = exam.duration * 60;
      if (examEndMs !== null) {
        remainingSeconds = Math.max(0, Math.floor((examEndMs - Date.now()) / 1000));
      }

      const useOptionShuffle = Boolean(session.optionsShuffled);
      const maxTabSwitches = getMaxStrikes(exam);
      const permByQuestionId = new Map<string, number[]>();

      // Strip correct answers and deterministically shuffle questions (+ options when enabled)
      const sanitizedExam: any = exam.toObject();
      sanitizedExam.remainingSeconds = remainingSeconds;
      sanitizedExam.maxTabSwitches = maxTabSwitches;
      sanitizedExam.optionsShuffled = useOptionShuffle;

      sanitizedExam.sections.forEach((sec: any) => {
        sec.questions.forEach((q: any) => {
          delete q.correctAnswer;
          if (useOptionShuffle && q._id && Array.isArray(q.options)) {
            const qIdStr = q._id.toString();
            const perm = getOptionPermutation(userCpId, exam._id.toString(), qIdStr, q.options);
            permByQuestionId.set(qIdStr, perm);
            q.options = applyOptionPermutation(q.options, perm);
          }
        });

        // Shuffle questions deterministically based on student ID + exam ID + section
        const seedStr = `${userCpId}_${exam._id.toString()}_${sec.subject}`;
        const random = createSeededRandom(getStringSeed(seedStr));
        for (let i = sec.questions.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          const temp = sec.questions[i];
          sec.questions[i] = sec.questions[j];
          sec.questions[j] = temp;
        }
      });

      // Map saved canonical answer letters to the student's displayed letters for UI hydration
      const clientAnswers = (session.answers || []).map((a: any) => {
        const qIdStr = a.questionId.toString();
        const perm = permByQuestionId.get(qIdStr);
        return {
          questionId: a.questionId,
          selectedOption:
            useOptionShuffle && perm
              ? mapCanonicalToDisplayed(a.selectedOption as OptionLetter, perm)
              : a.selectedOption,
        };
      });

      res.json({
        exam: sanitizedExam,
        session: {
          status: session.status,
          answers: clientAnswers,
          tabSwitchCount: session.tabSwitchCount,
          maxTabSwitches,
        },
      });
    } catch (error: any) {
      console.error("startExam error:", error);
      res.status(500).json({ error: "Failed to start exam" });
    }
  }

  // 2. Heartbeat (every ~20s with jitter — lightweight atomic update on routine ticks)
  async heartbeat(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;
      const now = new Date();
      const clientIp = getClientIp(req);
      const clientUa = getUserAgent(req);

      const session = await ExamSession.findOne({
        examId: new Types.ObjectId(id as string),
        studentCpId: userCpId,
      }).select("_id status lockedSessionId heartbeatLastSeen initialIp initialUserAgent ipHistory offlineGaps answers tabSwitchCount");

      if (!session) {
        res.status(400).json({ error: "No active exam session" });
        return;
      }

      if (session.status === "SUBMITTED" || session.status === "AUTO_SUBMITTED") {
        res.json({
          ok: false,
          ended: true,
          status: session.status,
          message: session.status === "AUTO_SUBMITTED"
            ? "Your exam has been concluded by the administrator."
            : "Your exam has been submitted."
        });
        return;
      }

      if (session.status !== "IN_PROGRESS" && session.status !== "ABSENT") {
        res.status(400).json({ error: "No active exam session" });
        return;
      }

      if (session.status === "IN_PROGRESS" && session.lockedSessionId !== currentSessionId) {
        res.status(403).json({ error: "Session locked to another device" });
        return;
      }

      // Check server-side deadline when exam is active
      if (session.status === "IN_PROGRESS") {
        const exam = await Exam.findById(id).select("status scheduledAt updatedAt duration");
        const examEndMs = getExamEndTimeMs(exam);
        if (examEndMs !== null && now.getTime() > examEndMs + DEADLINE_GRACE_MS) {
          await autoFinalizeSingleSession(id as string, session, userCpId);
          res.json({
            ok: false,
            ended: true,
            status: "AUTO_SUBMITTED",
            message: "Time is up! Your exam has been auto-submitted."
          });
          return;
        }
      }

      // Lightweight atomic update — only push to forensic arrays when gap > 40s or IP/UA changed!
      const updateOps: any = { $set: { heartbeatLastSeen: now } };
      const pushOps: any = {};

      if (session.status === "IN_PROGRESS") {
        if (session.heartbeatLastSeen) {
          const gapMs = now.getTime() - new Date(session.heartbeatLastSeen).getTime();
          if (gapMs > OFFLINE_GAP_THRESHOLD_MS) {
            pushOps.offlineGaps = {
              $each: [{
                startedAt: session.heartbeatLastSeen,
                endedAt: now,
                durationSec: Math.round(gapMs / 1000),
              }],
              $slice: -25,
            };
          }
        }

        const ipHist = session.ipHistory || [];
        const lastIp = ipHist[ipHist.length - 1];
        if (!session.initialIp) updateOps.$set.initialIp = clientIp;
        if (!session.initialUserAgent) updateOps.$set.initialUserAgent = clientUa;
        if (!lastIp || lastIp.ip !== clientIp || lastIp.userAgent !== clientUa) {
          pushOps.ipHistory = {
            $each: [{ ip: clientIp, seenAt: now, userAgent: clientUa }],
            $slice: -20,
          };
        }
      }

      if (Object.keys(pushOps).length > 0) {
        updateOps.$push = pushOps;
      }

      await ExamSession.updateOne({ _id: session._id }, updateOps);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Heartbeat failed" });
    }
  }

  // 3. Save Answers (real-time, deadline-checked, validated, canonicalized)
  async saveAnswer(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { questionId, selectedOption } = req.body;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;

      if (!questionId || typeof questionId !== "string" || !Types.ObjectId.isValid(questionId)) {
        res.status(400).json({ error: "Invalid questionId" });
        return;
      }
      if (selectedOption !== null && selectedOption !== undefined && !VALID_OPTION_LETTERS.has(selectedOption)) {
        res.status(400).json({ error: "Invalid selectedOption (expected A, B, C, D, or null)" });
        return;
      }

      const exam = await Exam.findById(id);
      if (!exam || exam.status !== "LIVE") {
        res.status(400).json({ error: "Cannot save: exam is not currently live" });
        return;
      }

      const enrolled = await isStudentEnrolledInExam(userCpId, exam);
      if (!enrolled) {
        res.status(403).json({ error: "Forbidden: Not enrolled in this exam." });
        return;
      }

      const questionObj = findQuestionInExam(exam, questionId);
      if (!questionObj) {
        res.status(400).json({ error: "Question does not belong to this exam" });
        return;
      }

      const session = await ExamSession.findOne({
        examId: id,
        studentCpId: userCpId,
      });
      if (!session || session.status !== "IN_PROGRESS") {
        res.status(400).json({ error: "Cannot save: exam not in progress" });
        return;
      }
      if (session.lockedSessionId !== currentSessionId) {
        res.status(403).json({ error: "Session locked to another device" });
        return;
      }

      // Hard server-side exam deadline enforcement
      const examEndMs = getExamEndTimeMs(exam);
      if (examEndMs !== null && Date.now() > examEndMs + DEADLINE_GRACE_MS) {
        await autoFinalizeSingleSession(id as string, session, userCpId);
        res.status(400).json({ error: "Exam time has ended. Answer rejected and session auto-submitted." });
        return;
      }

      // Un-shuffle displayed letter back to canonical A..D before persisting
      let canonicalOption: OptionLetter | null = selectedOption || null;
      if (canonicalOption && session.optionsShuffled) {
        const perm = getOptionPermutation(
          userCpId,
          exam._id.toString(),
          questionId,
          questionObj.options || []
        );
        canonicalOption = mapDisplayedToCanonical(canonicalOption, perm);
      }

      const now = new Date();
      const existingIdx = session.answers.findIndex(
        (a) => a.questionId.toString() === questionId,
      );
      if (existingIdx >= 0) {
        if (canonicalOption) {
          const prev = session.answers[existingIdx];
          if (prev.selectedOption !== canonicalOption) {
            prev.changeCount = (prev.changeCount || 1) + 1;
          }
          prev.selectedOption = canonicalOption;
          prev.answeredAt = now;
        } else {
          session.answers.splice(existingIdx, 1);
        }
      } else if (canonicalOption) {
        session.answers.push({
          questionId: new Types.ObjectId(questionId),
          selectedOption: canonicalOption,
          answeredAt: now,
          changeCount: 1,
        });
      }

      // Record IP change on answer save (catches proxy answering even if heartbeat blocked!)
      const clientIp = getClientIp(req);
      const clientUa = getUserAgent(req);
      const ipHist = session.ipHistory || [];
      const lastIp = ipHist[ipHist.length - 1];
      if (!lastIp || lastIp.ip !== clientIp || lastIp.userAgent !== clientUa) {
        ipHist.push({ ip: clientIp, seenAt: now, userAgent: clientUa });
        if (ipHist.length > 20) ipHist.splice(0, ipHist.length - 20);
        session.ipHistory = ipHist;
      }
      session.heartbeatLastSeen = now;

      await session.save();
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to save answer" });
    }
  }

  // 4. Tab Switch / Security Violation (preserves cumulative totalViolations forever)
  async reportTabSwitch(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;
      const { reason } = req.body;

      const [exam, session] = await Promise.all([
        Exam.findById(id).select("status scheduledAt updatedAt duration maxTabSwitches"),
        ExamSession.findOne({ examId: id, studentCpId: userCpId }),
      ]);

      if (!session || session.status !== "IN_PROGRESS") {
        res.status(200).json({ ignored: true });
        return;
      }
      if (session.lockedSessionId && session.lockedSessionId !== currentSessionId) {
        res.status(403).json({ error: "Session locked to another device" });
        return;
      }

      const maxStrikes = getMaxStrikes(exam);
      session.tabSwitchCount += 1;
      session.totalViolations = (session.totalViolations ?? Math.max(0, session.tabSwitchCount - 1)) + 1;
      session.tabSwitchLog.push({
        switchedAt: new Date(),
        reason: String(reason || "Tab Switch / Screen Blur").slice(0, 120),
      });

      if (session.tabSwitchCount >= maxStrikes) {
        await autoFinalizeSingleSession(id as string, session, userCpId);
        res.json({
          autoSubmitted: true,
          warningCount: session.tabSwitchCount,
          maxTabSwitches: maxStrikes,
          message: `Exam auto-submitted due to maximum security violations (${maxStrikes}).`,
        });
        return;
      }

      await session.save();
      res.json({
        warningCount: session.tabSwitchCount,
        maxTabSwitches: maxStrikes,
        message: `Warning ${session.tabSwitchCount}/${Math.max(1, maxStrikes - 1)}. Your exam will auto-submit on violation #${maxStrikes}.`,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to report tab switch" });
    }
  }

  // 5. Final Submit
  async submitExam(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;

      const exam = await Exam.findById(id).select("status scheduledAt updatedAt duration classId group");
      if (!exam) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }

      const enrolled = await isStudentEnrolledInExam(userCpId, exam);
      if (!enrolled) {
        res.status(403).json({ error: "Forbidden: Not enrolled in this exam." });
        return;
      }

      const session = await ExamSession.findOne({
        examId: id,
        studentCpId: userCpId,
      });
      if (!session || session.status !== "IN_PROGRESS") {
        res.status(400).json({ error: "Cannot submit" });
        return;
      }
      if (session.lockedSessionId !== currentSessionId) {
        res.status(403).json({ error: "Session locked" });
        return;
      }

      // If past submit grace window, finalize as AUTO_SUBMITTED cleanly
      const examEndMs = getExamEndTimeMs(exam);
      const isLate = examEndMs !== null && Date.now() > examEndMs + SUBMIT_GRACE_MS;

      session.status = isLate ? "AUTO_SUBMITTED" : "SUBMITTED";
      session.submittedAt = new Date();
      await session.save();
      await Session.updateOne(
        { userId: userCpId },
        { isExamLocked: false, lockedExamId: null },
      );
      mhtcetEngine.syncPredictionsForExam(id as string, [userCpId]).catch(() => {});

      res.json({
        message: isLate
          ? "Exam deadline had passed — your previously saved answers were auto-submitted."
          : "Exam submitted successfully",
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to submit exam" });
    }
  }

  // Submit Grievance (Student)
  async submitGrievance(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const studentCpId = (req as any).user.userId;

      const session = await ExamSession.findOne({ examId: id, studentCpId });
      if (!session) {
        res.status(404).json({ error: "Exam session not found" });
        return;
      }

      if (session.status !== 'SUBMITTED' && session.status !== 'AUTO_SUBMITTED') {
        res.status(400).json({ error: "Grievance can only be raised for submitted exams" });
        return;
      }

      session.hasGrievance = true;
      await session.save();

      res.json({ message: "Grievance raised successfully" });
    } catch (error) {
      console.error("submitGrievance error:", error);
      res.status(500).json({ error: "Failed to submit grievance" });
    }
  }

  // 6. Resume Exam (Invigilator overrides SUBMITTED or AUTO_SUBMITTED)
  async resumeExam(req: Request, res: Response): Promise<void> {
    try {
      const examId = req.params.id;
      const studentCpId = req.params.studentId as string;
      const userCpId = (req as any).user.userId;
      const userRole = (req as any).user.role;

      const examObj = await Exam.findById(examId);
      if (!examObj) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }
      
      const allowedStudentCpIds = await sectionService.getAllowedStudentCpIds(examObj.classId, examObj.group as 'PCM' | 'PCB', userRole, userCpId);
      if (allowedStudentCpIds !== null && !allowedStudentCpIds.includes(studentCpId)) {
          res.status(403).json({ error: "Forbidden: You are not authorized to unsubmit this student's exam." });
          return;
      }

      const session = await ExamSession.findOne({ examId, studentCpId });
      if (!session) {
        res.status(404).json({ error: "Exam session not found for this student" });
        return;
      }

      session.status = examObj.status === "LIVE" ? "IN_PROGRESS" : "PRESENT";
      session.submittedAt = undefined;
      // Preserve cumulative totalViolations & resumeHistory while resetting active strike credits
      session.totalViolations = Math.max(session.totalViolations ?? 0, session.tabSwitchCount || 0);
      session.resumeHistory = [
        ...(session.resumeHistory || []),
        {
          resumedAt: new Date(),
          resumedBy: userCpId,
          violationsAtResume: session.tabSwitchCount || 0,
        },
      ];
      session.tabSwitchCount = 0;
      session.hasGrievance = false;
      await session.save();

      // Relock the student's main session so they are forced into the exam again if it's LIVE
      if (examObj.status === "LIVE") {
        await Session.findOneAndUpdate(
          { userId: studentCpId },
          { isExamLocked: true, lockedExamId: examId }
        );
      }

      res.json({ message: "Exam resumed successfully", session });
    } catch (error) {
      console.error("resumeExam error:", error);
      res.status(500).json({ error: "Failed to resume exam" });
    }
  }

  // --- COORDINATOR: End Exam ---
  // Marks exam as COMPLETED, auto-submits any still-in-progress sessions, and releases all exam locks
  async endExam(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const exam = await Exam.findById(id);
      if (!exam) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }
      if (exam.status === "COMPLETED") {
        res.status(400).json({ error: "Exam is already completed" });
        return;
      }

      // Auto-submit all still in-progress sessions
      const inProgressSessions = await ExamSession.find({
        examId: id,
        status: "IN_PROGRESS",
      });
      const now = new Date();
      for (const s of inProgressSessions) {
        s.status = "AUTO_SUBMITTED";
        s.submittedAt = now;
        await s.save();
      }

      // Release all exam locks for students of this exam
      const allSessions = await ExamSession.find({ examId: id });
      const studentCpIds = allSessions.map((s) => s.studentCpId);
      if (studentCpIds.length > 0) {
        await Session.updateMany(
          { userId: { $in: studentCpIds } },
          { isExamLocked: false, lockedExamId: null },
        );
      }

      // Mark exam as COMPLETED
      await Exam.findByIdAndUpdate(id, { status: "COMPLETED" });
      mhtcetEngine.syncPredictionsForExam(id as string).catch(() => {});

      res.json({
        message: "Exam ended successfully",
        autoSubmittedCount: inProgressSessions.length,
      });
    } catch (error) {
      console.error("endExam error:", error);
      res.status(500).json({ error: "Failed to end exam" });
    }
  }

  // --- ADMIN/COORDINATOR: End Exam for a Particular Student ---
  async endStudentExam(req: Request, res: Response): Promise<void> {
    try {
      const examId = req.params.id;
      const studentCpId = req.params.studentId as string;
      const userCpId = (req as any).user.userId;
      const userRole = (req as any).user.role;

      const examObj = await Exam.findById(examId);
      if (!examObj) {
        res.status(404).json({ error: "Exam not found" });
        return;
      }

      const allowedStudentCpIds = await sectionService.getAllowedStudentCpIds(
        examObj.classId,
        examObj.group as 'PCM' | 'PCB',
        userRole,
        userCpId
      );
      if (allowedStudentCpIds !== null && !allowedStudentCpIds.includes(studentCpId)) {
        res.status(403).json({ error: "Forbidden: You are not authorized to end the exam for this student." });
        return;
      }

      const session = await ExamSession.findOne({ examId, studentCpId });
      if (!session) {
        res.status(404).json({ error: "Exam session not found for this student" });
        return;
      }

      if (session.status === "SUBMITTED" || session.status === "AUTO_SUBMITTED") {
        res.status(400).json({ error: "Student has already submitted this exam." });
        return;
      }

      session.status = "AUTO_SUBMITTED";
      session.submittedAt = new Date();
      await session.save();

      // Release exam lock for this student so they can use the portal again
      await Session.updateMany(
        { userId: studentCpId },
        { isExamLocked: false, lockedExamId: null }
      );
      mhtcetEngine.syncPredictionsForExam(examId as string, [studentCpId]).catch(() => {});

      res.json({
        message: `Exam ended for ${studentCpId}. Their answers have been submitted.`,
        session,
      });
    } catch (error: any) {
      console.error("endStudentExam error:", error);
      res.status(500).json({ error: "Failed to end exam for student" });
    }
  }
}

export const autoEndExams = async () => {
  try {
    const liveExams = await Exam.find({ status: "LIVE" });
    const now = Date.now();

    for (const exam of liveExams) {
      const startRef = exam.scheduledAt
        ? new Date(exam.scheduledAt).getTime()
        : new Date(exam.updatedAt).getTime();
      const examEndTime = startRef + exam.duration * 60 * 1000;

      // Add 10 seconds buffer to let frontend submissions arrive
      if (now >= examEndTime + 10000) {
        console.log(
          `Auto-ending exam ${exam._id} (${exam.title}) as time is up.`,
        );

        // Auto-submit all still in-progress sessions
        const inProgressSessions = await ExamSession.find({
          examId: exam._id,
          status: "IN_PROGRESS",
        });
        const endDate = new Date();
        for (const s of inProgressSessions) {
          s.status = "AUTO_SUBMITTED";
          s.submittedAt = endDate;
          await s.save();
        }

        // Release all exam locks for students of this exam
        const allSessions = await ExamSession.find({ examId: exam._id });
        const studentCpIds = allSessions.map((s) => s.studentCpId);
        if (studentCpIds.length > 0) {
          await Session.updateMany(
            { userId: { $in: studentCpIds } },
            { isExamLocked: false, lockedExamId: null },
          );
        }

        // Mark exam as COMPLETED
        await Exam.findByIdAndUpdate(exam._id, { status: "COMPLETED" });
        mhtcetEngine.syncPredictionsForExam(exam._id.toString()).catch(() => {});
      }
    }
  } catch (error) {
    console.error("autoEndExams cron error:", error);
  }
};
export const liveExamController = new LiveExamController();
