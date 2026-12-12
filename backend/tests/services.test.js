'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {openDatabase,seedDatabase}=require('../database');
const {createPortalService,PortalError}=require('../services/portal-service');
const {hashPassword,verifyPassword}=require('../security');
const ROOT=path.join(__dirname,'..','..');
const DATA=path.join(ROOT,'data');
const db=openDatabase(':memory:');seedDatabase(db,DATA);const portal=createPortalService(db);
function expectPortalError(fn,status){assert.throws(fn,e=>e instanceof PortalError&&e.status===status);}

test('TDD service contract: passwords are salted hashes and validate without exposing plaintext',()=>{
  const first=hashPassword('Student@123'),second=hashPassword('Student@123');
  assert.notEqual(first,'Student@123');assert.notEqual(first,second);
  assert.equal(verifyPassword('Student@123',first),true);assert.equal(verifyPassword('wrong',first),false);
});

test('all 22 organizer challan verification cases return their expected states',()=>{
  const cases=JSON.parse(fs.readFileSync(path.join(DATA,'challan_verification_tests.json'),'utf8'));
  for(const c of cases){const result=portal.verifyChallan(c.challanNumber,c.verificationCode);assert.equal(result.result,c.expectedResult,`${c.challanNumber}: ${c.note}`);}
});

test('simulated payment is atomic and cannot be duplicated',()=>{
  const unpaid=db.prepare("SELECT challanNumber,rollNumber FROM challans WHERE status='generated' LIMIT 1").get();
  const paid=portal.payChallan(unpaid.challanNumber,unpaid.rollNumber);
  assert.equal(paid.status,'paid');assert.match(paid.verificationCode,/^[A-Z2-9]{8}$/);
  expectPortalError(()=>portal.payChallan(unpaid.challanNumber,unpaid.rollNumber),409);
  assert.equal(portal.verifyChallan(unpaid.challanNumber,paid.verificationCode).result,'GENUINE_PAID');
});

test('registration refuses unpaid fee and a closed semester window',()=>{
  portal.updateWindow(6,true);
  expectPortalError(()=>portal.registerCourse('FA24-BCS-003','CSC364'),403);
  expectPortalError(()=>portal.registerCourse('FA25-BCS-001','CSC241'),409);
});

test('registration prevents duplicates and enforces the 18-credit maximum',()=>{
  portal.updateWindow(6,true);
  expectPortalError(()=>portal.registerCourse('FA24-BCS-001','CSC361'),409);
  expectPortalError(()=>portal.registerCourse('FA24-BAI-002','CSC363'),409);
});

test('full courses accept waitlist entries and promote the oldest entry after a drop',()=>{
  portal.updateWindow(6,true);
  db.prepare("INSERT INTO courses(code,title,creditHours,semester,department,totalSeats,enrolledCount) VALUES('TDD601','Waitlist test course',3,6,'Computing',1,0)").run();
  for(const [roll,name] of [['TDD-STU-1','Test Student One'],['TDD-STU-2','Test Student Two']]){
    db.prepare("INSERT INTO users(rollNumber,name,email,passwordHash,role,semester,department,program) VALUES(?,?,?,'hash','student',6,'Computing','BCS')").run(roll,name,`${roll.toLowerCase()}@test.invalid`);
    db.prepare("INSERT INTO challans(challanNumber,rollNumber,term,amount,dueDate,status,paidAt,verificationCode) VALUES(?,?,'Spring 2027',50000,'2027-01-10','paid',?,?)").run(`CH-${roll}`,roll,new Date().toISOString(),'ABCDEFGH');
  }
  const first=portal.registerCourse('TDD-STU-1','TDD601');
  const second=portal.registerCourse('TDD-STU-2','TDD601');
  assert.equal(first.status,'registered');assert.equal(second.status,'waitlisted');
  const dropped=portal.dropCourse('TDD-STU-1',first.id);
  assert.equal(dropped.promoted.rollNumber,'TDD-STU-2');
  const final=portal.myRegistrations('TDD-STU-2').find(r=>r.code==='TDD601');
  assert.equal(final.status,'registered');
  assert.equal(db.prepare("SELECT enrolledCount FROM courses WHERE code='TDD601'").get().enrolledCount,1);
  assert.equal(portal.notifications('TDD-STU-2').length,1);
});

test('CGPA matches the organizer expected values for all 200 students with history',()=>{
  const expected=JSON.parse(fs.readFileSync(path.join(DATA,'expected_cgpa.json'),'utf8'));
  for(const row of expected){const actual=portal.calculateCgpa(row.rollNumber);assert.equal(actual.cgpa,row.expectedCGPA,`CGPA mismatch for ${row.rollNumber}`);}
});

test('date-sheet clash engine detects seeded conflicts and rejects conflicting create/edit requests',()=>{
  const clashes=portal.dateSheetClashes();
  assert.equal(clashes.length,3);
  assert.ok(clashes.some(c=>c.type==='ROOM'&&c.courses.includes('CSC241')&&c.courses.includes('CSC361')));
  assert.ok(clashes.some(c=>c.type==='STUDENT'&&c.courses.includes('CSC362')&&c.courses.includes('CSC365')));
  expectPortalError(()=>portal.publishDateSheet(),409);
  const base=db.prepare("SELECT * FROM exams WHERE courseCode='CSC241' AND date IS NOT NULL LIMIT 1").get();
  expectPortalError(()=>portal.createExam({courseCode:'CSC241',title:'Collision test',type:'final',date:base.date,startTime:base.startTime,room:base.room,durationMinutes:60,totalMarks:100}),409);
  expectPortalError(()=>portal.updateExam(base.id,{date:base.date,startTime:base.startTime,room:base.room}),409);
  const moved=portal.updateExam(base.id,{date:'2099-11-20',startTime:'12:00',room:'TDD-ROOM'});
  assert.equal(moved.date,'2099-11-20');
});

test('online exam questions returned to a student never contain answer keys',()=>{
  const exams=portal.examSummaryForStudent('FA24-BCS-001');
  const exam=exams.find(e=>e.courseCode==='CSC361');assert.ok(exam);
  const attempt=portal.startExam(exam.id,'FA24-BCS-001');
  assert.equal(attempt.questions.length,10);
  for(const q of attempt.questions){assert.ok(Array.isArray(q.options));assert.equal(Object.hasOwn(q,'correctIndex'),false);}
  const resumed=portal.getAttempt(exam.id,'FA24-BCS-001');assert.equal(resumed.questions.length,10);
  expectPortalError(()=>portal.startExam(exam.id,'FA24-BCS-001'),409);
});

test.after(()=>db.close());
