'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {openDatabase,seedDatabase}=require('../database');
const {createApp}=require('../app');
const {signToken}=require('../security');
const ROOT=path.join(__dirname,'..','..');

test('HTTP integration: login, role protection, dashboard, verification and exam security',async t=>{
  const db=openDatabase(':memory:');seedDatabase(db,path.join(ROOT,'data'));
  const app=createApp({db,publicDir:path.join(ROOT,'frontend')});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));db.close();});
  async function call(url,{method='GET',body,token}={}){
    const headers={};if(body!==undefined)headers['Content-Type']='application/json';if(token)headers.Authorization=`Bearer ${token}`;
    const response=await fetch(base+url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:response.headers.get('content-type')?.includes('application/json')?await response.json():await response.text()};
  }
  const login=await call('/api/auth/login',{method:'POST',body:{identifier:'FA24-BCS-001',password:'Student@123'}});
  assert.equal(login.status,200);assert.equal(login.data.user.role,'student');assert.ok(login.data.token);
  const studentToken=login.data.token;
  const dashboard=await call('/api/dashboard/student',{token:studentToken});assert.equal(dashboard.status,200);assert.equal(dashboard.data.student.name,'Ayesha Malik');
  const protectedAdmin=await call('/api/admin/stats',{token:studentToken});assert.equal(protectedAdmin.status,403);
  const unauthenticated=await call('/api/admin/stats');assert.equal(unauthenticated.status,401);
  const adminLogin=await call('/api/auth/login',{method:'POST',body:{identifier:'ADMIN-001',password:'Admin@123'}});
  assert.equal(adminLogin.status,200);const adminToken=adminLogin.data.token;
  const stats=await call('/api/admin/stats',{token:adminToken});assert.equal(stats.status,200);assert.equal(stats.data.students,200);
  const sample=db.prepare("SELECT challanNumber,verificationCode FROM challans WHERE status='paid' LIMIT 1").get();
  const verify=await call('/api/fees/verify',{method:'POST',body:sample});assert.equal(verify.status,200);assert.equal(verify.data.result,'GENUINE_PAID');
  const exams=await call('/api/exams/available',{token:studentToken});const quiz=exams.data.exams.find(e=>e.courseCode==='CSC361');assert.ok(quiz);
  const start=await call(`/api/exams/${quiz.id}/start`,{method:'POST',body:{},token:studentToken});assert.equal(start.status,200);
  assert.equal(start.data.attempt.questions.length,10);assert.equal(Object.hasOwn(start.data.attempt.questions[0],'correctIndex'),false);
  const html=await call('/');assert.equal(html.status,200);assert.match(html.data,/University Chaos/);
  const logout=await call('/api/auth/logout',{method:'POST',body:{},token:studentToken});assert.equal(logout.status,200);
  const afterLogout=await call('/api/dashboard/student',{token:studentToken});assert.equal(afterLogout.status,401);
});

test('HTTP concurrency: fifty independent users compete for five seats; exactly five seats are confirmed',async t=>{
  const db=openDatabase(':memory:');
  // Minimal isolated synthetic fixture: the production registration service and API route are used.
  db.prepare("INSERT INTO registration_windows(semester,opensAt,closesAt,isOpen) VALUES(6,?,?,1)")
    .run(new Date(Date.now()-60000).toISOString(),new Date(Date.now()+3600000).toISOString());
  db.prepare("INSERT INTO courses(code,title,creditHours,semester,department,totalSeats,enrolledCount) VALUES('LOAD500','Concurrency Load Test',3,6,'Computing',5,0)").run();
  const {hashPassword}=require('../security');
  for(let i=1;i<=50;i++){
    const roll=`LOAD-${String(i).padStart(3,'0')}`;
    db.prepare("INSERT INTO users(rollNumber,name,email,passwordHash,role,semester,department,program) VALUES(?,?,?,?,'student',6,'Computing','BCS')")
      .run(roll,`Load Student ${i}`,`${roll.toLowerCase()}@test.invalid`,hashPassword('Load@123'));
    db.prepare("INSERT INTO challans(challanNumber,rollNumber,term,amount,dueDate,status,paidAt,verificationCode) VALUES(?,?,'Spring 2027',50000,'2027-01-10','paid',?,?)")
      .run(`CH-${roll}`,roll,new Date().toISOString(),'ABCDEFGH');
  }
  const app=createApp({db});const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));db.close();});
  const requests=Array.from({length:50},(_,i)=>{
    const roll=`LOAD-${String(i+1).padStart(3,'0')}`;const jti=`integration-${i+1}`;const exp=Math.floor(Date.now()/1000)+3600;
    db.prepare('INSERT INTO sessions(jti,rollNumber,expiresAt) VALUES(?,?,?)').run(jti,roll,exp);
    const jwt=signToken({sub:roll,role:'student',jti},'CITE-2026-LOCAL-DEMO-SECRET-CHANGE-BEFORE-DEPLOYMENT',3600);
    return fetch(base+'/api/registrations',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},body:JSON.stringify({courseCode:'LOAD500'})})
      .then(async r=>({status:r.status,data:await r.json()}));
  });
  const results=await Promise.all(requests);
  const confirmed=results.filter(x=>x.status===201&&x.data.registration.status==='registered').length;
  const waitlisted=results.filter(x=>x.status===201&&x.data.registration.status==='waitlisted').length;
  assert.equal(confirmed,5);assert.equal(waitlisted,45);
  assert.equal(db.prepare("SELECT enrolledCount FROM courses WHERE code='LOAD500'").get().enrolledCount,5);
});
