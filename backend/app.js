'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const { verifyPassword, signToken, verifyToken } = require('./security');
const { createPortalService, PortalError } = require('./services/portal-service');

let express;
try { express = require('express'); }
catch { express = require('./mini-express'); }

const DEFAULT_SECRET = 'CITE-2026-LOCAL-DEMO-SECRET-CHANGE-BEFORE-DEPLOYMENT';
const safe = fn => (req,res,next) => {
  try { fn(req,res,next); }
  catch (error) {
    if (error instanceof PortalError) return res.status(error.status).json({ error:error.message, details:error.details });
    if (error && error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error:'This record already exists.' });
    console.error(error);
    return res.status(500).json({ error:'Something went wrong. Please retry or contact the portal administrator.' });
  }
};
const csvCell = value => `"${String(value ?? '').replace(/"/g,'""')}"`;
const toCsv = rows => {
  if (!rows || !rows.length) return 'No records\n';
  const headers = Object.keys(rows[0]);
  return [headers.map(csvCell).join(','), ...rows.map(row=>headers.map(h=>csvCell(row[h])).join(','))].join('\n');
};

function createApp({ db, jwtSecret = process.env.JWT_SECRET || DEFAULT_SECRET, publicDir = path.join(__dirname,'..','frontend') }) {
  const app = express();
  const portal = createPortalService(db);
  const limits = new Map();

  app.use(express.json({ limit:'100kb' }));
  app.use((req,res,next)=>{
    res.set('X-Content-Type-Options','nosniff');
    res.set('X-Frame-Options','DENY');
    res.set('Referrer-Policy','strict-origin-when-cross-origin');
    res.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.set('Cache-Control','no-store');
    next();
  });

  function rateLimit(key, max, windowMs) {
    return (req,res,next)=>{
      const now=Date.now(), id=`${key}:${req.ip || req.socket?.remoteAddress || 'local'}`;
      let item=limits.get(id);
      if(!item || item.resetAt<=now){item={count:0,resetAt:now+windowMs};limits.set(id,item);}
      item.count++;
      if(item.count>max) return res.status(429).json({error:'Too many requests. Please wait a moment and try again.'});
      next();
    };
  }
  function authenticate(req,res,next) {
    const header=req.headers.authorization||'';
    const token=header.startsWith('Bearer ')?header.slice(7):'';
    if(!token) return res.status(401).json({error:'Please sign in to continue.'});
    try {
      const payload=verifyToken(token,jwtSecret);
      const session=db.prepare('SELECT * FROM sessions WHERE jti=? AND rollNumber=?').get(payload.jti,payload.sub);
      if(!session || session.revokedAt || session.expiresAt<=Math.floor(Date.now()/1000)) return res.status(401).json({error:'Session is no longer active. Please sign in again.'});
      const user=portal.getUser(payload.sub);
      if(!user) return res.status(401).json({error:'Account not found.'});
      req.user=user; req.sessionJti=payload.jti;
      next();
    } catch { return res.status(401).json({error:'Your session is invalid or expired. Please sign in again.'}); }
  }
  const roles=(...allowed)=>(req,res,next)=>allowed.includes(req.user?.role)?next():res.status(403).json({error:'Access denied. Your account does not have permission for this page.'});
  const admin=[authenticate,roles('admin')];
  const staff=[authenticate,roles('admin','teacher')];
  const student=[authenticate,roles('student')];

  app.get('/api/health',(req,res)=>res.json({status:'ok',service:'University Chaos Portal',database:'SQLite',time:new Date().toISOString()}));

  app.post('/api/auth/login',rateLimit('login',10,60_000),safe((req,res)=>{
    const identifier=String(req.body.identifier||req.body.rollNumber||req.body.email||'').trim();
    const password=String(req.body.password||'');
    if(!identifier||!password) return res.status(400).json({error:'Enter your roll number or email and password.'});
    const userRow=db.prepare('SELECT * FROM users WHERE lower(rollNumber)=lower(?) OR lower(email)=lower(?)').get(identifier,identifier);
    if(!userRow || !verifyPassword(password,userRow.passwordHash)) return res.status(401).json({error:'Incorrect login details. Please check your account and try again.'});
    const jti=crypto.randomUUID(), expiresAt=Math.floor(Date.now()/1000)+12*60*60;
    const token=signToken({sub:userRow.rollNumber,role:userRow.role,jti},jwtSecret,12*60*60);
    db.prepare('INSERT INTO sessions(jti,rollNumber,expiresAt) VALUES(?,?,?)').run(jti,userRow.rollNumber,expiresAt);
    const user=portal.getUser(userRow.rollNumber);
    res.json({token,user,expiresAt});
  }));
  app.get('/api/auth/me',authenticate,safe((req,res)=>res.json({user:req.user})));
  app.post('/api/auth/logout',authenticate,safe((req,res)=>{
    db.prepare('UPDATE sessions SET revokedAt=? WHERE jti=?').run(new Date().toISOString(),req.sessionJti);
    res.json({success:true});
  }));

  app.post('/api/fees/verify',safe((req,res)=>{
    const result=portal.verifyChallan(req.body.challanNumber,req.body.verificationCode);
    res.json(result);
  }));
  app.get('/api/fees/verify/:challanNumber',safe((req,res)=>{
    res.json(portal.verifyChallan(req.params.challanNumber,req.query.code||''));
  }));
  app.get('/api/fees/my-challan',student,safe((req,res)=>{
    const challan=portal.myChallan(req.user.rollNumber);
    if(!challan)return res.status(404).json({error:'No current semester challan was found.'});
    res.json({challan});
  }));
  app.post('/api/fees/pay/:challanNumber',student,rateLimit('pay',20,60_000),safe((req,res)=>{
    res.json({payment:portal.payChallan(req.params.challanNumber,req.user.rollNumber)});
  }));

  app.get('/api/dashboard/student',student,safe((req,res)=>res.json(portal.studentDashboard(req.user.rollNumber))));
  app.get('/api/courses',authenticate,safe((req,res)=>res.json(portal.listCourses(req.user,{page:req.query.page,size:req.query.size,q:req.query.q||''}))));
  app.get('/api/registrations/my',student,safe((req,res)=>res.json({registrations:portal.myRegistrations(req.user.rollNumber)})));
  app.post('/api/registrations',student,rateLimit('register',120,60_000),safe((req,res)=>{
    res.status(201).json({registration:portal.registerCourse(req.user.rollNumber,req.body.courseCode)});
  }));
  app.delete('/api/registrations/:id',student,safe((req,res)=>res.json(portal.dropCourse(req.user.rollNumber,Number(req.params.id)))));

  app.get('/api/admin/stats',admin,safe((req,res)=>res.json(portal.adminStats())));
  app.get('/api/admin/challans',admin,safe((req,res)=>res.json(portal.listChallans({page:req.query.page,size:req.query.size,status:req.query.status||'',q:req.query.q||''}))));
  app.patch('/api/admin/challans/:number/reject',admin,safe((req,res)=>res.json({challan:portal.rejectChallan(req.params.number,req.user.rollNumber)})));
  app.get('/api/admin/courses',admin,safe((req,res)=>res.json(portal.listCourses(req.user,{page:req.query.page,size:req.query.size,q:req.query.q||''}))));
  app.post('/api/admin/courses',admin,safe((req,res)=>res.status(201).json({course:portal.createCourse(req.body)})));
  app.patch('/api/admin/courses/:code',admin,safe((req,res)=>res.json({course:portal.updateCourse(req.params.code,req.body)})));
  app.get('/api/admin/students',admin,safe((req,res)=>res.json(portal.listStudents({page:req.query.page,size:req.query.size,q:req.query.q||''}))));
  app.get('/api/admin/registrations',admin,safe((req,res)=>res.json(portal.listRegistrations({courseCode:req.query.courseCode||'',page:req.query.page,size:req.query.size}))));
  app.get('/api/admin/windows',admin,safe((req,res)=>res.json({windows:portal.getWindows()})));
  app.patch('/api/admin/window',admin,safe((req,res)=>{
    const result=portal.updateWindow(Number(req.body.semester),!!req.body.isOpen);
    res.json({window:result,message:result.isOpen?'Registration window opened for a seven-day demo period.':'Registration window closed.'});
  }));
  app.get('/api/admin/exams',admin,safe((req,res)=>res.json({exams:portal.listAdminExams(),clashes:portal.dateSheetClashes()})));
  app.post('/api/admin/exams',staff,safe((req,res)=>res.status(201).json({exam:portal.createExam(req.body)})));
  app.patch('/api/admin/exams/:id',admin,safe((req,res)=>res.json({exam:portal.updateExam(Number(req.params.id),req.body)})));
  app.get('/api/admin/datesheet/clashes',admin,safe((req,res)=>res.json({clashes:portal.dateSheetClashes()})));
  app.patch('/api/admin/datesheet/publish',admin,safe((req,res)=>res.json(portal.publishDateSheet())));
  app.patch('/api/admin/results/publish',admin,safe((req,res)=>res.json(portal.publishResults(Number(req.body.examId)))));
  app.get('/api/admin/results/report',admin,safe((req,res)=>res.json(portal.resultReport(Number(req.query.examId)))));
  app.get('/api/admin/export/registrations.csv',admin,safe((req,res)=>{
    const csv=toCsv(portal.adminCsvRegistrations(req.query.courseCode||''));
    res.set('Content-Type','text/csv; charset=utf-8');res.set('Content-Disposition','attachment; filename="university-registrations.csv"');res.send(csv);
  }));
  app.get('/api/admin/export/results.csv',admin,safe((req,res)=>{
    const csv=toCsv(portal.adminCsvResults(Number(req.query.examId)));
    res.set('Content-Type','text/csv; charset=utf-8');res.set('Content-Disposition','attachment; filename="university-results.csv"');res.send(csv);
  }));

  app.get('/api/exams/available',student,safe((req,res)=>res.json({exams:portal.examSummaryForStudent(req.user.rollNumber)})));
  app.post('/api/exams/:id/start',student,safe((req,res)=>res.json({attempt:portal.startExam(Number(req.params.id),req.user.rollNumber)})));
  app.get('/api/exams/:id/attempt',student,safe((req,res)=>res.json({attempt:portal.getAttempt(Number(req.params.id),req.user.rollNumber)})));
  app.post('/api/exams/:id/answer',student,safe((req,res)=>res.json(portal.saveAnswer(Number(req.params.id),req.user.rollNumber,Number(req.body.questionId),req.body.selectedIndex))));
  app.post('/api/exams/:id/submit',student,safe((req,res)=>res.json({result:portal.submitExam(Number(req.params.id),req.user.rollNumber)})));
  app.get('/api/exams/datesheet/my',student,safe((req,res)=>res.json(portal.myDateSheet(req.user.rollNumber))));
  app.get('/api/results/my',student,safe((req,res)=>res.json(portal.myResults(req.user.rollNumber))));
  app.get('/api/results/cgpa',student,safe((req,res)=>res.json(portal.calculateCgpa(req.user.rollNumber))));
  app.get('/api/notifications/my',authenticate,safe((req,res)=>res.json({notifications:portal.notifications(req.user.rollNumber)})));
  app.patch('/api/notifications/read',authenticate,safe((req,res)=>res.json(portal.markNotificationsRead(req.user.rollNumber))));

  app.use(express.static(publicDir));
  return app;
}

module.exports = { createApp, toCsv };
