const mongoose = require('mongoose');
require('dotenv').config();

const uri = process.env.MONGODB_URI;
const examId = "6aa1065713bcb1418bb8d5ec"; 

// The correct marks for Biology questions
const CORRECT_MARKS = 1;
const CORRECT_NEGATIVE_MARKS = 0; // Usually 0 or 0.25 depending on your marking scheme

async function fixBiologyMarks() {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(uri);
        console.log("Connected to MongoDB.");

        const db = mongoose.connection.db;
        const examsCollection = db.collection('portal_exams');

        const exam = await examsCollection.findOne({ _id: new mongoose.Types.ObjectId(examId) });

        if (!exam) {
            console.log("Exam not found!");
            process.exit(1);
        }

        console.log(`Found Exam: ${exam.title} (Group: ${exam.group})`);

        let updated = false;

        if (exam.sections && Array.isArray(exam.sections)) {
            for (let i = 0; i < exam.sections.length; i++) {
                const sec = exam.sections[i];

                if (sec.subject === "BIOLOGY") {
                    console.log(`Found BIOLOGY section. Fixing marks...`);
                    
                    // Fix section default marks if they are 0
                    if (sec.defaultMarks === 0 || sec.defaultMarks === "0" || !sec.defaultMarks) {
                        sec.defaultMarks = CORRECT_MARKS;
                        updated = true;
                    }
                    if (sec.defaultNegativeMarks === undefined || sec.defaultNegativeMarks === null) {
                        sec.defaultNegativeMarks = CORRECT_NEGATIVE_MARKS;
                        updated = true;
                    }

                    // Fix individual questions
                    if (sec.questions && Array.isArray(sec.questions)) {
                        for (let j = 0; j < sec.questions.length; j++) {
                            const q = sec.questions[j];
                            if (q.marks === 0 || q.marks === "0" || q.marks === undefined) {
                                q.marks = CORRECT_MARKS;
                                updated = true;
                            }
                            if (q.negativeMarks === undefined || q.negativeMarks === null) {
                                q.negativeMarks = CORRECT_NEGATIVE_MARKS;
                                updated = true;
                            }
                        }
                    }
                }
            }
        }

        if (updated) {
            console.log("Saving corrected marks to the database...");
            await examsCollection.updateOne(
                { _id: new mongoose.Types.ObjectId(examId) },
                { $set: { sections: exam.sections } }
            );
            console.log("Successfully updated Biology marks!");
        } else {
            console.log("No incorrect Biology marks found. No changes made.");
        }

    } catch (error) {
        console.error("An error occurred:", error);
    } finally {
        await mongoose.disconnect();
        console.log("Disconnected from MongoDB.");
        process.exit(0);
    }
}

fixBiologyMarks();
