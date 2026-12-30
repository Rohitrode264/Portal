import mongoose, { Document, Schema, Types } from 'mongoose';

export type SessionStatus = 'ABSENT' | 'PRESENT' | 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED';

export interface ITabSwitch {
    switchedAt: Date;
    returnedAt?: Date;
    reason?: string;
}

export interface IAnswer {
    questionId: Types.ObjectId;
    selectedOption: 'A' | 'B' | 'C' | 'D';
    answeredAt?: Date;
    changeCount?: number;
}

export interface IOfflineGap {
    startedAt: Date;
    endedAt: Date;
    durationSec: number;
}

export interface IIpEvent {
    ip: string;
    seenAt: Date;
    userAgent?: string;
}

export interface IResumeEvent {
    resumedAt: Date;
    resumedBy: string;
    violationsAtResume: number;
}

export interface IExamSession extends Document {
    examId: Types.ObjectId;
    studentCpId: string; // The user ID of the student
    lockedSessionId?: string; // The session UUID snapshotted at start time
    status: SessionStatus;
    markedPresentAt?: Date;
    startedAt?: Date;
    submittedAt?: Date;
    answers: IAnswer[];
    tabSwitchCount: number; // Current active strikes (reset on coordinator resume)
    totalViolations?: number; // Cumulative strikes — NEVER reset on resume
    tabSwitchLog: ITabSwitch[];
    resumeHistory?: IResumeEvent[];
    offlineGaps?: IOfflineGap[];
    ipHistory?: IIpEvent[];
    initialIp?: string;
    initialUserAgent?: string;
    optionsShuffled?: boolean; // Per-session flag preserving legacy unshuffled exam compatibility
    heartbeatLastSeen?: Date;
    hasGrievance?: boolean;
}

const TabSwitchSchema = new Schema<ITabSwitch>({
    switchedAt: { type: Date, required: true },
    returnedAt: { type: Date },
    reason: { type: String, default: 'Tab Switch / Lost Focus' }
}, { _id: false });

const AnswerSchema = new Schema<IAnswer>({
    questionId: { type: Schema.Types.ObjectId, required: true },
    selectedOption: { type: String, enum: ['A', 'B', 'C', 'D'], required: true },
    answeredAt: { type: Date },
    changeCount: { type: Number, default: 1 }
}, { _id: false });

const OfflineGapSchema = new Schema<IOfflineGap>({
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, required: true },
    durationSec: { type: Number, required: true }
}, { _id: false });

const IpEventSchema = new Schema<IIpEvent>({
    ip: { type: String, required: true },
    seenAt: { type: Date, required: true },
    userAgent: { type: String }
}, { _id: false });

const ResumeEventSchema = new Schema<IResumeEvent>({
    resumedAt: { type: Date, required: true },
    resumedBy: { type: String, required: true },
    violationsAtResume: { type: Number, default: 0 }
}, { _id: false });

const ExamSessionSchema = new Schema<IExamSession>(
    {
        examId: { type: Schema.Types.ObjectId, required: true, index: true },
        studentCpId: { type: String, required: true, index: true },
        lockedSessionId: { type: String },
        status: { 
            type: String, 
            enum: ['ABSENT', 'PRESENT', 'IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED'],
            default: 'ABSENT'
        },
        markedPresentAt: { type: Date },
        startedAt: { type: Date },
        submittedAt: { type: Date },
        answers: [AnswerSchema],
        tabSwitchCount: { type: Number, default: 0 },
        totalViolations: { type: Number, default: 0 },
        tabSwitchLog: { type: [TabSwitchSchema], default: [] },
        resumeHistory: { type: [ResumeEventSchema], default: [] },
        offlineGaps: { type: [OfflineGapSchema], default: [] },
        ipHistory: { type: [IpEventSchema], default: [] },
        initialIp: { type: String },
        initialUserAgent: { type: String },
        optionsShuffled: { type: Boolean },
        heartbeatLastSeen: { type: Date },
        hasGrievance: { type: Boolean, default: false }
    },
    { timestamps: true, collection: 'portal_exam_sessions' }
);

// One session per student per exam
ExamSessionSchema.index({ examId: 1, studentCpId: 1 }, { unique: true });

export const ExamSession = mongoose.model<IExamSession>('ExamSession', ExamSessionSchema);
