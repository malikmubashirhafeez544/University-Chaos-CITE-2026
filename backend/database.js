'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./security');

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users (
  rollNumber TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  passwordHash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','admin','teacher')),
  semester INTEGER, department TEXT, program TEXT, feeDefaulter INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS courses (
  code TEXT PRIMARY KEY, title TEXT NOT NULL, creditHours INTEGER NOT NULL CHECK(creditHours > 0),
  semester INTEGER NOT NULL, department TEXT NOT NULL, totalSeats INTEGER NOT NULL CHECK(totalSeats >= 0),
  enrolledCount INTEGER NOT NULL DEFAULT 0 CHECK(enrolledCount >= 0 AND enrolledCount <= totalSeats)
);
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rollNumber TEXT NOT NULL REFERENCES users(rollNumber),
  courseCode TEXT NOT NULL REFERENCES courses(code), status TEXT NOT NULL CHECK(status IN ('registered','waitlisted','dropped')),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(rollNumber, courseCode)
);
CREATE TABLE IF NOT EXISTS challans (
  challanNumber TEXT PRIMARY KEY, rollNumber TEXT NOT NULL REFERENCES users(rollNumber), term TEXT NOT NULL,
  amount INTEGER NOT NULL, dueDate TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('generated','paid','rejected')),
  paidAt TEXT, verificationCode TEXT, rejectedAt TEXT, rejectedBy TEXT
);
CREATE TABLE IF NOT EXISTS registration_windows (
  semester INTEGER PRIMARY KEY, opensAt TEXT NOT NULL, closesAt TEXT NOT NULL, isOpen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS registration_slots (
  rollNumber TEXT PRIMARY KEY REFERENCES users(rollNumber), semester INTEGER NOT NULL,
  slotStart TEXT NOT NULL, slotEnd TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS course_catalog (
  courseCode TEXT PRIMARY KEY, title TEXT NOT NULL, creditHours INTEGER NOT NULL, semester INTEGER NOT NULL,
  offeredThisTerm INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT, courseCode TEXT NOT NULL REFERENCES courses(code), title TEXT NOT NULL,
  type TEXT NOT NULL, semester INTEGER NOT NULL, date TEXT, startTime TEXT, durationMinutes INTEGER NOT NULL,
  room TEXT, totalMarks INTEGER NOT NULL, opensAt TEXT, closesAt TEXT,
  isDateSheetPublished INTEGER NOT NULL DEFAULT 0, isResultPublished INTEGER NOT NULL DEFAULT 0,
  revised INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS exam_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, examId INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  questionOrder INTEGER NOT NULL, text TEXT NOT NULL, options TEXT NOT NULL,
  correctIndex INTEGER NOT NULL, marks REAL NOT NULL DEFAULT 1,
  UNIQUE(examId, questionOrder)
);
CREATE TABLE IF NOT EXISTS exam_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, examId INTEGER NOT NULL REFERENCES exams(id),
  rollNumber TEXT NOT NULL REFERENCES users(rollNumber), startedAt TEXT NOT NULL, expiresAt TEXT NOT NULL,
  submittedAt TEXT, score REAL, status TEXT NOT NULL CHECK(status IN ('in_progress','submitted','auto_submitted')),
  UNIQUE(examId, rollNumber)
);
CREATE TABLE IF NOT EXISTS exam_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, attemptId INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  questionId INTEGER NOT NULL REFERENCES exam_questions(id), selectedIndex INTEGER,
  savedAt TEXT NOT NULL, UNIQUE(attemptId, questionId)
);
CREATE TABLE IF NOT EXISTS grading_scale (minMarks REAL PRIMARY KEY, grade TEXT NOT NULL, gradePoints REAL NOT NULL);
CREATE TABLE IF NOT EXISTS results_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rollNumber TEXT NOT NULL REFERENCES users(rollNumber), semester INTEGER NOT NULL,
  courseCode TEXT NOT NULL, creditHours INTEGER NOT NULL, marks REAL NOT NULL, totalMarks REAL NOT NULL,
  grade TEXT NOT NULL, gradePoints REAL NOT NULL, isPublished INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, examId INTEGER NOT NULL REFERENCES exams(id),
  rollNumber TEXT NOT NULL REFERENCES users(rollNumber), courseCode TEXT NOT NULL,
  semester INTEGER NOT NULL, marks REAL NOT NULL, totalMarks REAL NOT NULL, percentage REAL NOT NULL,
  grade TEXT NOT NULL, gradePoints REAL NOT NULL, creditHours INTEGER NOT NULL, publishedAt TEXT NOT NULL,
  UNIQUE(examId, rollNumber)
);
CREATE TABLE IF NOT EXISTS sessions (
  jti TEXT PRIMARY KEY, rollNumber TEXT NOT NULL REFERENCES users(rollNumber), expiresAt INTEGER NOT NULL,
  revokedAt TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rollNumber TEXT NOT NULL REFERENCES users(rollNumber),
  title TEXT NOT NULL, message TEXT NOT NULL, createdAt TEXT NOT NULL, isRead INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_users_roll ON users(rollNumber);
CREATE INDEX IF NOT EXISTS idx_users_name ON users(name);
CREATE INDEX IF NOT EXISTS idx_challans_number ON challans(challanNumber);
CREATE INDEX IF NOT EXISTS idx_challans_roll_status ON challans(rollNumber,status);
CREATE INDEX IF NOT EXISTS idx_courses_code ON courses(code);
CREATE INDEX IF NOT EXISTS idx_reg_course_status ON registrations(courseCode,status,createdAt);
CREATE INDEX IF NOT EXISTS idx_reg_student_status ON registrations(rollNumber,status);
CREATE INDEX IF NOT EXISTS idx_results_student_semester ON results(rollNumber,semester);
CREATE INDEX IF NOT EXISTS idx_exam_attempt_student ON exam_attempts(rollNumber,examId);
`;

function openDatabase(dbPath = ':memory:') {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

function readJson(dataDir, name) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
}

function seedDatabase(db, dataDir) {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount > 0) return { seeded: false, users: userCount };
  const users = readJson(dataDir, 'users.json');
  const courses = readJson(dataDir, 'courses.json');
  const challans = readJson(dataDir, 'challans.json');
  const registrations = readJson(dataDir, 'registrations.json');
  const windows = readJson(dataDir, 'registration_windows.json');
  const slots = readJson(dataDir, 'registration_slots.json');
  const catalog = readJson(dataDir, 'course_catalog.json');
  const dates = readJson(dataDir, 'date_sheet_exams.json');
  const online = readJson(dataDir, 'online_exams.json');
  const history = readJson(dataDir, 'results_history.json');
  const grading = readJson(dataDir, 'grading_scale.json');

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertUser = db.prepare(`INSERT INTO users(rollNumber,name,email,passwordHash,role,semester,department,program,feeDefaulter)
      VALUES(?,?,?,?,?,?,?,?,?)`);
    for (const u of users) insertUser.run(u.rollNumber,u.name,u.email,hashPassword(u.password),u.role,
      u.semester === '' ? null : Number(u.semester),u.department,u.program || null,u.feeDefaulter ? 1 : 0);
    const insertCourse = db.prepare('INSERT INTO courses(code,title,creditHours,semester,department,totalSeats,enrolledCount) VALUES(?,?,?,?,?,?,?)');
    for (const c of courses) insertCourse.run(c.code,c.title,c.creditHours,c.semester,c.department,c.totalSeats,c.enrolledCount);
    const insertChallan = db.prepare(`INSERT INTO challans(challanNumber,rollNumber,term,amount,dueDate,status,paidAt,verificationCode)
      VALUES(?,?,?,?,?,?,?,?)`);
    for (const c of challans) insertChallan.run(c.challanNumber,c.rollNumber,c.term,c.amount,c.dueDate,c.status,c.paidAt || null,c.verificationCode || null);
    const insertReg = db.prepare('INSERT INTO registrations(rollNumber,courseCode,status,createdAt) VALUES(?,?,?,?)');
    for (const r of registrations) insertReg.run(r.rollNumber,r.courseCode,r.status,r.createdAt);
    const insertWindow = db.prepare('INSERT INTO registration_windows(semester,opensAt,closesAt,isOpen) VALUES(?,?,?,?)');
    for (const w of windows) insertWindow.run(w.semester,w.opensAt,w.closesAt,w.isOpen ? 1 : 0);
    const insertSlot = db.prepare('INSERT INTO registration_slots(rollNumber,semester,slotStart,slotEnd) VALUES(?,?,?,?)');
    for (const s of slots) insertSlot.run(s.rollNumber,s.semester,s.slotStart,s.slotEnd);
    const insertCatalog = db.prepare('INSERT INTO course_catalog(courseCode,title,creditHours,semester,offeredThisTerm) VALUES(?,?,?,?,?)');
    for (const c of catalog) insertCatalog.run(c.courseCode,c.title,c.creditHours,c.semester,c.offeredThisTerm ? 1 : 0);
    const insertExam = db.prepare(`INSERT INTO exams(courseCode,title,type,semester,date,startTime,durationMinutes,room,totalMarks,opensAt,closesAt,isDateSheetPublished,isResultPublished)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const dateExamIds = new Map();
    for (const e of dates) {
      const r = insertExam.run(e.courseCode,e.title,e.type,e.semester,e.date,e.startTime,e.durationMinutes,e.room,e.totalMarks,null,null,
        e.isDateSheetPublished ? 1 : 0,e.isResultPublished ? 1 : 0);
      dateExamIds.set(e.courseCode, Number(r.lastInsertRowid));
    }
    const now = Date.now();
    const insertQuestion = db.prepare('INSERT INTO exam_questions(examId,questionOrder,text,options,correctIndex,marks) VALUES(?,?,?,?,?,?)');
    for (const e of online) {
      const c = courses.find(x => x.code === e.courseCode);
      const opensAt = new Date(now + e.opensInMinutes * 60000).toISOString();
      const closesAt = new Date(now + e.closesInMinutes * 60000).toISOString();
      const r = insertExam.run(e.courseCode,e.title,e.type,c ? c.semester : 1,null,null,e.durationMinutes,null,e.totalMarks,opensAt,closesAt,0,0);
      const examId = Number(r.lastInsertRowid);
      e.questions.forEach((q,i) => insertQuestion.run(examId,i+1,q.text,JSON.stringify(q.options),q.correctIndex,q.marks));
    }
    const insertGrade = db.prepare('INSERT INTO grading_scale(minMarks,grade,gradePoints) VALUES(?,?,?)');
    for (const g of grading) insertGrade.run(g.minMarks,g.grade,g.gradePoints);
    const insertHistory = db.prepare(`INSERT INTO results_history(rollNumber,semester,courseCode,creditHours,marks,totalMarks,grade,gradePoints,isPublished)
      VALUES(?,?,?,?,?,?,?,?,?)`);
    for (const h of history) insertHistory.run(h.rollNumber,h.semester,h.courseCode,h.creditHours,h.marks,h.totalMarks,h.grade,h.gradePoints,h.isPublished ? 1 : 0);
    db.exec('COMMIT');
    return { seeded: true, users: users.length, courses: courses.length, challans: challans.length,
      registrations: registrations.length, exams: dates.length + online.length, historicalResults: history.length };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { openDatabase, seedDatabase, SCHEMA };
