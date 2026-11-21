const mongoose = require('mongoose');
require('dotenv').config();

const uri = process.env.MONGODB_URI;

async function check() {
    await mongoose.connect(uri);
    console.log("Connected to MongoDB");

    const db = mongoose.connection.db;
    const exam = await db.collection('portal_exams').findOne({ _id: new mongoose.Types.ObjectId("6aa1065713bcb1418bb8d5ec") });

    if (!exam) {
        console.log("Exam not found!");
        process.exit(1);
    }

    console.log("Exam Title:", exam.title);
    console.log("Default marks:", exam.defaultMarks);
    console.log("Group:", exam.group);

    for (const sec of exam.sections || []) {
        console.log(`\nSection: ${sec.subject}`);
        console.log(`Default Marks: ${sec.defaultMarks}`);
        console.log(`Total Questions: ${sec.questions ? sec.questions.length : 0}`);
        
        if (sec.questions && sec.questions.length > 0) {
            console.log(`First Question marks: ${sec.questions[0].marks}`);
            const zeroes = sec.questions.filter(q => q.marks === 0 || q.marks === "0").length;
            const nonZeroes = sec.questions.filter(q => q.marks !== 0 && q.marks !== "0" && q.marks !== undefined).length;
            const undefineds = sec.questions.filter(q => q.marks === undefined).length;
            console.log(`Marks stats - Zeroes: ${zeroes}, Non-zeroes: ${nonZeroes}, Undefined: ${undefineds}`);
        }
    }

    process.exit(0);
}

check().catch(console.error);
