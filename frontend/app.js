'use strict';
const root=document.getElementById('app');
const svg={
  overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  book:'<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16M8 7h8M8 11h8"/>',
  courses:'<path d="M4 5h16M4 12h16M4 19h16"/><path d="M7 3v4M17 10v4M10 17v4"/>',
  fees:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  chart:'<path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 8v6M23 11h-6"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  verify:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  exam:'<path d="M8 3h8l4 4v14H4V3z"/><path d="M16 3v5h5M8 13h8M8 17h5"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"/>',
  logout:'<path d="M10 17l5-5-5-5M15 12H3M21 3v18"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  download:'<path d="M12 3v12m0 0 4-4m-4 4-4-4M4 19v2h16v-2"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  trend:'<path d="m3 17 6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  x:'<path d="m18 6-12 12M6 6l12 12"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 9a7 7 0 0 1 12-2l3 5M4 12l3 5a7 7 0 0 0 12-2"/>',
  shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/>',
  spark:'<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>'
};
const icon=(name,size=18)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${svg[name]||svg.overview}</svg>`;
const money=value=>`Rs. ${Number(value||0).toLocaleString('en-PK')}`;
const fmtDate=value=>value?new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—';
const fmtDateTime=value=>value?new Date(value).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initial=name=>String(name||'UC').split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
let token=sessionStorage.getItem('uc_token')||'';
let currentUser=null;
let currentRoute='overview';
let examTimer=null;
let activeExamId=null;
let activeExamExpires=null;
let coursePage=1;
let challanPage=1;
let adminStudentPage=1;
let examSearch='';

async function api(url,options={}){
  const headers={...(options.headers||{})};
  if(token)headers.Authorization=`Bearer ${token}`;
  if(options.body!==undefined){headers['Content-Type']='application/json';options.body=JSON.stringify(options.body);}
  const response=await fetch(url,{...options,headers});
  const type=response.headers.get('content-type')||'';
  const data=type.includes('application/json')?await response.json():await response.text();
  if(!response.ok){const e=new Error(data?.error||`Request failed (${response.status})`);e.status=response.status;e.details=data?.details;throw e;}
  return data;
}
function toast(message,type='success'){
  const box=document.createElement('div');box.className=`toast ${type}`;box.textContent=message;
  document.getElementById('toast-root').appendChild(box);setTimeout(()=>box.remove(),3400);
}
function pageHead(title,description,actions=''){
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div><div class="page-actions">${actions}</div></div>`;
}
function metric(label,value,note,ico,theme='blue'){
  return `<article class="card metric-card"><div class="metric-top"><span class="metric-label">${label}</span><span class="metric-icon" style="${theme==='green'?'background:#e8f7f0;color:#18845d':theme==='amber'?'background:#fff5e5;color:#a86b18':theme==='red'?'background:#fff0f1;color:#bf4651':''}">${icon(ico,18)}</span></div><div class="metric-value">${value}</div><div class="metric-note">${note||''}</div></article>`;
}
function badge(status){const s=String(status||'neutral').toLowerCase().replaceAll(' ','_');const label=String(status||'Pending').replaceAll('_',' ');return `<span class="status ${esc(s)}">${esc(label)}</span>`;}
function table(headers,rows,empty='No records found.'){
  if(!rows.length)return `<div class="empty-state"><div class="empty-icon">${icon('book',21)}</div><b>${empty}</b><p>When records become available, they will appear here.</p></div>`;
  return `<div class="data-table-wrap"><table class="data-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function panel(title,body,action=''){
  return `<section class="card"><div class="panel-head"><h2 class="section-title">${title}</h2>${action}</div><div class="panel-body">${body}</div></section>`;
}
function notice(message,type='info') {return `<div class="notice ${type}">${message}</div>`;}
function setToken(value){token=value;if(value)sessionStorage.setItem('uc_token',value);else sessionStorage.removeItem('uc_token');}
function setFormBusy(form,busy,label='Please wait…'){
  const button=form.querySelector('button[type="submit"]');
  if(!button)return;
  if(busy){
    if(!button.dataset.originalHtml)button.dataset.originalHtml=button.innerHTML;
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    button.innerHTML=`<span class="button-spinner" aria-hidden="true"></span><span>${esc(label)}</span>`;
  }else{
    button.disabled=false;
    button.removeAttribute('aria-busy');
    if(button.dataset.originalHtml){button.innerHTML=button.dataset.originalHtml;delete button.dataset.originalHtml;}
  }
}
function navigate(route){currentRoute=route;location.hash=route;renderCurrent();}
function routeName(){return (location.hash||'').replace(/^#/,'')|| (token?'overview':'login');}

function renderLogin(){
  root.innerHTML=`<div class="login-screen">
    <section class="login-brand">
      <div class="brand-top"><span class="brand-mark">UC</span><div><strong>UNIVERSITY CHAOS</strong><small>Campus operations platform</small></div></div>
      <div class="login-hero"><span class="eyebrow"><i class="eyebrow-dot"></i> CITE 2026 • SMART CAMPUS</span>
        <h1>Campus life,<br/><span>without the chaos.</span></h1>
        <p>A single secure portal for fee verification, fair course registration and transparent academic progress. Built for students. Trusted by administration.</p>
        <div class="hero-stats"><div class="hero-stat"><b>200+</b><span>Student accounts</span></div><div class="hero-stat"><b>24</b><span>Active courses</span></div><div class="hero-stat"><b>100%</b><span>Digital workflow</span></div></div>
      </div>
      <div class="login-foot">A CITE 2026 Web Development Competition entry · Synthetic demonstration data only</div>
    </section>
    <section class="login-form-wrap"><form class="login-form" id="login-form">
      <div class="form-kicker">Welcome back</div><h2>Sign in to your portal</h2><p class="sub">Use your university roll number or registered email.</p>
      <div class="field"><label for="identifier">Roll number or email</label><input id="identifier" name="identifier" autocomplete="username" placeholder="e.g. FA24-BCS-001" required /></div>
      <div class="field"><label for="password">Password</label><div class="password-wrap"><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required /><button type="button" class="password-toggle" data-action="toggle-password" aria-label="Show password" aria-pressed="false">${icon('eye',17)}</button></div></div>
      <div class="login-meta"><span>Secure role-based access</span><span>12-hour session</span></div>
      <button class="btn btn-primary btn-block" type="submit">Sign in ${icon('chevron',15)}</button>
      <div class="demo-box"><div class="demo-box-head">QUICK DEMO ACCESS · SELECT AN ACCOUNT</div>
        <div class="demo-account"><span><b>Admin</b> · Full management</span><button type="button" data-fill="ADMIN-001">Use account</button></div>
        <div class="demo-account"><span><b>Student</b> · Ayesha Malik</span><button type="button" data-fill="FA24-BCS-001">Use account</button></div>
        <div class="demo-account"><span><b>Unpaid student</b> · Sana Iqbal</span><button type="button" data-fill="FA24-BCS-003">Use account</button></div>
      </div>
      <div class="public-link">Need to check a fee slip? <button type="button" data-route="verify">Verify a challan</button></div>
    </form></section></div>`;
}
function renderPublicVerify(){
  root.innerHTML=`<div style="min-height:100vh;padding:28px;background:linear-gradient(135deg,#f1f5fc,#fff);display:grid;place-items:center"><div style="width:min(620px,100%)">
    <div class="brand-top" style="margin-bottom:30px"><span class="brand-mark">UC</span><div><strong>UNIVERSITY CHAOS</strong><small>Public verification service</small></div></div>
    <section class="card card-pad"><span class="form-kicker" style="color:var(--blue);font-size:11px;font-weight:800;letter-spacing:1.4px">FRAUD PREVENTION</span><h1 style="font:800 26px var(--display);margin:7px 0">Verify a fee challan</h1><p class="muted" style="font-size:12px;margin:0 0 22px">Check the university record using the challan number and its unique verification code.</p>
      <form id="verify-form"><div class="field"><label for="verify-challan-number">Challan number</label><input id="verify-challan-number" name="challanNumber" placeholder="CH-2027S-00001" autocomplete="off" required /></div><div class="field"><label for="verify-code">Verification code</label><input id="verify-code" name="verificationCode" placeholder="8-character code" minlength="8" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" required /></div><button class="btn btn-primary btn-block" type="submit">${icon('shield',16)} Verify challan</button></form><div id="verify-output" role="status" aria-live="polite"></div>
      <div style="margin-top:20px;text-align:center"><button class="btn btn-light" data-route="login" type="button">Back to sign in</button></div>
    </section><p class="muted small" style="text-align:center;margin-top:16px">Only synthetic demonstration records are used in this portal.</p>
  </div></div>`;
}
const studentNav=[['MAIN',['overview','Overview','overview'],['register','Course registration','courses'],['my-courses','My courses','book'],['exams','Online exams','exam'],['datesheet','Date sheet','calendar'],['results','Results & CGPA','chart']],['FINANCE',['fees','Fee & challan','fees'],['verify','Verify challan','verify']]];
const adminNav=[['WORKSPACE',['overview','Overview','overview'],['admin-courses','Manage courses','courses'],['admin-fees','Challan management','fees'],['admin-registration','Registration & reports','chart'],['admin-students','Student directory','users'],['admin-exams','Exams & date sheet','calendar'],['admin-results','Results & exports','download']],['PUBLIC',['verify','Verify challan','verify']]];
function navHtml(){
  const groups=currentUser.role==='admin'?adminNav:studentNav;
  return groups.map(([group,...items])=>`<div class="nav-section">${group}</div><div class="nav-list">${items.map(([route,label,ico])=>`<button class="nav-item ${currentRoute===route?'active':''}" data-route="${route}">${icon(ico,17)}<span>${label}</span></button>`).join('')}</div>`).join('');
}
function renderShell(){
  const name=esc(currentUser.name), role=currentUser.role==='admin'?'Administrator':currentUser.role==='teacher'?'Teacher':'Student';
  const titles={'overview':'Overview','register':'Course registration','my-courses':'My courses','fees':'Fee & challan','verify':'Verify challan','exams':'Online exams','datesheet':'Examination date sheet','results':'Results & CGPA','admin-courses':'Manage courses','admin-fees':'Challan management','admin-registration':'Registration & reports','admin-students':'Student directory','admin-exams':'Exams & date sheet','admin-results':'Results & exports'};
  root.innerHTML=`<div class="mobile-overlay" id="mobile-overlay"></div><div class="app-shell">
    <aside class="sidebar" id="sidebar"><div class="sidebar-brand"><span class="brand-mark">UC</span><div><strong>UNIVERSITY CHAOS</strong><small>Campus portal · 2027</small></div></div>
      ${navHtml()}<div class="sidebar-spacer"></div><div class="sidebar-help"><b>Need a hand?</b><p>For account or fee issues, contact the campus administration office.</p></div>
      <div class="sidebar-profile"><span class="avatar">${initial(name)}</span><div><b>${name}</b><small>${role} · ${esc(currentUser.rollNumber)}</small></div></div>
    </aside>
    <section class="main-shell"><header class="topbar"><div class="topbar-left"><button class="icon-button mobile-menu" data-action="menu" aria-label="Open menu">${icon('menu')}</button><div class="breadcrumb">Campus portal <span style="color:#bac4d1;margin:0 7px">/</span> <b>${titles[currentRoute]||'Overview'}</b></div></div>
      <div class="topbar-right"><button class="icon-button" data-route="overview" aria-label="Home">${icon('overview')}</button><button class="icon-button" data-action="notifications" aria-label="Notifications">${icon('bell')}<i class="notification-dot"></i></button><div class="top-user"><span class="avatar">${initial(name)}</span><div class="user-meta"><b>${name}</b><small>${role}</small></div></div><button class="icon-button" data-action="logout" title="Sign out">${icon('logout')}</button></div></header>
      <main class="page-content" id="page-content"><div class="card card-pad"><div class="skeleton" style="width:40%;margin-bottom:13px"></div><div class="skeleton" style="width:75%"></div></div></main>
    </section></div>`;
}

async function renderCurrent(){
  currentRoute=routeName();
  if(!token){if(currentRoute==='verify')return renderPublicVerify();return renderLogin();}
  if(!currentUser){try{const me=await api('/api/auth/me');currentUser=me.user;}catch{setToken('');currentUser=null;return renderLogin();}}
  const isAdmin=currentUser.role==='admin';
  const studentRoutes=['register','my-courses','fees','exams','datesheet','results'];
  const adminRoutes=['admin-courses','admin-fees','admin-registration','admin-students','admin-exams','admin-results'];
  if((isAdmin&&studentRoutes.includes(currentRoute))||(!isAdmin&&adminRoutes.includes(currentRoute))){currentRoute='overview';location.hash='overview';}
  if(currentRoute==='login'||!currentRoute)currentRoute='overview';
  renderShell();
  try{await renderPage(currentRoute);}catch(e){const p=document.getElementById('page-content');if(p)p.innerHTML=`${pageHead('Unable to load this page','The portal returned an error while loading this section.')} ${notice(esc(e.message),'error')}<button class="btn btn-light" data-action="refresh">Retry</button>`;}
}

async function renderPage(route){
  const p=document.getElementById('page-content');if(!p)return;
  if(route==='overview')return currentUser.role==='admin'?renderAdminOverview(p):renderStudentOverview(p);
  if(route==='fees')return renderFees(p);
  if(route==='register')return renderCourseRegistration(p);
  if(route==='my-courses')return renderMyCourses(p);
  if(route==='verify')return renderVerifyPage(p);
  if(route==='datesheet')return renderDateSheet(p);
  if(route==='exams')return renderExams(p);
  if(route==='results')return renderResults(p);
  if(route==='admin-courses')return renderAdminCourses(p);
  if(route==='admin-fees')return renderAdminFees(p);
  if(route==='admin-registration')return renderAdminRegistration(p);
  if(route==='admin-students')return renderAdminStudents(p);
  if(route==='admin-exams')return renderAdminExams(p);
  if(route==='admin-results')return renderAdminResults(p);
  p.innerHTML=pageHead('Page not found','Choose a section from the navigation.');
}

async function renderStudentOverview(p){
  const [d,notifications,exams]=await Promise.all([api('/api/dashboard/student'),api('/api/notifications/my'),api('/api/exams/available')]);
  const fee=d.challan;
  const courseList=d.registered.slice(0,4).map(r=>`<div class="list-row"><span class="course-symbol">${esc(r.code.slice(0,3))}</span><div class="list-main"><b>${esc(r.title)}</b><small>${esc(r.code)} · ${r.creditHours} credit hours</small></div><div class="list-side">${badge('registered')}</div></div>`).join('');
  const slot=d.slot?`${fmtDateTime(d.slot.slotStart)} – ${new Date(d.slot.slotEnd).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'Not assigned';
  p.innerHTML=`${pageHead('Student overview','Your academic and financial activity at a glance.',`<button class="btn btn-outline" data-route="fees">View fee details</button><button class="btn btn-primary" data-route="register">Register courses ${icon('chevron',14)}</button>`)}
    <section class="welcome-panel"><div><h2>Good day, ${esc(d.student.name.split(' ')[0])}.</h2><p>${esc(d.student.program||d.student.department)} · Semester ${d.student.semester} · ${esc(d.student.rollNumber)}</p></div><div class="welcome-side"><b>${d.creditHours}/18</b><span>Registered credit hours</span></div></section>
    <div class="grid grid-4" style="margin-bottom:17px">${metric('Current semester fee',fee.status==='paid'?'Paid':fee.status==='generated'?'Unpaid':'Rejected',fee.status==='paid'?'Payment verified':`Due ${fmtDate(fee.dueDate)}`,'fees',fee.status==='paid'?'green':'amber')}${metric('Registered courses',d.registered.length,'Active course enrolments','book')}${metric('Semester credit hours',d.creditHours,'Maximum allowed: 18','chart')}${metric('Current CGPA',d.cgpa.toFixed(2),'Weighted across published results','trend','green')}</div>
    <div class="grid grid-2" style="margin-bottom:17px">${panel('My registered courses',courseList||`<div class="empty-state"><div class="empty-icon">${icon('book')}</div><b>No courses registered yet</b><p>Open course registration to browse your semester offering.</p></div>`,`<button class="text-link" data-route="my-courses">View all</button>`)}
    ${panel('Semester essentials',`<div class="list-row"><span class="metric-icon">${icon('calendar')}</span><div class="list-main"><b>Registration window</b><small>${d.window?.isOpen?'Marked open':'Currently closed'} · Semester ${d.student.semester}</small></div>${badge(d.window?.isOpen?'upcoming':'neutral')}</div><div class="list-row"><span class="metric-icon">${icon('clock')}</span><div class="list-main"><b>Assigned registration slot</b><small>${slot}</small></div></div><div class="list-row"><span class="metric-icon">${icon('exam')}</span><div class="list-main"><b>Online exams</b><small>${exams.exams.length} exam(s) available for your semester</small></div><button class="text-link" data-route="exams">Open</button></div><div class="list-row"><span class="metric-icon">${icon('bell')}</span><div class="list-main"><b>Notifications</b><small>${notifications.notifications.length} recent notification(s)</small></div></div>`)}
    </div>
    ${d.waitlisted.length?notice(`You are waitlisted in ${d.waitlisted.length} course(s). Your position is preserved and a seat will be assigned automatically when one becomes available.`,'warning'):''}`;
}
async function renderAdminOverview(p){
  const [s,w,c]=await Promise.all([api('/api/admin/stats'),api('/api/admin/windows'),api('/api/admin/courses?page=1&size=8')]);
  const totalFees=s.fees.paid+s.fees.unpaid+s.fees.rejected;const paidPct=totalFees?Math.round(s.fees.paid/totalFees*100):0;
  p.innerHTML=`${pageHead('Administration overview','Live snapshot of registration, collections and academic operations.',`<button class="btn btn-outline" data-route="admin-registration">Registration control</button><button class="btn btn-primary" data-route="admin-exams">Manage exams</button>`)}
    <section class="welcome-panel"><div><h2>Campus operations at a glance</h2><p>Spring 2027 · Smart registration and fee management</p></div><div class="welcome-side"><b>${s.students.toLocaleString()}</b><span>Student accounts</span></div></section>
    <div class="grid grid-4" style="margin-bottom:17px">${metric('Total students',s.students,'Active synthetic accounts','users')}${metric('Paid challans',s.fees.paid,`${paidPct}% of all challans`,'fees','green')}${metric('Pending payments',s.fees.unpaid,'Require student action','clock','amber')}${metric('Nearly full courses',s.nearlyFull,'At least 80% occupied','chart','red')}</div>
    <div class="grid grid-2" style="margin-bottom:17px">${panel('Fee collection status',`<div style="display:flex;justify-content:space-between;align-items:end;margin-bottom:8px"><div><div style="font:800 26px var(--display)">${paidPct}%</div><div class="muted small">Paid challans</div></div><div class="muted small">${s.fees.paid} / ${totalFees}</div></div><div class="progress" style="height:10px"><span style="width:${paidPct}%"></span></div><div style="display:flex;gap:16px;margin-top:15px;font-size:11px"><span style="color:var(--green)">● Paid ${s.fees.paid}</span><span style="color:var(--amber)">● Unpaid ${s.fees.unpaid}</span><span style="color:var(--red)">● Rejected ${s.fees.rejected}</span></div>`,`<button class="text-link" data-route="admin-fees">Open fee desk</button>`)}
    ${panel('Registration windows',w.windows.map(x=>`<div class="list-row"><span class="course-symbol">S${x.semester}</span><div class="list-main"><b>Semester ${x.semester}</b><small>${fmtDate(x.opensAt)} – ${fmtDate(x.closesAt)}</small></div>${badge(x.isOpen?'upcoming':'neutral')}</div>`).join(''),`<button class="text-link" data-route="admin-registration">Configure</button>`)}</div>
    ${panel('Course occupancy',c.rows.map(x=>`<div class="bar-row"><label>${esc(x.code)}</label><div class="bar-track"><span style="width:${Math.min(100,x.totalSeats?x.enrolledCount/x.totalSeats*100:0)}%"></span></div><b>${x.enrolledCount}/${x.totalSeats}</b></div>`).join(''),`<button class="text-link" data-route="admin-courses">Manage courses</button>`)}
    <div class="grid grid-3" style="margin-top:17px">${metric('Active registrations',s.activeRegistrations,'Confirmed course seats','book')}${metric('Waitlisted students',s.waitlisted,'Queued for available seats','clock','amber')}${metric('Total courses',s.courses,'Across four semesters','courses')}</div>`;
}
async function renderFees(p){
  const {challan}=await api('/api/fees/my-challan');
  const isPaid=challan.status==='paid';
  p.innerHTML=`${pageHead('Fee & challan','View your semester dues and complete the simulated payment flow.',`<button class="btn btn-outline" data-route="verify">Verify a challan</button>`)}
    <div class="grid grid-2"><section class="card card-pad"><div style="display:flex;justify-content:space-between;align-items:start"><div><span class="form-kicker" style="font-size:10px;color:var(--blue);font-weight:800;letter-spacing:1px">SPRING 2027 · TUITION FEE</span><h2 style="font:800 22px var(--display);margin:7px 0">${money(challan.amount)}</h2><p class="muted small">Current semester fee challan</p></div>${badge(challan.status)}</div><div style="border-top:1px solid var(--line);margin:18px 0 15px"></div>
      <div class="grid grid-2"><div><div class="muted small">Challan number</div><b class="mono" style="font-size:12px">${esc(challan.challanNumber)}</b></div><div><div class="muted small">Due date</div><b>${fmtDate(challan.dueDate)}</b></div><div><div class="muted small">Fee term</div><b>${esc(challan.term)}</b></div><div><div class="muted small">Payment date</div><b>${fmtDate(challan.paidAt)}</b></div></div>
      ${isPaid?`<div class="notice success" style="margin-top:18px">Payment verified. Your account is eligible for course registration and examination access.</div><div style="background:#f6fbf8;border:1px dashed #b8ddc9;border-radius:11px;padding:12px;margin-top:12px"><div class="muted small">UNIQUE VERIFICATION CODE</div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px"><b class="mono" style="font-size:20px;letter-spacing:3px">${esc(challan.verificationCode)}</b><button class="btn btn-light btn-sm" data-copy="${esc(challan.verificationCode)}">Copy code</button></div></div>`:
      `<div class="notice warning" style="margin-top:18px">Your fee is not marked as paid. Course registration and online exam entry remain blocked until payment is completed.</div><button class="btn btn-primary btn-block" style="margin-top:14px" data-action="pay" data-number="${esc(challan.challanNumber)}">Confirm simulated payment · ${money(challan.amount)}</button><p class="muted small" style="margin-top:10px">Demo only: no real bank or payment gateway is connected.</p>`}</section>
      <section class="card card-pad"><h2 class="section-title">Payment & verification</h2><div class="list-row"><span class="metric-icon">${icon('shield')}</span><div class="list-main"><b>Unique challan identity</b><small>Each challan has a non-reusable reference number.</small></div></div><div class="list-row"><span class="metric-icon">${icon('check')}</span><div class="list-main"><b>Duplicate payment protection</b><small>Paid challans cannot be paid a second time.</small></div></div><div class="list-row"><span class="metric-icon">${icon('verify')}</span><div class="list-main"><b>Fraud-resistant verification</b><small>Paid challans receive a unique verification code.</small></div></div><div class="list-row"><span class="metric-icon">${icon('clock')}</span><div class="list-main"><b>Instant account update</b><small>Payment status is saved directly in the SQLite database.</small></div></div></section></div>`;
}
async function renderCourseRegistration(p){
  const [courseData,regs,dash]=await Promise.all([api(`/api/courses?page=${coursePage}&size=10&q=${encodeURIComponent(examSearch)}`),api('/api/registrations/my'),api('/api/dashboard/student')]);
  const regMap=new Map(regs.registrations.map(r=>[r.code,r]));
  const cards=courseData.rows.map(c=>{
    const r=regMap.get(c.code);const full=c.remainingSeats<=0;const pct=c.totalSeats?Math.min(100,c.enrolledCount/c.totalSeats*100):100;
    const action=r?badge(r.status):`<button class="btn ${full?'btn-light':'btn-primary'} btn-sm" data-action="register" data-course="${esc(c.code)}">${full?'Join waitlist':'Register'}</button>`;
    return `<article class="course-card"><div class="course-card-top"><div><div class="course-code">${esc(c.code)}</div><h3>${esc(c.title)}</h3></div>${action}</div><div class="course-meta"><span>${c.creditHours} credit hours</span><span>Semester ${c.semester}</span><span>${esc(c.department)}</span></div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><span class="seat-text">Seat availability</span><b style="font-size:11px">${c.remainingSeats} / ${c.totalSeats} free</b></div><div class="progress"><span style="width:${pct}%"></span></div><div class="course-card-foot"><span class="seat-text">${r?`You are ${r.status}`:full?'Course currently full':'Limited seats are reserved fairly'}</span>${r?'':`<span class="seat-text">${c.enrolledCount} enrolled</span>`}</div></article>`;
  }).join('');
  const w=dash.window;const windowMessage=w?.isOpen?'Window flag is open. The server also checks the configured date range.':'Registration window is currently closed.';
  p.innerHTML=`${pageHead('Course registration','Browse your semester courses and reserve an available seat.',`<button class="btn btn-outline" data-route="my-courses">My courses</button>`)}
    ${!dash.challan||dash.challan.status!=='paid'?notice('Your semester fee is not paid. Registration requests will be blocked by the server until payment is verified.','warning'):''}
    ${notice(`${windowMessage} Admin can open or close this window from Registration & reports.`,'info')}
    <div class="card"><div class="panel-head"><div><h2 class="section-title">Semester ${currentUser.semester} course catalogue</h2><span class="muted small">${courseData.total} courses · Maximum 18 credit hours</span></div><div class="table-tools"><input class="search-input" id="course-search" placeholder="Search course code or title…" value="${esc(examSearch)}" /><button class="btn btn-light btn-sm" data-action="search-courses">Search</button></div></div><div class="panel-body"><div class="course-grid">${cards||'<div class="empty-state">No courses match your search.</div>'}</div></div><div class="pagination"><span>Showing ${courseData.rows.length} of ${courseData.total} courses</span><div class="pagination-actions"><button class="btn btn-outline btn-sm" data-action="course-page" data-page="${coursePage-1}" ${coursePage<=1?'disabled':''}>Previous</button><button class="btn btn-outline btn-sm" data-action="course-page" data-page="${coursePage+1}" ${coursePage>=courseData.totalPages?'disabled':''}>Next</button></div></div></div>`;
}
async function renderMyCourses(p){
  const [regs,dash]=await Promise.all([api('/api/registrations/my'),api('/api/dashboard/student')]);
  const rows=regs.registrations.map(r=>`<tr><td><b>${esc(r.code)}</b><br/><span class="muted small">${esc(r.title)}</span></td><td>${r.creditHours}</td><td>${badge(r.status)}</td><td>${r.remainingSeats} remaining</td><td>${r.status==='registered'?`<button class="btn btn-danger btn-sm" data-action="drop" data-id="${r.id}">Drop course</button>`:'<span class="muted small">In queue</span>'}</td></tr>`);
  p.innerHTML=`${pageHead('My courses','Your confirmed course seats and waitlist positions.',`<button class="btn btn-primary" data-route="register">Browse courses</button>`)}
    <div class="grid grid-3" style="margin-bottom:17px">${metric('Registered courses',regs.registrations.filter(x=>x.status==='registered').length,'Confirmed seats','book')}${metric('Credit hours',dash.creditHours,'Maximum 18','chart')}${metric('Waitlisted',regs.registrations.filter(x=>x.status==='waitlisted').length,'Automatic promotion enabled','clock','amber')}</div>
    <section class="card"><div class="panel-head"><h2 class="section-title">Current semester registrations</h2><span class="muted small">${regs.registrations.length} active record(s)</span></div>${table(['Course','Credits','Status','Seats','Action'],rows,'You have not registered for a course yet.')}</section>`;
}
async function renderVerifyPage(p){
  p.innerHTML=`${pageHead('Verify a challan','Public verification helps identify altered, unpaid or fake fee slips.')}
    <div class="grid grid-2"><section class="card card-pad"><h2 class="section-title" style="margin-bottom:6px">Verification lookup</h2><p class="muted small" style="margin:0 0 18px">Enter the exact number and the 8-character code printed on the paid challan.</p><form id="verify-form"><div class="field"><label>Challan number</label><input name="challanNumber" placeholder="CH-2027S-00001" required /></div><div class="field"><label>Verification code</label><input name="verificationCode" placeholder="e.g. ABCD2345" /></div><button class="btn btn-primary btn-block" type="submit">${icon('shield')} Verify record</button></form><div id="verify-output"></div></section>
    <section class="card card-pad"><h2 class="section-title">How verification works</h2><div class="list-row"><span class="metric-icon">1</span><div class="list-main"><b>Find the record</b><small>Challan number is matched against the official fee register.</small></div></div><div class="list-row"><span class="metric-icon">2</span><div class="list-main"><b>Check payment state</b><small>Generated, paid and rejected records produce different outcomes.</small></div></div><div class="list-row"><span class="metric-icon">3</span><div class="list-main"><b>Validate the code</b><small>Paid records require the unique verification code.</small></div></div><div class="notice info" style="margin-top:12px">The service never trusts a screenshot or a student-edited challan document. It checks the database record.</div></section></div>`;
}
async function renderDateSheet(p){
  const d=await api('/api/exams/datesheet/my');
  let rows=d.rows.map(x=>`<tr><td><b>${fmtDate(x.date)}</b><br/><span class="muted small">${esc(x.startTime)}</span></td><td><b>${esc(x.courseCode)}</b><br/><span class="muted small">${esc(x.courseTitle)}</span></td><td>${x.durationMinutes} min</td><td>${esc(x.room||'TBA')}</td><td>${badge(x.status)}</td></tr>`);
  const body=!d.feePaid?notice('Exam entry blocked: fee unpaid. Please clear your fee challan to access examination arrangements.','error'):!d.rows.length?`<div class="empty-state"><div class="empty-icon">${icon('calendar')}</div><b>Date sheet is not published yet</b><p>Your personalized exam dates will appear after the administration publishes the clash-free date sheet.</p></div>`:table(['Date & time','Course','Duration','Room','Status'],rows);
  p.innerHTML=`${pageHead('Examination date sheet','Personalized schedule generated only from your registered courses.',`<button class="btn btn-outline" data-action="print">${icon('download',15)} Print date sheet</button>`)}${body}`;
}
async function renderExams(p){
  const d=await api('/api/exams/available');
  const cards=d.exams.map(e=>{
    const status=e.attemptStatus||(!e.isRegistered?'not_registered':!e.feePaid?'blocked_fee_unpaid':Date.now()<new Date(e.opensAt).getTime()?'upcoming':Date.now()>new Date(e.closesAt).getTime()?'closed':'ready');
    let action='';
    if(e.attemptStatus==='in_progress')action=`<button class="btn btn-primary btn-sm" data-action="exam-resume" data-id="${e.id}">Resume attempt</button>`;
    else if(e.attemptStatus)action=badge(e.attemptStatus);
    else if(e.canStart)action=`<button class="btn btn-primary btn-sm" data-action="exam-start" data-id="${e.id}">Take exam ${icon('chevron',13)}</button>`;
    else action=`<button class="btn btn-light btn-sm" disabled>${!e.isRegistered?'Not registered':!e.feePaid?'Fee unpaid':Date.now()<new Date(e.opensAt).getTime()?'Opens later':Date.now()>new Date(e.closesAt).getTime()?'Window closed':'Unavailable'}</button>`;
    return `<article class="course-card"><div class="course-card-top"><div><div class="course-code">${esc(e.courseCode)} · ONLINE MCQ</div><h3>${esc(e.title)}</h3></div>${badge(status==='ready'?'upcoming':status)}</div><div class="course-meta"><span>${e.questionCount} questions</span><span>${e.durationMinutes} minutes</span><span>${e.totalMarks} marks</span></div><div class="course-card-foot"><span class="seat-text">Closes ${fmtDateTime(e.closesAt)}</span>${action}</div>${e.score!=null?`<div class="notice success" style="margin-top:12px">Submitted score: ${e.score} / ${e.totalMarks}</div>`:''}</article>`;
  }).join('');
  p.innerHTML=`${pageHead('Online examinations','Timed MCQ assessments with server-side answer saving and automatic grading.')}
    ${notice('Your exam timer is controlled by the server. Answers are saved as you go, and answer keys are never sent to your browser.','info')}
    <div class="course-grid">${cards||'<div class="empty-state"><b>No MCQ exams listed</b><p>Exams will appear here for courses in your semester.</p></div>'}</div>`;
}
async function renderResults(p){
  const [r,c]=await Promise.all([api('/api/results/my'),api('/api/results/cgpa')]);
  const all=[...r.history,...r.current].sort((a,b)=>a.semester-b.semester||a.courseCode.localeCompare(b.courseCode));
  const rows=all.map(x=>`<tr><td>${x.semester}</td><td><b>${esc(x.courseCode)}</b>${x.title?`<br/><span class="muted small">${esc(x.title)}</span>`:''}</td><td>${x.marks} / ${x.totalMarks}</td><td>${(x.marks/x.totalMarks*100).toFixed(1)}%</td><td><b>${esc(x.grade)}</b></td><td>${Number(x.gradePoints).toFixed(2)}</td></tr>`);
  const scale=c.gradingScale.map(g=>`<tr><td>${g.minMarks}% and above</td><td><b>${g.grade}</b></td><td>${Number(g.gradePoints).toFixed(2)}</td></tr>`);
  p.innerHTML=`${pageHead('Results & CGPA','Published academic records and credit-weighted grade point calculations.')}
    <div class="grid grid-3" style="margin-bottom:17px">${metric('Overall CGPA',c.cgpa.toFixed(2),'Calculated from published results','chart','green')}${metric('Completed credit hours',c.totalCreditHours,'Weighted CGPA basis','book')}${metric('Published result entries',all.length,'Historical + current exam records','exam')}</div>
    <div class="grid grid-2" style="margin-bottom:17px"><section class="card"><div class="panel-head"><h2 class="section-title">Semester progression</h2></div><div class="panel-body">${c.semesters.map(s=>`<div class="list-row"><div class="list-main"><b>Semester ${s.semester}</b><small>${s.courses} result entries · ${s.creditHours} credits</small></div><div class="list-side"><b>${s.gpa.toFixed(2)} GPA</b><small>${s.cgpa.toFixed(2)} cumulative</small></div></div>`).join('')||'<div class="empty-state">No published GPA data.</div>'}</div></section>
    <section class="card"><div class="panel-head"><h2 class="section-title">Grading scale</h2></div>${table(['Minimum marks','Grade','Grade points'],scale)}</section></div>
    <section class="card"><div class="panel-head"><h2 class="section-title">Published marks</h2><span class="muted small">Results are visible only after publication</span></div>${table(['Semester','Course','Marks','Percentage','Grade','Grade points'],rows,'No results have been published for your account.')}</section>`;
}

async function renderAdminCourses(p){
  const d=await api('/api/admin/courses?page=1&size=100');
  const rows=d.rows.map(c=>`<tr><td><b>${esc(c.code)}</b></td><td>${esc(c.title)}</td><td>${c.semester}</td><td><input aria-label="Credit hours ${esc(c.code)}" id="credits-${esc(c.code)}" class="search-input" type="number" min="1" max="6" value="${c.creditHours}" style="width:60px;min-width:60px;padding:6px" /></td><td><input aria-label="Seat count ${esc(c.code)}" id="seats-${esc(c.code)}" class="search-input" type="number" min="${c.enrolledCount}" value="${c.totalSeats}" style="width:78px;min-width:78px;padding:6px" /></td><td>${c.enrolledCount} / ${c.totalSeats}</td><td><button class="btn btn-light btn-sm" data-action="save-seats" data-code="${esc(c.code)}" data-enrolled="${c.enrolledCount}">Save seats</button></td></tr>`);
  p.innerHTML=`${pageHead('Manage courses','Maintain course offerings, credit hours and capacity limits.')}
    <section class="card" style="margin-bottom:17px"><div class="panel-head"><h2 class="section-title">Create a course</h2></div><div class="panel-body"><form id="new-course-form" class="form-inline"><div class="field compact"><label>Course code</label><input name="code" placeholder="CSC490" required /></div><div class="field"><label>Course title</label><input name="title" placeholder="Advanced Web Systems" required /></div><div class="field compact"><label>Semester</label><select name="semester"><option>2</option><option>4</option><option selected>6</option><option>8</option></select></div><div class="field compact"><label>Credit hours</label><input name="creditHours" type="number" min="1" max="6" value="3" required /></div><div class="field compact"><label>Total seats</label><input name="totalSeats" type="number" min="1" value="30" required /></div><button class="btn btn-primary" type="submit">${icon('plus',15)} Add course</button></form></div></section>
    <section class="card"><div class="panel-head"><h2 class="section-title">Course catalogue</h2><span class="muted small">${d.total} courses</span></div>${table(['Code','Course title','Semester','Credits','Capacity','Enrolled','Action'],rows)}</section>`;
}
async function renderAdminFees(p){
  const d=await api(`/api/admin/challans?page=${challanPage}&size=15&q=${encodeURIComponent(examSearch)}&status=${encodeURIComponent(window._challanFilter||'')}`);
  const rows=d.rows.map(c=>`<tr><td><b class="mono">${esc(c.challanNumber)}</b></td><td><b>${esc(c.name)}</b><br/><span class="muted small">${esc(c.rollNumber)}</span></td><td>${money(c.amount)}</td><td>${fmtDate(c.dueDate)}</td><td>${badge(c.status)}</td><td>${c.status==='generated'?`<button class="btn btn-danger btn-sm" data-action="reject-challan" data-number="${esc(c.challanNumber)}">Reject</button>`:'—'}</td></tr>`);
  p.innerHTML=`${pageHead('Challan management','Search payment records, review status and reject suspicious unpaid challans.')}
    <section class="card"><div class="panel-head"><h2 class="section-title">Fee register</h2><div class="table-tools"><input id="challan-search" class="search-input" value="${esc(examSearch)}" placeholder="Challan, roll number or name"/><button class="btn btn-light btn-sm" data-action="search-challans">Search</button><select id="challan-filter" class="select-input"><option value="">All statuses</option><option value="paid">Paid</option><option value="generated">Unpaid</option><option value="rejected">Rejected</option></select></div></div>${table(['Challan number','Student','Amount','Due date','Status','Action'],rows)}<div class="pagination"><span>${d.total} matching challans · page ${d.page} of ${d.totalPages||1}</span><div class="pagination-actions"><button class="btn btn-outline btn-sm" data-action="challan-page" data-page="${challanPage-1}" ${challanPage<=1?'disabled':''}>Previous</button><button class="btn btn-outline btn-sm" data-action="challan-page" data-page="${challanPage+1}" ${challanPage>=d.totalPages?'disabled':''}>Next</button></div></div></section>`;
  document.getElementById('challan-filter').value=window._challanFilter||'';
}
async function renderAdminRegistration(p){
  const [windows,regs]=await Promise.all([api('/api/admin/windows'),api('/api/admin/registrations?page=1&size=30')]);
  const controls=windows.windows.map(w=>`<div class="list-row"><span class="course-symbol">S${w.semester}</span><div class="list-main"><b>Semester ${w.semester}</b><small>${fmtDate(w.opensAt)} – ${fmtDate(w.closesAt)}</small></div>${badge(w.isOpen?'upcoming':'neutral')}<button class="btn ${w.isOpen?'btn-danger':'btn-primary'} btn-sm" data-action="toggle-window" data-semester="${w.semester}" data-open="${w.isOpen?0:1}">${w.isOpen?'Close':'Open'} window</button></div>`).join('');
  const rows=regs.rows.map(r=>`<tr><td>${esc(r.rollNumber)}</td><td>${esc(r.name)}</td><td><b>${esc(r.courseCode)}</b></td><td>${esc(r.title)}</td><td>${badge(r.status)}</td><td>${fmtDate(r.createdAt)}</td></tr>`);
  p.innerHTML=`${pageHead('Registration & reports','Control semester registration windows and review course enrolment activity.',`<button class="btn btn-outline" data-action="download" data-url="/api/admin/export/registrations.csv">${icon('download',15)} Export registrations</button>`)}
    <div class="grid grid-2" style="margin-bottom:17px"><section class="card"><div class="panel-head"><h2 class="section-title">Registration windows</h2></div><div class="panel-body">${controls}<div class="notice warning" style="margin:12px 0 0">Opening a window starts a seven-day demonstration period. Server-side eligibility checks remain active.</div></div></section>
    <section class="card"><div class="panel-head"><h2 class="section-title">Registration safeguards</h2></div><div class="panel-body"><div class="list-row"><span class="metric-icon">${icon('shield')}</span><div class="list-main"><b>Fee eligibility</b><small>Unpaid and rejected challans are blocked.</small></div></div><div class="list-row"><span class="metric-icon">${icon('courses')}</span><div class="list-main"><b>Seat-safe transactions</b><small>SQLite transaction prevents overbooking.</small></div></div><div class="list-row"><span class="metric-icon">${icon('clock')}</span><div class="list-main"><b>18-credit cap</b><small>Credit-hour limit enforced in the API.</small></div></div><div class="list-row"><span class="metric-icon">${icon('users')}</span><div class="list-main"><b>Fair waitlist</b><small>First-in queue is promoted when a seat drops.</small></div></div></div></section></div>
    <section class="card"><div class="panel-head"><h2 class="section-title">Latest registrations</h2><span class="muted small">${regs.total} records in current page</span></div>${table(['Roll number','Student','Course','Title','Status','Created'],rows)}</section>`;
}
async function renderAdminStudents(p){
  const d=await api(`/api/admin/students?page=${adminStudentPage}&size=20&q=${encodeURIComponent(examSearch)}`);
  const rows=d.rows.map(u=>`<tr><td><b>${esc(u.name)}</b><br/><span class="muted small">${esc(u.rollNumber)}</span></td><td>${u.semester}</td><td>${esc(u.program||'—')}</td><td>${badge(u.feeStatus||'unpaid')}</td><td>${u.activeCourses}</td><td>${u.feeDefaulter?badge('rejected'):'—'}</td></tr>`);
  p.innerHTML=`${pageHead('Student directory','Search the synthetic student dataset by name or roll number.')}
    <section class="card"><div class="panel-head"><h2 class="section-title">Students</h2><div class="table-tools"><input id="student-search" class="search-input" value="${esc(examSearch)}" placeholder="Search name or roll number"/><button class="btn btn-light btn-sm" data-action="search-students">Search</button></div></div>${table(['Student','Semester','Program','Fee status','Courses','Defaulter flag'],rows)}<div class="pagination"><span>${d.total} students · page ${d.page} of ${d.totalPages||1}</span><div class="pagination-actions"><button class="btn btn-outline btn-sm" data-action="student-page" data-page="${adminStudentPage-1}" ${adminStudentPage<=1?'disabled':''}>Previous</button><button class="btn btn-outline btn-sm" data-action="student-page" data-page="${adminStudentPage+1}" ${adminStudentPage>=d.totalPages?'disabled':''}>Next</button></div></div></section>`;
}
async function renderAdminExams(p){
  const [d,courseData]=await Promise.all([api('/api/admin/exams'),api('/api/admin/courses?page=1&size=100')]);
  const courseOptions=courseData.rows.map(c=>`<option value="${esc(c.code)}">${esc(c.code)} · ${esc(c.title)}</option>`).join('');
  const conflicts=d.clashes.map(c=>`<div class="clash-row"><b>${c.type} CLASH · ${esc(c.courses.join(' / '))}</b>${esc(c.message)}</div>`).join('');
  const dateRows=d.exams.filter(e=>e.date).map(e=>`<tr><td><b>${esc(e.courseCode)}</b><br/><span class="muted small">${esc(e.courseTitle)}</span></td><td><input id="exam-date-${e.id}" class="search-input" type="date" value="${esc(e.date)}" style="min-width:130px;width:135px;padding:6px"/></td><td><input id="exam-time-${e.id}" class="search-input" type="time" value="${esc(e.startTime)}" style="min-width:90px;width:90px;padding:6px"/></td><td><input id="exam-room-${e.id}" class="search-input" value="${esc(e.room||'')}" style="min-width:80px;width:90px;padding:6px"/></td><td>${badge(e.isDateSheetPublished?'published':'upcoming')}${e.revised?'<br/><span class="small" style="color:var(--amber)">Revised</span>':''}</td><td><button class="btn btn-light btn-sm" data-action="save-exam" data-id="${e.id}">Save</button></td></tr>`);
  const quizRows=d.exams.filter(e=>e.type==='quiz').map(e=>`<tr><td><b>${esc(e.courseCode)}</b><br/><span class="muted small">${esc(e.title)}</span></td><td>${fmtDateTime(e.opensAt)}</td><td>${fmtDateTime(e.closesAt)}</td><td>${e.durationMinutes} min</td><td>${e.isResultPublished?badge('published'):badge('upcoming')}</td><td>${e.isResultPublished?'Results published':`<button class="btn btn-light btn-sm" data-action="publish-results" data-id="${e.id}">Publish results</button>`}</td></tr>`);
  p.innerHTML=`${pageHead('Exams & date sheet','Review exam schedules, resolve clashes and publish the personalized date sheet.')}
    <section class="card" style="margin-bottom:17px"><div class="panel-head"><h2 class="section-title">Create an exam entry</h2><span class="muted small">Date sheet or online MCQ</span></div><div class="panel-body">
      <form id="new-exam-form"><div class="form-inline"><div class="field"><label>Course</label><select name="courseCode">${courseOptions}</select></div><div class="field"><label>Exam title</label><input name="title" placeholder="Final Exam - Course Name" required /></div><div class="field compact"><label>Type</label><select name="type"><option value="final">Final</option><option value="midterm">Midterm</option><option value="quiz">Online MCQ</option></select></div><div class="field compact"><label>Duration (min)</label><input name="durationMinutes" type="number" min="1" value="120" required /></div><div class="field compact"><label>Total marks</label><input name="totalMarks" type="number" min="1" value="100" required /></div></div>
      <div class="form-inline" style="margin-top:12px"><div class="field compact"><label>Exam date</label><input name="date" type="date" /></div><div class="field compact"><label>Start time</label><input name="startTime" type="time" /></div><div class="field compact"><label>Room / hall</label><input name="room" placeholder="LH-1" /></div><div class="field"><label>Quiz opens (MCQ only)</label><input name="opensAt" type="datetime-local" /></div><div class="field"><label>Quiz closes (MCQ only)</label><input name="closesAt" type="datetime-local" /></div></div>
      <div class="field" style="margin-top:12px"><label>MCQ question JSON (MCQ only; at least 10 questions)</label><textarea name="questionsJson" rows="3" placeholder='[{"text":"Question text","options":["A","B","C","D"],"correctIndex":0,"marks":1}, ...]'></textarea></div>
      <div style="display:flex;justify-content:flex-end"><button class="btn btn-primary" type="submit">${icon('plus',15)} Create exam</button></div></form>
      <p class="muted small" style="margin:10px 0 0">Each MCQ needs exactly four options and a correctIndex from 0 to 3. Answer keys remain server-side.</p>
    </div></section>
    <section class="card card-pad" style="margin-bottom:17px"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><h2 class="section-title">Date sheet validation</h2><p class="muted small" style="margin:4px 0 0">Publishing stays blocked until room and cohort overlaps are resolved.</p></div><button class="btn btn-primary" data-action="publish-datesheet" ${d.clashes.length?'disabled':''}>Publish date sheet</button></div>
      ${d.clashes.length?conflicts:notice('No clashes detected. The date sheet is ready to publish.','success')}</section>
    <section class="card" style="margin-bottom:17px"><div class="panel-head"><h2 class="section-title">Final examination schedule</h2><span class="muted small">${dateRows.length} entries</span></div>${table(['Course','Date','Start time','Room','Status','Action'],dateRows)}</section>
    <section class="card"><div class="panel-head"><h2 class="section-title">Online MCQ examinations</h2><span class="muted small">Seeded exams have 10 questions each</span></div>${table(['Course / exam','Opens','Closes','Duration','Status','Action'],quizRows)}</section>`;
}
async function renderAdminResults(p){
  const d=await api('/api/admin/exams');
  const choices=d.exams.filter(x=>x.type==='quiz').map(x=>`<option value="${x.id}">${esc(x.courseCode)} · ${esc(x.title)}</option>`).join('');
  const quizRows=d.exams.filter(x=>x.type==='quiz').map(e=>`<tr><td><b>${esc(e.courseCode)}</b><br/><span class="muted small">${esc(e.title)}</span></td><td>${e.isResultPublished?badge('published'):badge('upcoming')}</td><td>${e.isResultPublished?'<span class="muted small">Available to students</span>':`<button class="btn btn-primary btn-sm" data-action="publish-results" data-id="${e.id}">Publish results</button>`}</td><td><button class="btn btn-light btn-sm" data-action="download" data-url="/api/admin/export/results.csv?examId=${e.id}">CSV</button></td></tr>`);
  p.innerHTML=`${pageHead('Results & exports','Publish graded exam attempts and export result reports for university records.')}
    <section class="card" style="margin-bottom:17px"><div class="panel-head"><h2 class="section-title">Course result reports</h2></div><div class="panel-body"><form id="result-report-form" class="form-inline"><div class="field"><label>Online exam</label><select name="examId">${choices}</select></div><button class="btn btn-outline" type="submit">View statistics</button></form><div id="result-report-output" style="margin-top:13px"></div></div></section>
    <section class="card"><div class="panel-head"><h2 class="section-title">Exam publication register</h2></div>${table(['Exam','Publication state','Action','Export'],quizRows)}</section>`;
}

async function renderExamAttempt(examId,attempt){
  activeExamId=examId;activeExamExpires=attempt.expiresAt;
  const p=document.getElementById('page-content');
  const questions=attempt.questions||[];
  p.innerHTML=`${pageHead(esc(attempt.title||'Online examination'),'Your answers are saved as you go. Do not refresh unnecessarily.',`<span class="timer" id="exam-timer">${icon('clock',14)} 00:00</span>`)}
    <div class="notice info">Server deadline: ${fmtDateTime(attempt.expiresAt)} · ${questions.length} question(s) · Answer keys are protected.</div>
    <div id="exam-save-state" class="muted small">All unsaved changes are sent to the server when selected.</div>
    <form id="exam-attempt-form">${questions.map((q,i)=>`<section class="exam-question"><div class="course-code">QUESTION ${String(i+1).padStart(2,'0')} · ${q.marks||1} MARK</div><h3>${esc(q.text)}</h3>${q.options.map((opt,idx)=>`<label class="option-row"><input type="radio" name="q-${q.id}" value="${idx}" data-question="${q.id}" ${q.selectedIndex===idx?'checked':''}/> <span>${String.fromCharCode(65+idx)}.</span> ${esc(opt)}</label>`).join('')}</section>`).join('')}
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:18px"><span class="muted small">Submit ends your only attempt. Unanswered questions receive zero marks.</span><button class="btn btn-primary" type="submit">Submit examination</button></div></form>`;
  startExamTimer(attempt.expiresAt);
}
function startExamTimer(expiresAt){
  if(examTimer)clearInterval(examTimer);
  const tick=()=>{
    const left=Math.max(0,Math.floor((new Date(expiresAt).getTime()-Date.now())/1000));
    const el=document.getElementById('exam-timer');if(el)el.innerHTML=`${icon('clock',14)} ${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}`;
    if(left<=0){clearInterval(examTimer);examTimer=null;submitActiveExam(true);}
  };tick();examTimer=setInterval(tick,1000);
}
async function submitActiveExam(auto=false){
  if(!activeExamId)return;
  if(examTimer){clearInterval(examTimer);examTimer=null;}
  try{const d=await api(`/api/exams/${activeExamId}/submit`,{method:'POST',body:{auto}});activeExamId=null;activeExamExpires=null;
    document.getElementById('page-content').innerHTML=`${pageHead('Examination submitted','Your answers were graded by the server.')}
      <section class="card card-pad" style="max-width:580px;margin:auto;text-align:center"><div class="empty-icon" style="margin:0 auto 14px;color:var(--green)">${icon('check',25)}</div><h2 style="font:800 23px var(--display);margin:0">${d.result.status==='auto_submitted'?'Time expired — auto-submitted':'Submission received'}</h2><p class="muted small">Your attempt is saved. The administrator must publish results before they appear in My Results.</p><div style="font:800 38px var(--display);margin:18px 0 0">${d.result.score} <span class="muted" style="font-size:18px">/ ${d.result.totalMarks}</span></div><div class="muted small">${d.result.percentage.toFixed(1)}% · ${d.result.status.replace('_',' ')}</div><button class="btn btn-primary" style="margin-top:20px" data-route="exams">Return to exams</button></section>`;
  }catch(e){toast(e.message,'error');}
}

async function downloadFile(url){
  try{const res=await fetch(url,{headers:{Authorization:`Bearer ${token}`}});if(!res.ok){const d=await res.json().catch(()=>({}));throw new Error(d.error||'Export failed');}
    const blob=await res.blob();const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=url.split('/').pop().split('?')[0]||'export.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);toast('CSV export generated.');
  }catch(e){toast(e.message,'error');}
}

// Delegated navigation and actions keep dynamically rendered screens lightweight.
document.addEventListener('click',async event=>{
  const routeEl=event.target.closest('[data-route]');
  if(routeEl){event.preventDefault();const route=routeEl.dataset.route;if(route==='login'){setToken('');currentUser=null;}if(document.getElementById('sidebar'))document.getElementById('sidebar').classList.remove('open');document.getElementById('mobile-overlay')?.classList.remove('show');navigate(route);return;}
  const fill=event.target.closest('[data-fill]');if(fill){document.getElementById('identifier').value=fill.dataset.fill;document.getElementById('password').value=fill.dataset.fill==='ADMIN-001'?'Admin@123':'Student@123';return;}
  const copy=event.target.closest('[data-copy]');if(copy){try{await navigator.clipboard.writeText(copy.dataset.copy);toast('Copied to clipboard.');}catch{toast('Clipboard access is unavailable in this browser.','error');}return;}
  const action=event.target.closest('[data-action]');if(!action)return;
  try{
    switch(action.dataset.action){
      case 'toggle-password':{const el=document.getElementById('password');const showing=el.type==='password';el.type=showing?'text':'password';action.setAttribute('aria-label',showing?'Hide password':'Show password');action.setAttribute('aria-pressed',String(showing));action.innerHTML=icon(showing?'eyeOff':'eye',17);break;}
      case 'logout':await api('/api/auth/logout',{method:'POST',body:{}}).catch(()=>{});setToken('');currentUser=null;if(examTimer)clearInterval(examTimer);activeExamId=null;location.hash='login';renderCurrent();break;
      case 'menu':document.getElementById('sidebar')?.classList.add('open');document.getElementById('mobile-overlay')?.classList.add('show');break;
      case 'refresh':renderCurrent();break;
      case 'notifications':{const d=await api('/api/notifications/my');const msg=d.notifications.slice(0,4).map(x=>`${x.title}: ${x.message}`).join('\n')||'No recent notifications.';alert(msg);await api('/api/notifications/read',{method:'PATCH',body:{}});break;}
      case 'pay':{action.disabled=true;const d=await api(`/api/fees/pay/${encodeURIComponent(action.dataset.number)}`,{method:'POST',body:{}});toast(`Payment successful. Verification code: ${d.payment.verificationCode}`);await renderPage('fees');break;}
      case 'register':{action.disabled=true;const d=await api('/api/registrations',{method:'POST',body:{courseCode:action.dataset.course}});toast(d.registration.message);await renderPage('register');break;}
      case 'drop':{if(!confirm('Drop this course? A waitlisted student may be promoted automatically.'))return;const d=await api(`/api/registrations/${action.dataset.id}`,{method:'DELETE'});toast(d.promoted?`Course dropped. ${d.promoted.name} was promoted from the waitlist.`:'Course dropped.');await renderPage('my-courses');break;}
      case 'course-page':coursePage=Math.max(1,Number(action.dataset.page));await renderPage('register');break;
      case 'search-courses':examSearch=document.getElementById('course-search')?.value||'';coursePage=1;await renderPage('register');break;
      case 'search-challans':examSearch=document.getElementById('challan-search')?.value||'';window._challanFilter=document.getElementById('challan-filter')?.value||'';challanPage=1;await renderPage('admin-fees');break;
      case 'challan-page':challanPage=Math.max(1,Number(action.dataset.page));await renderPage('admin-fees');break;
      case 'search-students':examSearch=document.getElementById('student-search')?.value||'';adminStudentPage=1;await renderPage('admin-students');break;
      case 'student-page':adminStudentPage=Math.max(1,Number(action.dataset.page));await renderPage('admin-students');break;
      case 'reject-challan':if(!confirm(`Reject challan ${action.dataset.number}?`))return;await api(`/api/admin/challans/${encodeURIComponent(action.dataset.number)}/reject`,{method:'PATCH',body:{}});toast('Challan marked as rejected.','success');await renderPage('admin-fees');break;
      case 'toggle-window':{const open=action.dataset.open==='1';await api('/api/admin/window',{method:'PATCH',body:{semester:Number(action.dataset.semester),isOpen:open}});toast(`Semester ${action.dataset.semester} registration window ${open?'opened':'closed'}.`);await renderPage('admin-registration');break;}
      case 'save-seats':{const input=document.getElementById(`seats-${action.dataset.code}`);await api(`/api/admin/courses/${encodeURIComponent(action.dataset.code)}`,{method:'PATCH',body:{totalSeats:Number(input.value),creditHours:Number(document.getElementById(`credits-${action.dataset.code}`).value)}});toast(`Seat capacity for ${action.dataset.code} updated.`);await renderPage('admin-courses');break;}
      case 'save-exam':{const id=action.dataset.id;await api(`/api/admin/exams/${id}`,{method:'PATCH',body:{date:document.getElementById(`exam-date-${id}`).value,startTime:document.getElementById(`exam-time-${id}`).value,room:document.getElementById(`exam-room-${id}`).value}});toast('Exam entry saved.');await renderPage('admin-exams');break;}
      case 'publish-datesheet':if(!confirm('Publish the personalized date sheet now?'))return;await api('/api/admin/datesheet/publish',{method:'PATCH',body:{}});toast('Date sheet published.');await renderPage('admin-exams');break;
      case 'publish-results':if(!confirm('Publish the graded results for this exam?'))return;{const d=await api('/api/admin/results/publish',{method:'PATCH',body:{examId:Number(action.dataset.id)}});toast(`Results published for ${d.results} attempt(s).`);await renderPage(currentRoute);break;}
      case 'download':await downloadFile(action.dataset.url);break;
      case 'print':window.print();break;
      case 'exam-start':{const d=await api(`/api/exams/${action.dataset.id}/start`,{method:'POST',body:{}});await renderExamAttempt(Number(action.dataset.id),d.attempt);break;}
      case 'exam-resume':{const d=await api(`/api/exams/${action.dataset.id}/attempt`);if(d.attempt.status!=='in_progress'){toast('This attempt is already submitted.','error');await renderPage('exams');return;}await renderExamAttempt(Number(action.dataset.id),d.attempt);break;}
    }
  }catch(e){toast(e.message,'error');if(e.details?.clashes&&currentRoute==='admin-exams')await renderPage('admin-exams');else if(['register','my-courses','fees','admin-courses','admin-fees'].includes(currentRoute))await renderPage(currentRoute);}
});

document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form.matches('form'))return;
  event.preventDefault();
  if(form.dataset.submitting==='true')return;
  form.dataset.submitting='true';
  setFormBusy(form,true,form.id==='login-form'?'Signing in…':form.id==='verify-form'?'Verifying…':'Saving…');
  try{
    if(form.id==='login-form'){
      const values=Object.fromEntries(new FormData(form));
      const data=await api('/api/auth/login',{method:'POST',body:values});setToken(data.token);currentUser=data.user;location.hash='overview';toast(`Welcome, ${data.user.name.split(' ')[0]}.`);await renderCurrent();
    } else if(form.id==='verify-form'){
      const values=Object.fromEntries(new FormData(form));const box=document.getElementById('verify-output');if(box)box.innerHTML='<div class="notice info" role="status">Checking the university fee record…</div>';const data=await api('/api/fees/verify',{method:'POST',body:values});
      if(box)box.innerHTML=`<div class="verify-result ${esc(data.result.toLowerCase())}"><strong>${esc(data.result.replaceAll('_',' '))}</strong><p>${esc(data.message)}</p>${data.challan?`<p style="margin-top:7px">Student: ${esc(data.challan.rollNumber)} · Amount: ${money(data.challan.amount)} · Paid: ${fmtDate(data.challan.paidAt)}</p>`:''}</div>`;
    } else if(form.id==='new-course-form'){
      const values=Object.fromEntries(new FormData(form));await api('/api/admin/courses',{method:'POST',body:values});toast('Course created.');await renderPage('admin-courses');
    } else if(form.id==='new-exam-form'){
      const values=Object.fromEntries(new FormData(form));
      const body={...values,durationMinutes:Number(values.durationMinutes),totalMarks:Number(values.totalMarks)};
      delete body.questionsJson;
      if(values.type==='quiz'){
        body.opensAt=values.opensAt?new Date(values.opensAt).toISOString():new Date().toISOString();
        body.closesAt=values.closesAt?new Date(values.closesAt).toISOString():new Date(Date.now()+Number(values.durationMinutes)*60000).toISOString();
        try{body.questions=JSON.parse(values.questionsJson||'[]');}catch{throw new Error('MCQ question JSON is invalid.');}
      }
      await api('/api/admin/exams',{method:'POST',body});toast('Exam entry created.');await renderPage('admin-exams');
    } else if(form.id==='result-report-form'){
      const values=Object.fromEntries(new FormData(form));const d=await api(`/api/admin/results/report?examId=${values.examId}`);const el=document.getElementById('result-report-output');el.innerHTML=`<div class="grid grid-3">${metric('Candidates',d.stats.candidates,'Submitted attempts','users')}${metric('Average marks',d.stats.average??'—','Course exam average','chart')}${metric('Highest / lowest',`${d.stats.highest??'—'} / ${d.stats.lowest??'—'}`,'Marks range','trend')}</div>`;
    } else if(form.id==='exam-attempt-form'){
      if(!confirm('Submit your examination now? This action cannot be undone.'))return;await submitActiveExam(false);
    }
  }catch(e){toast(e.message,'error');}
  finally{
    if(form.isConnected){form.dataset.submitting='false';setFormBusy(form,false);}
  }
});

document.addEventListener('change',async event=>{
  const target=event.target;
  if(target.id==='challan-filter'){window._challanFilter=target.value;challanPage=1;try{await renderAdminFees(document.getElementById('page-content'));}catch(e){toast(e.message,'error');}}
  if(target.matches('input[type=radio][data-question]')){
    const state=document.getElementById('exam-save-state');if(state)state.textContent='Saving your answer…';
    try{await api(`/api/exams/${activeExamId}/answer`,{method:'POST',body:{questionId:Number(target.dataset.question),selectedIndex:Number(target.value)}});if(state)state.textContent='All selected answers saved to the server.';}
    catch(e){if(state)state.textContent=e.message;toast(e.message,'error');}
  }
});

document.getElementById('app').addEventListener('click',event=>{
  if(event.target.id==='mobile-overlay'){document.getElementById('sidebar')?.classList.remove('open');event.target.classList.remove('show');}
});
window.addEventListener('hashchange',()=>{if(routeName()!=='login')renderCurrent();else if(!token)renderCurrent();});
(async()=>{
  if(token){try{const me=await api('/api/auth/me');currentUser=me.user;}catch{setToken('');}}
  await renderCurrent();
})();
