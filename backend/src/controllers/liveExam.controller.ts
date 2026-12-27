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

      const result = await ExamSession.updateMany(
        filter,
        {
          status: "IN_PROGRESS",
          startedAt: now,
        },
      );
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

      // 6. Map students to roster list
      const roster = allowedStudents.map((student) => {
        const session = sessions.find(
          (s) => s.studentCpId === student.admissionNumber,
        );
        return {
          studentCpId: student.admissionNumber,
          name: `${student.firstName} ${student.lastName}`,
          whatsappNumber: student.whatsappNumber || "",
          status: session ? session.status : "ABSENT",
          markedPresentAt: session?.markedPresentAt || null,
          startedAt: session?.startedAt || null,
          submittedAt: session?.submittedAt || null,
          tabSwitchCount: session?.tabSwitchCount || 0,
          heartbeatLastSeen: session?.heartbeatLastSeen || null,
          hasGrievance: session?.hasGrievance || false,
        };
      });

      res.json({ roster });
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
        // If lockedSessionId is not bound yet (e.g., released by coordinator via release-all button), bind it now!
        if (!session.lockedSessionId) {
          session.lockedSessionId = currentSessionId;
          session.startedAt = session.startedAt || new Date();
          session.heartbeatLastSeen = new Date();
          await session.save();
        } else if (session.lockedSessionId !== currentSessionId) {
          // Re-joining from a different device/session! Validate session lock!
          res.status(403).json({
            error:
              "SECURITY LOCKOUT: Exam started on another device/session. You cannot resume here.",
          });
          return;
        }
        await Session.updateOne(
          { userId: userCpId },
          { isExamLocked: true, lockedExamId: id as string },
        );
      }

      // Calculate synchronized remaining time for late arrivals or ongoing test
      let remainingSeconds = exam.duration * 60;
      if (exam.status === "LIVE") {
        const startRef = exam.scheduledAt
          ? new Date(exam.scheduledAt).getTime()
          : new Date(exam.updatedAt).getTime();
        const elapsedSeconds = Math.floor((Date.now() - startRef) / 1000);
        if (elapsedSeconds > 0) {
          remainingSeconds = Math.max(0, exam.duration * 60 - elapsedSeconds);
        }
      }

      // Strip correct answers and shuffle questions per student
      const sanitizedExam: any = exam.toObject();
      sanitizedExam.remainingSeconds = remainingSeconds;
      
      // Deterministic PRNG helpers
      const getStringSeed = (str: string) => {
        let h = 0;
        for(let i = 0; i < str.length; i++) {
          h = Math.imul(31, h) + str.charCodeAt(i) | 0;
        }
        return h;
      };
      const seededRandom = (seed: number) => {
        return function() {
          seed |= 0; seed = seed + 0x9e3779b9 | 0;
          let t = seed ^ seed >>> 16; t = Math.imul(t, 0x21f0aaad);
          t = t ^ t >>> 15; t = Math.imul(t, 0x735a2d97);
          return ((t = t ^ t >>> 15) >>> 0) / 4294967296;
        }
      };

      sanitizedExam.sections.forEach((sec: any) => {
        sec.questions.forEach((q: any) => {
          delete q.correctAnswer;
        });

        // Shuffle deterministically based on student ID + exam ID + section
        const seedStr = `${userCpId}_${exam._id.toString()}_${sec.subject}`;
        const random = seededRandom(getStringSeed(seedStr));
        for (let i = sec.questions.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          const temp = sec.questions[i];
          sec.questions[i] = sec.questions[j];
          sec.questions[j] = temp;
        }
      });

      res.json({
        exam: sanitizedExam,
        session: {
          answers: session.answers,
          tabSwitchCount: session.tabSwitchCount,
        },
      });
    } catch (error: any) {
      console.error("startExam error:", error);
      res.status(500).json({ error: "Failed to start exam" });
    }
  }

  // 2. Heartbeat (every 10s)
  async heartbeat(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;

      const session = await ExamSession.findOne({
        examId: new Types.ObjectId(id as string),
        studentCpId: userCpId,
      });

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

      if (
        session.status !== "IN_PROGRESS" && session.status !== "ABSENT"
      ) {
        res.status(400).json({ error: "No active exam session" });
        return;
      }

      if (
        session.status === "IN_PROGRESS" &&
        session.lockedSessionId !== currentSessionId
      ) {
        res.status(403).json({ error: "Session locked to another device" });
        return;
      }

      session.heartbeatLastSeen = new Date();
      await session.save();

      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Heartbeat failed" });
    }
  }

  // 3. Save Answers (real-time)
  async saveAnswer(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { questionId, selectedOption } = req.body;
      const userCpId = (req as any).user.userId;
      const currentSessionId = (req as any).user.sessionId;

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

      // Update or add answer
      const existingIdx = session.answers.findIndex(
        (a) => a.questionId.toString() === questionId,
      );
      if (existingIdx >= 0) {
        if (selectedOption) {
          session.answers[existingIdx].selectedOption = selectedOption;
        } else {
          // Clear answer if option is null
          session.answers.splice(existingIdx, 1);
        }
      } else if (selectedOption) {
        session.answers.push({ questionId, selectedOption });
      }

      await session.save();
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to save answer" });
    }
  }

  // 4. Tab Switch Violation
  async reportTabSwitch(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userCpId = (req as any).user.userId;
      const { reason } = req.body;

      const session = await ExamSession.findOne({
        examId: id,
        studentCpId: userCpId,
      });
      if (!session || session.status !== "IN_PROGRESS") return;

      session.tabSwitchCount += 1;
      session.tabSwitchLog.push({
        switchedAt: new Date(),
        reason: reason || "Tab Switch / Screen Blur",
      });

      if (session.tabSwitchCount >= 5) {
        session.status = "AUTO_SUBMITTED";
        session.submittedAt = new Date();
        await session.save();
        await Session.updateOne(
          { userId: userCpId },
          { isExamLocked: false, lockedExamId: null },
        );
        mhtcetEngine.syncPredictionsForExam(id as string, [userCpId]).catch(() => {});
        res.json({
          autoSubmitted: true,
          message: "Exam auto-submitted due to maximum tab switches (5).",
        });
        return;
      }

      await session.save();
      res.json({
        warningCount: session.tabSwitchCount,
        message: `Warning ${session.tabSwitchCount}/4. Your exam will be auto-submitted on the 5th violation.`,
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

      session.status = "SUBMITTED";
      session.submittedAt = new Date();
      await session.save();
      await Session.updateOne(
        { userId: userCpId },
        { isExamLocked: false, lockedExamId: null },
      );
      mhtcetEngine.syncPredictionsForExam(id as string, [userCpId]).catch(() => {});

      res.json({ message: "Exam submitted successfully" });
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
      session.tabSwitchCount = 0; // Reset violation credits!
      session.hasGrievance = false; // Reset grievance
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
