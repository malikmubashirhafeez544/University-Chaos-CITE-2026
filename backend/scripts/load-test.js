'use strict';
const { openDatabase } = require('../database');
const { createApp } = require('../app');
const { signToken } = require('../security');
const SECRET='UniversityChaos-Isolated-Load-Test-Secret-Change-Me';

async function main(){
  const db=openDatabase(':memory:');
  db.prepare("INSERT INTO registration_windows(semester,opensAt,closesAt,isOpen) VALUES(6,?,?,1)")
    .run(new Date(Date.now()-60_000).toISOString(),new Date(Date.now()+60*60_000).toISOString());
  db.prepare("INSERT INTO courses(code,title,creditHours,semester,department,totalSeats,enrolledCount) VALUES('LOAD500','Isolated 5-seat concurrency test',3,6,'Computing',5,0)").run();
  const insertUser=db.prepare("INSERT INTO users(rollNumber,name,email,passwordHash,role,semester,department,program) VALUES(?,?,?,'test-only-hash','student',6,'Computer Science','BCS')");
  const insertFee=db.prepare("INSERT INTO challans(challanNumber,rollNumber,term,amount,dueDate,status,paidAt,verificationCode) VALUES(?,?,'Spring 2027',50000,'2027-01-10','paid',?,?)");
  const insertSession=db.prepare('INSERT INTO sessions(jti,rollNumber,expiresAt) VALUES(?,?,?)');
  const tokens=[];const expires=Math.floor(Date.now()/1000)+3600;
  for(let i=1;i<=50;i++){
    const roll=`LOAD-${String(i).padStart(3,'0')}`,jti=`load-session-${i}`;
    insertUser.run(roll,`Synthetic Load Student ${i}`,`${roll.toLowerCase()}@load-test.invalid`);
    insertFee.run(`CH-${roll}`,roll,new Date().toISOString(),'LOADCODE');
    insertSession.run(jti,roll,expires);
    tokens.push(signToken({sub:roll,role:'student',jti},SECRET,3600));
  }
  const app=createApp({db,jwtSecret:SECRET});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  try{
    const base=`http://127.0.0.1:${server.address().port}`;
    const responses=await Promise.all(tokens.map(token=>fetch(`${base}/api/registrations`,{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
      body:JSON.stringify({courseCode:'LOAD500'})
    }).then(async response=>({status:response.status,data:await response.json()}))));
    const confirmed=responses.filter(x=>x.status===201&&x.data.registration?.status==='registered').length;
    const waitlisted=responses.filter(x=>x.status===201&&x.data.registration?.status==='waitlisted').length;
    const capacity=db.prepare("SELECT totalSeats,enrolledCount FROM courses WHERE code='LOAD500'").get();
    console.log('UNIVERSITY CHAOS · REGISTRATION CONCURRENCY TEST');
    console.log('Concurrent requests:       50');
    console.log(`Course seat capacity:      ${capacity.totalSeats}`);
    console.log(`Confirmed registrations:   ${confirmed}`);
    console.log(`Waitlisted requests:       ${waitlisted}`);
    console.log(`Database enrolled count:   ${capacity.enrolledCount}`);
    if(confirmed!==5||capacity.enrolledCount!==5||waitlisted!==45||responses.some(x=>x.status!==201)){
      console.error('FAIL — registration capacity invariant was not satisfied.');process.exitCode=1;
    }else console.log('PASS — exactly 5 students received seats; 45 were safely waitlisted.');
  }finally{
    server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));db.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
