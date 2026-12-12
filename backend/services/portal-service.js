'use strict';
const { randomCode } = require('../security');

class PortalError extends Error {
  constructor(status, message, details = undefined) {
    super(message); this.name = 'PortalError'; this.status = status; this.details = details;
  }
}
const bad = (status, message, details) => { throw new PortalError(status, message, details); };
const isoNow = () => new Date().toISOString();
const toDate = value => value ? new Date(value).getTime() : NaN;
const clampPage = (page, size) => ({ page: Math.max(1, Number(page) || 1), size: Math.min(100, Math.max(1, Number(size) || 10)) });

function createPortalService(db) {
  function getUser(rollNumber) { return db.prepare('SELECT rollNumber,name,email,role,semester,department,program,feeDefaulter FROM users WHERE rollNumber=?').get(rollNumber); }
  function isFeePaid(rollNumber) { return !!db.prepare("SELECT 1 FROM challans WHERE rollNumber=? AND term='Spring 2027' AND status='paid'").get(rollNumber); }
  function getWindow(semester) { return db.prepare('SELECT * FROM registration_windows WHERE semester=?').get(semester); }
  function assertWindowOpen(semester) {
    const w = getWindow(semester);
    if (!w || !w.isOpen || Date.now() < toDate(w.opensAt) || Date.now() > toDate(w.closesAt)) {
      bad(409, 'Course registration is currently closed for your semester. Check your assigned registration window.');
    }
    return w;
  }
  function getCurrentCreditHours(rollNumber) {
    return db.prepare(`SELECT COALESCE(SUM(c.creditHours),0) AS total FROM registrations r JOIN courses c ON c.code=r.courseCode
      WHERE r.rollNumber=? AND r.status='registered'`).get(rollNumber).total;
  }

  function verifyChallan(challanNumber, verificationCode = '') {
    const challan = db.prepare('SELECT challanNumber,rollNumber,term,amount,dueDate,status,paidAt,verificationCode FROM challans WHERE challanNumber=?').get(challanNumber);
    if (!challan) return { result: 'NOT_FOUND', message: 'No challan with this number exists.' };
    if (challan.status === 'rejected') return { result: 'REJECTED', message: 'This challan was rejected by the university.' };
    if (challan.status === 'generated') return { result: 'UNPAID', message: 'This challan is genuine but has not been paid.' };
    if (!verificationCode || String(verificationCode).trim().toUpperCase() !== String(challan.verificationCode).toUpperCase()) {
      return { result: 'INVALID_CODE', message: 'The challan exists, but the verification code does not match.' };
    }
    return { result: 'GENUINE_PAID', message: 'Verified: this challan is genuine and paid.', challan: { ...challan, verificationCode: undefined } };
  }

  function payChallan(challanNumber, rollNumber) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const c = db.prepare('SELECT * FROM challans WHERE challanNumber=? AND rollNumber=?').get(challanNumber, rollNumber);
      if (!c) bad(404, 'Your challan could not be found.');
      if (c.status === 'paid') bad(409, 'This challan has already been paid. Duplicate payment was prevented.');
      if (c.status === 'rejected') bad(409, 'This challan was rejected. Contact the fee office.');
      const verificationCode = randomCode(8);
      const paidAt = isoNow();
      const result = db.prepare("UPDATE challans SET status='paid',paidAt=?,verificationCode=? WHERE challanNumber=? AND status='generated'").run(paidAt, verificationCode, challanNumber);
      if (result.changes !== 1) bad(409, 'The challan status changed. Refresh and try again.');
      db.exec('COMMIT');
      return { challanNumber, amount: c.amount, status: 'paid', paidAt, verificationCode };
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function registerCourse(rollNumber, courseCode) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const student = db.prepare("SELECT * FROM users WHERE rollNumber=? AND role='student'").get(rollNumber);
      if (!student) bad(404, 'Student account was not found.');
      assertWindowOpen(student.semester);
      if (!isFeePaid(rollNumber)) bad(403, 'Fee not paid. Pay your current semester challan before registering.');
      const course = db.prepare('SELECT * FROM courses WHERE code=?').get(String(courseCode || '').toUpperCase());
      if (!course) bad(404, 'Course not found.');
      if (Number(course.semester) !== Number(student.semester)) bad(403, 'This course is not offered for your semester.');
      const current = db.prepare('SELECT * FROM registrations WHERE rollNumber=? AND courseCode=?').get(rollNumber, course.code);
      if (current && (current.status === 'registered' || current.status === 'waitlisted')) bad(409, 'You are already registered or waitlisted for this course.');
      const credits = getCurrentCreditHours(rollNumber);
      if (credits + course.creditHours > 18) bad(409, `Credit-hour limit exceeded. Current: ${credits}; course: ${course.creditHours}; maximum: 18.`);
      const seat = db.prepare('UPDATE courses SET enrolledCount=enrolledCount+1 WHERE code=? AND enrolledCount < totalSeats').run(course.code);
      const status = seat.changes === 1 ? 'registered' : 'waitlisted';
      if (current) db.prepare('UPDATE registrations SET status=?,createdAt=?,updatedAt=? WHERE id=?').run(status,isoNow(),isoNow(),current.id);
      else db.prepare('INSERT INTO registrations(rollNumber,courseCode,status,createdAt) VALUES(?,?,?,?)').run(rollNumber,course.code,status,isoNow());
      const reg = db.prepare('SELECT id,status,courseCode FROM registrations WHERE rollNumber=? AND courseCode=?').get(rollNumber,course.code);
      db.exec('COMMIT');
      return { ...reg, courseTitle: course.title, creditHours: course.creditHours,
        message: status === 'registered' ? 'Registration confirmed. Your seat is reserved.' : 'Course is full. You have been added to the waitlist.' };
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function dropCourse(rollNumber, registrationId) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const student = db.prepare("SELECT * FROM users WHERE rollNumber=? AND role='student'").get(rollNumber);
      if (!student) bad(404, 'Student account was not found.');
      assertWindowOpen(student.semester);
      const reg = db.prepare('SELECT r.*,c.title,c.creditHours FROM registrations r JOIN courses c ON c.code=r.courseCode WHERE r.id=? AND r.rollNumber=?').get(registrationId,rollNumber);
      if (!reg || reg.status === 'dropped') bad(404, 'Active registration was not found.');
      let promoted = null;
      if (reg.status === 'registered') {
        db.prepare('UPDATE courses SET enrolledCount=MAX(0,enrolledCount-1) WHERE code=?').run(reg.courseCode);
        const next = db.prepare("SELECT * FROM registrations WHERE courseCode=? AND status='waitlisted' ORDER BY createdAt,id LIMIT 1").get(reg.courseCode);
        if (next) {
          db.prepare("UPDATE registrations SET status='registered',updatedAt=? WHERE id=?").run(isoNow(),next.id);
          db.prepare('UPDATE courses SET enrolledCount=enrolledCount+1 WHERE code=? AND enrolledCount < totalSeats').run(reg.courseCode);
          const course = db.prepare('SELECT title,creditHours FROM courses WHERE code=?').get(reg.courseCode);
          promoted = { rollNumber: next.rollNumber, name: getUser(next.rollNumber)?.name };
          db.prepare('INSERT INTO notifications(rollNumber,title,message,createdAt) VALUES(?,?,?,?)').run(next.rollNumber,
            'A seat is now available', `${reg.courseCode} ${course.title} has promoted you from the waitlist to registered.`,isoNow());
        }
      }
      db.prepare("UPDATE registrations SET status='dropped',updatedAt=? WHERE id=?").run(isoNow(),reg.id);
      db.exec('COMMIT');
      return { dropped: reg.courseCode, promoted };
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function listCourses(user, { page = 1, size = 20, q = '' } = {}) {
    const pg = clampPage(page,size);
    const where = user.role === 'student' ? 'WHERE semester=? AND (code LIKE ? OR title LIKE ?)' : 'WHERE (code LIKE ? OR title LIKE ?)';
    const params = user.role === 'student' ? [user.semester,`%${q}%`,`%${q}%`] : [`%${q}%`,`%${q}%`];
    const total = db.prepare(`SELECT COUNT(*) AS n FROM courses ${where}`).get(...params).n;
    const rows = db.prepare(`SELECT code,title,creditHours,semester,department,totalSeats,enrolledCount,
      (totalSeats-enrolledCount) AS remainingSeats FROM courses ${where} ORDER BY code LIMIT ? OFFSET ?`)
      .all(...params,pg.size,(pg.page-1)*pg.size);
    return { rows, page: pg.page, pageSize: pg.size, total, totalPages: Math.ceil(total/pg.size) };
  }

  function myRegistrations(rollNumber) {
    return db.prepare(`SELECT r.id,r.status,r.createdAt,c.code,c.title,c.creditHours,c.totalSeats,c.enrolledCount,
      (c.totalSeats-c.enrolledCount) AS remainingSeats FROM registrations r JOIN courses c ON c.code=r.courseCode
      WHERE r.rollNumber=? AND r.status!='dropped' ORDER BY r.status,c.code`).all(rollNumber);
  }

  function myChallan(rollNumber) {
    return db.prepare("SELECT challanNumber,term,amount,dueDate,status,paidAt,verificationCode FROM challans WHERE rollNumber=? AND term='Spring 2027'").get(rollNumber);
  }

  function adminStats() {
    const students = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='student'").get().n;
    const fees = db.prepare("SELECT status,COUNT(*) AS n FROM challans GROUP BY status").all().reduce((a,r)=>(a[r.status]=r.n,a),{});
    const registeredToday = db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE status='registered' AND date(createdAt)=date('now')").get().n;
    const nearlyFull = db.prepare('SELECT COUNT(*) AS n FROM courses WHERE totalSeats>0 AND (CAST(enrolledCount AS REAL)/totalSeats)>=0.8').get().n;
    const activeRegistrations = db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE status='registered'").get().n;
    const waitlisted = db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE status='waitlisted'").get().n;
    return { students, fees: { paid: fees.paid || 0, unpaid: fees.generated || 0, rejected: fees.rejected || 0 },
      registeredToday, nearlyFull, activeRegistrations, waitlisted, courses: db.prepare('SELECT COUNT(*) AS n FROM courses').get().n };
  }

  function listChallans({ page = 1, size = 20, status = '', q = '' } = {}) {
    const pg = clampPage(page,size);
    const clauses = ['1=1']; const params = [];
    if (status) { clauses.push('c.status=?'); params.push(status); }
    if (q) { clauses.push('(c.challanNumber LIKE ? OR c.rollNumber LIKE ? OR u.name LIKE ?)'); params.push(`%${q}%`,`%${q}%`,`%${q}%`); }
    const where = clauses.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM challans c JOIN users u ON u.rollNumber=c.rollNumber WHERE ${where}`).get(...params).n;
    const rows = db.prepare(`SELECT c.challanNumber,c.rollNumber,u.name,c.term,c.amount,c.dueDate,c.status,c.paidAt
      FROM challans c JOIN users u ON u.rollNumber=c.rollNumber WHERE ${where} ORDER BY c.challanNumber LIMIT ? OFFSET ?`)
      .all(...params,pg.size,(pg.page-1)*pg.size);
    return { rows,page:pg.page,pageSize:pg.size,total,totalPages:Math.ceil(total/pg.size) };
  }

  function rejectChallan(challanNumber, adminRoll) {
    const c = db.prepare('SELECT status FROM challans WHERE challanNumber=?').get(challanNumber);
    if (!c) bad(404,'Challan not found.');
    if (c.status === 'paid') bad(409,'A paid challan cannot be rejected from this screen.');
    db.prepare("UPDATE challans SET status='rejected',rejectedAt=?,rejectedBy=? WHERE challanNumber=?").run(isoNow(),adminRoll,challanNumber);
    return { challanNumber,status:'rejected' };
  }

  function getWindows() { return db.prepare('SELECT * FROM registration_windows ORDER BY semester').all(); }
  function updateWindow(semester,isOpen) {
    const w = getWindow(semester); if (!w) bad(404,'Semester registration window not found.');
    let opensAt = w.opensAt, closesAt = w.closesAt;
    if (isOpen) {
      const now = Date.now(); opensAt = new Date(now - 60000).toISOString(); closesAt = new Date(now + 7*86400000).toISOString();
    }
    db.prepare('UPDATE registration_windows SET isOpen=?,opensAt=?,closesAt=? WHERE semester=?').run(isOpen?1:0,opensAt,closesAt,semester);
    return getWindow(semester);
  }

  function createCourse(course) {
    const code = String(course.code || '').trim().toUpperCase();
    if (!code || !course.title || !Number(course.creditHours) || !Number(course.semester) || course.totalSeats == null) bad(400,'Course code, title, credit hours, semester and seats are required.');
    try {
      db.prepare('INSERT INTO courses(code,title,creditHours,semester,department,totalSeats,enrolledCount) VALUES(?,?,?,?,?,?,0)')
        .run(code,String(course.title).trim(),Number(course.creditHours),Number(course.semester),course.department || 'Computing',Number(course.totalSeats));
    } catch (e) { if (String(e.message).includes('UNIQUE')) bad(409,'A course with this code already exists.'); throw e; }
    return db.prepare('SELECT * FROM courses WHERE code=?').get(code);
  }
  function updateCourse(code, patch) {
    const c = db.prepare('SELECT * FROM courses WHERE code=?').get(code);
    if (!c) bad(404,'Course not found.');
    const values = { title: patch.title ?? c.title, creditHours: Number(patch.creditHours ?? c.creditHours),
      totalSeats: Number(patch.totalSeats ?? c.totalSeats), department: patch.department ?? c.department };
    if (values.totalSeats < c.enrolledCount) bad(409,`Seat count cannot be lower than current enrolment (${c.enrolledCount}).`);
    if (!Number.isInteger(values.creditHours) || values.creditHours < 1 || values.creditHours > 6) bad(400,'Credit hours must be between 1 and 6.');
    if (!Number.isInteger(values.totalSeats) || values.totalSeats < 0) bad(400,'Seat capacity must be a whole number of zero or more.');
    db.prepare('UPDATE courses SET title=?,creditHours=?,totalSeats=?,department=? WHERE code=?')
      .run(values.title,values.creditHours,values.totalSeats,values.department,code);
    return db.prepare('SELECT * FROM courses WHERE code=?').get(code);
  }

  function listStudents({ page = 1, size = 20, q = '' } = {}) {
    const pg=clampPage(page,size), like=`%${q}%`;
    const total=db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='student' AND (name LIKE ? OR rollNumber LIKE ?)").get(like,like).n;
    const rows=db.prepare(`SELECT u.rollNumber,u.name,u.email,u.semester,u.department,u.program,u.feeDefaulter,
      c.status AS feeStatus,COUNT(r.id) AS activeCourses FROM users u
      LEFT JOIN challans c ON c.rollNumber=u.rollNumber AND c.term='Spring 2027'
      LEFT JOIN registrations r ON r.rollNumber=u.rollNumber AND r.status='registered'
      WHERE u.role='student' AND (u.name LIKE ? OR u.rollNumber LIKE ?)
      GROUP BY u.rollNumber ORDER BY u.rollNumber LIMIT ? OFFSET ?`).all(like,like,pg.size,(pg.page-1)*pg.size);
    return {rows,page:pg.page,pageSize:pg.size,total,totalPages:Math.ceil(total/pg.size)};
  }

  function listRegistrations({ courseCode = '', page = 1, size = 50 } = {}) {
    const pg=clampPage(page,size), clause=courseCode ? 'WHERE r.courseCode=?' : '', args=courseCode?[courseCode]:[];
    const total=db.prepare(`SELECT COUNT(*) AS n FROM registrations r ${clause}`).get(...args).n;
    const rows=db.prepare(`SELECT r.id,r.rollNumber,u.name,u.semester,r.courseCode,c.title,c.creditHours,r.status,r.createdAt
      FROM registrations r JOIN users u ON u.rollNumber=r.rollNumber JOIN courses c ON c.code=r.courseCode
      ${clause} ORDER BY r.courseCode,r.status,r.createdAt LIMIT ? OFFSET ?`).all(...args,pg.size,(pg.page-1)*pg.size);
    return {rows,page:pg.page,pageSize:pg.size,total,totalPages:Math.ceil(total/pg.size)};
  }

  function entryConflicts(candidate, excludeExamId = null) {
    const entries=db.prepare(`SELECT * FROM exams WHERE date IS NOT NULL AND (? IS NULL OR id<>?)`)
      .all(excludeExamId,excludeExamId);
    const clashes=[];
    const start=e=>toDate(`${e.date}T${e.startTime}:00`);
    const overlaps=(a,b)=>start(a)<start(b)+Number(b.durationMinutes)*60000 && start(b)<start(a)+Number(a.durationMinutes)*60000;
    for(const other of entries) {
      if(other.date!==candidate.date || !other.startTime || !candidate.startTime || !overlaps(candidate,other)) continue;
      if(candidate.room && other.room===candidate.room) clashes.push({type:'ROOM',message:`Room clash: ${candidate.courseCode} and ${other.courseCode} overlap in ${candidate.room}.`,courses:[candidate.courseCode,other.courseCode],examIds:[candidate.id,other.id].filter(Boolean)});
      if(Number(candidate.semester)===Number(other.semester)) clashes.push({type:'STUDENT',message:`Student clash: semester ${candidate.semester} has ${candidate.courseCode} and ${other.courseCode} at overlapping times.`,courses:[candidate.courseCode,other.courseCode],examIds:[candidate.id,other.id].filter(Boolean)});
    }
    return clashes;
  }
  function dateSheetClashes() {
    const entries=db.prepare("SELECT e.*,c.title AS courseTitle FROM exams e JOIN courses c ON c.code=e.courseCode WHERE e.date IS NOT NULL ORDER BY e.date,e.startTime").all();
    const clashes=[];
    for(let i=0;i<entries.length;i++) for(let j=i+1;j<entries.length;j++) {
      const a=entries[i],b=entries[j]; if(a.date!==b.date || !a.startTime || !b.startTime) continue;
      const start=e=>toDate(`${e.date}T${e.startTime}:00`);
      const overlaps=start(a)<start(b)+b.durationMinutes*60000 && start(b)<start(a)+a.durationMinutes*60000;
      if(!overlaps) continue;
      if(a.room && a.room===b.room) clashes.push({type:'ROOM',message:`Room clash: ${a.courseCode} and ${b.courseCode} overlap in ${a.room}.`,courses:[a.courseCode,b.courseCode],examIds:[a.id,b.id]});
      if(Number(a.semester)===Number(b.semester)) clashes.push({type:'STUDENT',message:`Student clash: semester ${a.semester} has ${a.courseCode} and ${b.courseCode} at overlapping times.`,courses:[a.courseCode,b.courseCode],examIds:[a.id,b.id]});
    }
    return clashes;
  }
  function createExam(input) {
    const courseCode=String(input.courseCode||'').trim().toUpperCase();
    const course=db.prepare('SELECT * FROM courses WHERE code=?').get(courseCode);
    if(!course) bad(404,'Select a valid course for this exam.');
    const type=String(input.type||'final').toLowerCase();
    if(!['midterm','final','quiz'].includes(type)) bad(400,'Exam type must be midterm, final or quiz.');
    const title=String(input.title||'').trim();
    const durationMinutes=Number(input.durationMinutes||60),totalMarks=Number(input.totalMarks||100);
    if(!title||durationMinutes<1||totalMarks<1) bad(400,'Title, duration and total marks are required.');
    if(type!=='quiz'&&(!input.date||!input.startTime||!input.room)) bad(400,'Date-sheet exams require a date, start time and room.');
    if(type!=='quiz') {
      if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime)||!Number.isFinite(Date.parse(`${input.date}T${input.startTime}:00`))) bad(400,'Use a valid date (YYYY-MM-DD) and time (HH:MM).');
      const conflicts=entryConflicts({id:null,courseCode,date:input.date,startTime:input.startTime,room:String(input.room).trim(),durationMinutes,semester:course.semester});
      if(conflicts.length) bad(409,'This exam entry conflicts with the existing date sheet.',{clashes:conflicts});
    }
    if(type==='quiz') {
      if(!Array.isArray(input.questions)||input.questions.length<10) bad(400,'An online MCQ exam requires at least 10 questions.');
      for(const q of input.questions) if(!q.text||!Array.isArray(q.options)||q.options.length!==4||!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>3) bad(400,'Each MCQ needs question text, four options and a valid answer key.');
    }
    const opensAt=type==='quiz'?(input.opensAt||new Date().toISOString()):null;
    const closesAt=type==='quiz'?(input.closesAt||new Date(Date.now()+durationMinutes*60000).toISOString()):null;
    if(type==='quiz'&&toDate(closesAt)<=toDate(opensAt)) bad(400,'The exam close time must be after its open time.');
    const result=db.prepare(`INSERT INTO exams(courseCode,title,type,semester,date,startTime,durationMinutes,room,totalMarks,opensAt,closesAt)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(courseCode,title,type,course.semester,input.date||null,input.startTime||null,durationMinutes,input.room||null,totalMarks,opensAt,closesAt);
    const id=Number(result.lastInsertRowid);
    if(type==='quiz') {
      const insert=db.prepare('INSERT INTO exam_questions(examId,questionOrder,text,options,correctIndex,marks) VALUES(?,?,?,?,?,?)');
      input.questions.forEach((q,i)=>insert.run(id,i+1,String(q.text),JSON.stringify(q.options),q.correctIndex,Number(q.marks||1)));
    }
    return db.prepare('SELECT * FROM exams WHERE id=?').get(id);
  }

  function listAdminExams() {
    return db.prepare(`SELECT e.*,c.title AS courseTitle,c.creditHours FROM exams e JOIN courses c ON c.code=e.courseCode
      ORDER BY CASE WHEN e.date IS NULL THEN 1 ELSE 0 END,e.date,e.startTime,e.id`).all();
  }
  function updateExam(examId,patch) {
    const old=db.prepare('SELECT * FROM exams WHERE id=?').get(examId); if(!old) bad(404,'Exam entry not found.');
    const fields={date:patch.date??old.date,startTime:patch.startTime??old.startTime,room:patch.room??old.room,
      durationMinutes:Number(patch.durationMinutes??old.durationMinutes),title:patch.title??old.title};
    if(old.date || fields.date) {
      if(!/^\d{4}-\d{2}-\d{2}$/.test(fields.date||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.startTime||'')||!Number.isFinite(Date.parse(`${fields.date}T${fields.startTime}:00`))||fields.durationMinutes<1) bad(400,'Use a valid date, time and positive duration.');
      const conflicts=entryConflicts({id:Number(examId),courseCode:old.courseCode,date:fields.date,startTime:fields.startTime,room:String(fields.room||'').trim(),durationMinutes:fields.durationMinutes,semester:old.semester},Number(examId));
      if(conflicts.length) bad(409,'The edited exam entry still conflicts with the date sheet.',{clashes:conflicts});
    }
    db.prepare('UPDATE exams SET date=?,startTime=?,room=?,durationMinutes=?,title=?,revised=CASE WHEN isDateSheetPublished=1 THEN 1 ELSE revised END WHERE id=?')
      .run(fields.date,fields.startTime,fields.room,fields.durationMinutes,fields.title,examId);
    if(old.isDateSheetPublished) {
      const affected=db.prepare("SELECT rollNumber FROM registrations WHERE courseCode=? AND status='registered'").all(old.courseCode);
      for(const s of affected) db.prepare('INSERT INTO notifications(rollNumber,title,message,createdAt) VALUES(?,?,?,?)')
        .run(s.rollNumber,'Date sheet revised',`${old.courseCode} exam details have changed. Please review your date sheet.`,isoNow());
    }
    return db.prepare('SELECT * FROM exams WHERE id=?').get(examId);
  }
  function publishDateSheet() {
    const clashes=dateSheetClashes();
    if(clashes.length) bad(409,'The date sheet cannot be published until all clashes are resolved.',{clashes});
    db.prepare('UPDATE exams SET isDateSheetPublished=1 WHERE date IS NOT NULL').run();
    return {published:true,count:db.prepare('SELECT COUNT(*) AS n FROM exams WHERE date IS NOT NULL AND isDateSheetPublished=1').get().n};
  }
  function myDateSheet(rollNumber) {
    const feePaid=isFeePaid(rollNumber);
    const rows=db.prepare(`SELECT e.id,e.courseCode,c.title AS courseTitle,e.title,e.type,e.date,e.startTime,e.durationMinutes,e.room,e.revised
      FROM exams e JOIN courses c ON c.code=e.courseCode JOIN registrations r ON r.courseCode=e.courseCode
      WHERE r.rollNumber=? AND r.status='registered' AND e.date IS NOT NULL AND e.isDateSheetPublished=1
      ORDER BY e.date,e.startTime`).all(rollNumber);
    return {feePaid,blocked:!feePaid,rows:rows.map(r=>({...r,status:feePaid?(r.revised?'REVISED':'SCHEDULED'):'BLOCKED_FEE_UNPAID'}))};
  }

  function examSummaryForStudent(rollNumber) {
    const student=getUser(rollNumber); const feePaid=isFeePaid(rollNumber);
    return db.prepare(`SELECT e.id,e.courseCode,e.title,e.durationMinutes,e.totalMarks,e.opensAt,e.closesAt,
      COUNT(q.id) AS questionCount,a.status AS attemptStatus,a.score,
      EXISTS(SELECT 1 FROM registrations r WHERE r.rollNumber=? AND r.courseCode=e.courseCode AND r.status='registered') AS isRegistered
      FROM exams e LEFT JOIN exam_questions q ON q.examId=e.id LEFT JOIN exam_attempts a ON a.examId=e.id AND a.rollNumber=?
      WHERE e.type='quiz' AND e.semester=? GROUP BY e.id ORDER BY e.opensAt`).all(rollNumber,rollNumber,student.semester)
      .map(e=>({...e,feePaid,canStart:!!e.isRegistered&&feePaid&&!e.attemptStatus&&Date.now()>=toDate(e.opensAt)&&Date.now()<=toDate(e.closesAt)}));
  }
  function safeQuestions(examId,attemptId) {
    return db.prepare('SELECT id,questionOrder,text,options FROM exam_questions WHERE examId=? ORDER BY questionOrder').all(examId)
      .map(q=>({id:q.id,questionOrder:q.questionOrder,text:q.text,options:JSON.parse(q.options),selectedIndex:db.prepare('SELECT selectedIndex FROM exam_answers WHERE attemptId=? AND questionId=?').get(attemptId,q.id)?.selectedIndex ?? null}));
  }
  function startExam(examId,rollNumber) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const e=db.prepare("SELECT * FROM exams WHERE id=? AND type='quiz'").get(examId); if(!e) bad(404,'MCQ exam not found.');
      if(!isFeePaid(rollNumber)) bad(403,'Exam entry blocked: fee unpaid.');
      if(!db.prepare("SELECT 1 FROM registrations WHERE rollNumber=? AND courseCode=? AND status='registered'").get(rollNumber,e.courseCode)) bad(403,'You are not registered in this course.');
      const existing=db.prepare('SELECT * FROM exam_attempts WHERE examId=? AND rollNumber=?').get(examId,rollNumber);
      if(existing) bad(409,existing.status==='in_progress'?'An attempt already exists. Resume the saved attempt.':'You have already used your one allowed attempt.');
      const now=Date.now();
      if(now<toDate(e.opensAt)) bad(409,'This exam has not opened yet.');
      if(now>toDate(e.closesAt)) bad(409,'The exam window has closed.');
      const startedAt=new Date(now).toISOString();
      const expiresAt=new Date(Math.min(now+e.durationMinutes*60000,toDate(e.closesAt))).toISOString();
      const result=db.prepare("INSERT INTO exam_attempts(examId,rollNumber,startedAt,expiresAt,status) VALUES(?,?,?,?,'in_progress')").run(examId,rollNumber,startedAt,expiresAt);
      const attemptId=Number(result.lastInsertRowid);
      db.exec('COMMIT');
      return {attemptId,examId:Number(examId),title:e.title,startedAt,expiresAt,durationMinutes:e.durationMinutes,questions:safeQuestions(examId,attemptId)};
    } catch(error){db.exec('ROLLBACK');throw error;}
  }
  function getAttempt(examId,rollNumber) {
    const attempt=db.prepare('SELECT * FROM exam_attempts WHERE examId=? AND rollNumber=?').get(examId,rollNumber);
    if(!attempt) bad(404,'No exam attempt found.');
    if(attempt.status!=='in_progress') return {attemptId:attempt.id,status:attempt.status,score:attempt.score,submittedAt:attempt.submittedAt,expiresAt:attempt.expiresAt};
    return {attemptId:attempt.id,status:attempt.status,startedAt:attempt.startedAt,expiresAt:attempt.expiresAt,
      questions:safeQuestions(examId,attempt.id)};
  }
  function saveAnswer(examId,rollNumber,questionId,selectedIndex) {
    const attempt=db.prepare("SELECT * FROM exam_attempts WHERE examId=? AND rollNumber=? AND status='in_progress'").get(examId,rollNumber);
    if(!attempt) bad(404,'Active exam attempt not found.');
    if(Date.now()>toDate(attempt.expiresAt)) bad(410,'Time is up. The server will submit your saved answers automatically.');
    const q=db.prepare('SELECT id FROM exam_questions WHERE id=? AND examId=?').get(questionId,examId);
    if(!q) bad(404,'Question not found in this exam.');
    const value=selectedIndex==null?null:Number(selectedIndex);
    if(value!==null && (!Number.isInteger(value)||value<0||value>3)) bad(400,'Choose a valid answer option.');
    db.prepare(`INSERT INTO exam_answers(attemptId,questionId,selectedIndex,savedAt) VALUES(?,?,?,?)
      ON CONFLICT(attemptId,questionId) DO UPDATE SET selectedIndex=excluded.selectedIndex,savedAt=excluded.savedAt`)
      .run(attempt.id,questionId,value,isoNow());
    return {saved:true,questionId,selectedIndex:value};
  }
  function submitExam(examId,rollNumber) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const attempt=db.prepare('SELECT * FROM exam_attempts WHERE examId=? AND rollNumber=?').get(examId,rollNumber);
      if(!attempt) bad(404,'Exam attempt not found.');
      if(attempt.status!=='in_progress') bad(409,'This exam has already been submitted.');
      const expired=Date.now()>toDate(attempt.expiresAt);
      const score=db.prepare(`SELECT COALESCE(SUM(CASE WHEN a.selectedIndex=q.correctIndex THEN q.marks ELSE 0 END),0) AS score
        FROM exam_questions q LEFT JOIN exam_answers a ON a.questionId=q.id AND a.attemptId=? WHERE q.examId=?`).get(attempt.id,examId).score;
      db.prepare('UPDATE exam_attempts SET status=?,score=?,submittedAt=? WHERE id=?')
        .run(expired?'auto_submitted':'submitted',score,isoNow(),attempt.id);
      db.exec('COMMIT');
      const exam=db.prepare('SELECT totalMarks FROM exams WHERE id=?').get(examId);
      return {status:expired?'auto_submitted':'submitted',score,totalMarks:exam.totalMarks,percentage:Math.round(score/exam.totalMarks*10000)/100};
    } catch(error){db.exec('ROLLBACK');throw error;}
  }

  function gradeFromMarks(marks,totalMarks) {
    const percent=totalMarks?marks/totalMarks*100:0;
    const row=db.prepare('SELECT grade,gradePoints FROM grading_scale WHERE minMarks<=? ORDER BY minMarks DESC LIMIT 1').get(percent);
    return row || {grade:'F',gradePoints:0};
  }
  function publishResults(examId) {
    const e=db.prepare('SELECT * FROM exams WHERE id=?').get(examId); if(!e) bad(404,'Exam not found.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const attempts=db.prepare("SELECT * FROM exam_attempts WHERE examId=? AND status IN ('submitted','auto_submitted')").all(examId);
      const course=db.prepare('SELECT creditHours FROM courses WHERE code=?').get(e.courseCode);
      for(const a of attempts) {
        const grade=gradeFromMarks(a.score,e.totalMarks);
        db.prepare(`INSERT INTO results(examId,rollNumber,courseCode,semester,marks,totalMarks,percentage,grade,gradePoints,creditHours,publishedAt)
          VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(examId,rollNumber) DO UPDATE SET marks=excluded.marks,totalMarks=excluded.totalMarks,
          percentage=excluded.percentage,grade=excluded.grade,gradePoints=excluded.gradePoints,publishedAt=excluded.publishedAt`)
          .run(examId,a.rollNumber,e.courseCode,e.semester,a.score,e.totalMarks,a.score/e.totalMarks*100,grade.grade,grade.gradePoints,course.creditHours,isoNow());
      }
      db.prepare('UPDATE exams SET isResultPublished=1 WHERE id=?').run(examId);
      db.exec('COMMIT');
      return {examId:Number(examId),published:true,results:attempts.length};
    } catch(error){db.exec('ROLLBACK');throw error;}
  }

  function myResults(rollNumber) {
    const history=db.prepare('SELECT semester,courseCode,creditHours,marks,totalMarks,grade,gradePoints FROM results_history WHERE rollNumber=? AND isPublished=1 ORDER BY semester,courseCode').all(rollNumber);
    const current=db.prepare(`SELECT r.semester,r.courseCode,c.title,r.creditHours,r.marks,r.totalMarks,r.grade,r.gradePoints
      FROM results r JOIN exams e ON e.id=r.examId JOIN courses c ON c.code=r.courseCode
      WHERE r.rollNumber=? AND e.isResultPublished=1 ORDER BY r.semester,r.courseCode`).all(rollNumber);
    return {history,current};
  }
  function calculateCgpa(rollNumber) {
    const all=[...db.prepare('SELECT semester,courseCode,creditHours,marks,totalMarks,grade,gradePoints FROM results_history WHERE rollNumber=? AND isPublished=1').all(rollNumber),
      ...db.prepare(`SELECT r.semester,r.courseCode,r.creditHours,r.marks,r.totalMarks,r.grade,r.gradePoints FROM results r JOIN exams e ON e.id=r.examId WHERE r.rollNumber=? AND e.isResultPublished=1`).all(rollNumber)];
    const grouped=new Map();
    for(const r of all){const s=Number(r.semester);if(!grouped.has(s))grouped.set(s,{semester:s,creditHours:0,weightedPoints:0,courses:0});const g=grouped.get(s);g.creditHours+=r.creditHours;g.weightedPoints+=r.gradePoints*r.creditHours;g.courses++;}
    let totalCr=0,totalPts=0;
    const semesters=[...grouped.values()].sort((a,b)=>a.semester-b.semester).map(s=>{
      totalCr+=s.creditHours;totalPts+=s.weightedPoints;
      return {...s,gpa:s.creditHours?Number((s.weightedPoints/s.creditHours).toFixed(2)):0,
        cgpa:totalCr?Number((totalPts/totalCr).toFixed(2)):0};
    });
    return {cgpa:totalCr?Number((totalPts/totalCr).toFixed(2)):0,totalCreditHours:totalCr,semesters,gradingScale:db.prepare('SELECT minMarks,grade,gradePoints FROM grading_scale ORDER BY minMarks DESC').all()};
  }
  function resultReport(examId) {
    const e=db.prepare('SELECT * FROM exams WHERE id=?').get(examId); if(!e) bad(404,'Exam not found.');
    const stats=db.prepare('SELECT COUNT(*) AS candidates,ROUND(AVG(marks),2) AS average,MAX(marks) AS highest,MIN(marks) AS lowest FROM results WHERE examId=?').get(examId);
    return {exam:e,stats};
  }
  function notifications(rollNumber) { return db.prepare('SELECT * FROM notifications WHERE rollNumber=? ORDER BY createdAt DESC LIMIT 20').all(rollNumber); }
  function markNotificationsRead(rollNumber) { db.prepare('UPDATE notifications SET isRead=1 WHERE rollNumber=?').run(rollNumber); return {updated:true}; }
  function studentDashboard(rollNumber) {
    const student=getUser(rollNumber), challan=myChallan(rollNumber), regs=myRegistrations(rollNumber), cgpa=calculateCgpa(rollNumber);
    return {student,challan,registered:regs.filter(x=>x.status==='registered'),waitlisted:regs.filter(x=>x.status==='waitlisted'),
      creditHours:regs.filter(x=>x.status==='registered').reduce((a,x)=>a+x.creditHours,0),cgpa:cgpa.cgpa,totalCreditHours:cgpa.totalCreditHours,
      window:getWindow(student.semester),slot:db.prepare('SELECT slotStart,slotEnd FROM registration_slots WHERE rollNumber=?').get(rollNumber)};
  }
  function adminCsvRegistrations(courseCode='') { return listRegistrations({courseCode,size:100}).rows; }
  function adminCsvResults(examId) { return db.prepare(`SELECT r.rollNumber,u.name,r.courseCode,r.marks,r.totalMarks,r.percentage,r.grade,r.gradePoints
    FROM results r JOIN users u ON u.rollNumber=r.rollNumber WHERE r.examId=? ORDER BY r.rollNumber`).all(examId); }

  return { getUser, verifyChallan, payChallan, registerCourse, dropCourse, listCourses, myRegistrations, myChallan,
    adminStats, listChallans, rejectChallan, getWindows, updateWindow, createCourse, updateCourse, listStudents,
    listRegistrations, dateSheetClashes, createExam, listAdminExams, updateExam, publishDateSheet, myDateSheet, examSummaryForStudent,
    startExam, getAttempt, saveAnswer, submitExam, publishResults, myResults, calculateCgpa, resultReport,
    notifications, markNotificationsRead, studentDashboard, adminCsvRegistrations, adminCsvResults, gradeFromMarks };
}

module.exports = { createPortalService, PortalError, gradeFromMarks: (db, marks, total) => {
  const percent=total?marks/total*100:0;
  return db.prepare('SELECT grade,gradePoints FROM grading_scale WHERE minMarks<=? ORDER BY minMarks DESC LIMIT 1').get(percent)||{grade:'F',gradePoints:0};
} };
