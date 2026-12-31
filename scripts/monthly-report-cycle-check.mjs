import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fn} from './protocol-cycle-search-check.mjs';

const read=file=>fs.readFileSync(file,'utf8');
const core=read('app_v10_10_9_core.js'),source=read('modules/monthly-report-cycle-v10_10_59.js');
const tables={users:new Map(),protocolReviewSchedules:new Map(),questionnaires:new Map(),checkinSchedules:new Map(),weeklyCheckins:new Map(),notifications:new Map(),feedback:new Map()};
let date='2026-09-20',writes=0,failedCollection='';
const events=new Map();
const context={console,MODE:'local',CURRENT_USER:{uid:'trainer-a',role:'trainer'},auth:{currentUser:{uid:'trainer-a'}},
  today:()=>date,fmt:x=>x,withTimeout:p=>p,cloudGet:ref=>ref.get(),cloudWrite:p=>p,
  firebase:{firestore:{FieldValue:{serverTimestamp:()=>({seconds:1000})}}},
  buildWeeklyCheckinQuestions:()=>({questions:['Como foi o período?','Peso atual?'],sectionAt:{0:'Evolução'}}),
  setTimeout:()=>0,clearTimeout(){},showToast(){},
  window:{addEventListener(name,fn){events.set(name,fn);}},
  document:{getElementById:()=>null,querySelector:()=>null,addEventListener(){}}};
const own=uid=>context.CURRENT_USER.role==='trainer'?tables.protocolReviewSchedules.get(uid)?.trainerId===context.CURRENT_USER.uid:uid===context.CURRENT_USER.uid;
function collection(name,filters=[]){
 return{
  where:(key,op,value)=>collection(name,[...filters,[key,value]]),
  limit(n){return{...this,get:async()=>({docs:(await this.get()).docs.slice(0,n)})};},
  async get(){if(name===failedCollection)throw new Error('network unavailable');return{docs:[...tables[name]].filter(([,row])=>filters.every(([key,value])=>row[key]===value)).map(([id,row])=>({id,data:()=>({...row})}))};},
  doc:id=>({
    id,
    async get(){
      if(name===failedCollection)throw new Error('network unavailable');
      if(name==='questionnaires'&&!tables[name].has(id))throw new Error('Rules 28 deny missing resource reads');
      if(name==='protocolReviewSchedules'&&!own(id))throw new Error('permission-denied');
      return{exists:tables[name].has(id),data:()=>({...tables[name].get(id)})};
    },
    async set(data){
      assert.equal(name,'questionnaires','automatic writes only create real questionnaire requests');
      if(context.CURRENT_USER.role!=='trainer'||!own(data.studentId)||data.trainerId!==context.CURRENT_USER.uid||tables[name].has(id))throw new Error('permission-denied');
      writes++;tables[name].set(id,structuredClone(data));
    }
  })
 };
}
context.db={collection};vm.createContext(context);
vm.runInContext(core.slice(core.indexOf('function stableHash('),core.indexOf('function sessionFingerprint(')),context);
vm.runInContext(core.slice(core.indexOf('function parseCivilDate('),core.indexOf('async function fetchWeeklyCheckins(')),context);
vm.runInContext(['v104DateDiffDays','protocolReviewInterval','v109ProtocolState'].map(fn).join('\n'),context);
vm.runInContext(source,context);
const api=context.window.TeamBullsMonthlyReports;
const schedule={studentId:'student-a',trainerId:'trainer-a',startDate:'2026-08-24',intervalWeeks:4,lastCompletedCycle:0,lastCompletedDate:''};
tables.protocolReviewSchedules.set('student-a',schedule);context.MODE='cloud';
const [first,second]=await Promise.all([api.ensureForStudent('student-a'),api.ensureForStudent('student-a')]);
assert.equal(first.id,second.id);assert.equal(writes,1,'concurrent tabs cannot create two requests or overwrite');
assert.equal(first.dueDate,'2026-09-21');assert.equal(first.answered,false);assert.equal(first.answers,null);
assert.equal(first.requiredPhotoCount,6);assert.equal(first.requestMode,'full');assert.equal(first.questions.length,2);
assert.equal(api.status(first),'scheduled','future monthly does not become an overdue response');
assert.equal(tables.checkinSchedules.size,0,'monthly preparation does not change weekly scheduling');
assert.deepEqual(tables.protocolReviewSchedules.get('student-a'),schedule,'preparation does not complete the trainer review');

context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-a';
await assert.rejects(()=>api.ensureForStudent('student-a'),/treinador/);
await assert.rejects(()=>api.assertAvailable(first),/liberado/);
assert.equal((await api.pending([first], 'student-a')).length,0);
date='2026-09-21';assert.equal(api.status(first),'pending');await api.assertAvailable(first);
assert.equal((await api.pending([first], 'student-a')).length,1,'due date alone unlocks the existing request without trainer online');
context.CURRENT_USER={uid:'student-b',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-b';
await assert.rejects(()=>api.assertAvailable(first),/sessão/);
context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-a';
tables.protocolReviewSchedules.set('student-a',{...schedule,intervalWeeks:5});
await assert.rejects(()=>api.assertAvailable(first),/ciclo/,'rescheduled form must not submit to another cycle');
assert.equal(api.status({...first,answered:true}),'answered','answered history remains visible after schedule edits');

context.CURRENT_USER={uid:'trainer-a',role:'trainer'};context.auth.currentUser.uid='trainer-a';
const rescheduled=await api.ensureForStudent('student-a');assert.notEqual(rescheduled.id,first.id);
assert.equal(rescheduled.dueDate,'2026-09-28');assert.equal(tables.questionnaires.size,2,'rescheduling never deletes the old request');
tables.questionnaires.set(first.id,{...first,answered:true,answers:['Bem','80'],photoIds:['1','2','3','4','5','6']});
tables.protocolReviewSchedules.set('student-a',{...schedule,lastCompletedDate:'2026-09-23',lastCompletedCycle:1});
const next=await api.ensureForStudent('student-a');assert.equal(next.dueDate,'2026-10-19');assert.notEqual(next.id,first.id);
assert.equal(next.dueDate,context.v109ProtocolState(tables.protocolReviewSchedules.get('student-a')).nextDueDate,'The monthly request and administrative card use the same date');
const legacyOnTime={...schedule,lastCompletedCycle:1,lastCompletedDate:'2026-09-21'};
assert.equal(api.cycle(legacyOnTime,date,[]).key,JSON.stringify(['trainer-a','student-a','2026-08-24',4,'2026-09-21','2026-10-19']),'An unchanged due date keeps the legacy request identity');
assert.equal(api.cycle(legacyOnTime).id,next.id,'A prepared monthly request keeps its original ID even after an administrative change');
assert.equal(tables.questionnaires.get(first.id).answers[0],'Bem');
const before=writes;await api.ensureForStudent('student-a');assert.equal(writes,before);
context.CURRENT_USER={uid:'trainer-b',role:'trainer'};context.auth.currentUser.uid='trainer-b';
await assert.rejects(()=>api.ensureForStudent('student-a'),/permission|carteira/);
context.CURRENT_USER={uid:'trainer-a',role:'trainer'};context.auth.currentUser.uid='trainer-a';
tables.users.set('student-a',{role:'student',trainerId:'trainer-a',status:'active'});
tables.users.set('student-c',{role:'student',trainerId:'trainer-a',status:'active'});
tables.users.set('paused',{role:'student',trainerId:'trainer-a',status:'inactive'});
tables.users.set('outsider',{role:'student',trainerId:'trainer-b',status:'active'});
tables.protocolReviewSchedules.set('student-c',{...schedule,studentId:'student-c'});
const beforeSync=writes;assert.equal(await api.sync(),true);assert.equal(writes,beforeSync+1,'existing portfolios prepare every active owned cycle once');
assert.ok(![...tables.questionnaires.values()].some(q=>['paused','outsider'].includes(q.studentId)));


{
  const savedDate=date,savedUser=context.CURRENT_USER;
  const planned={studentId:'student-a',trainerId:'trainer-a',startDate:'2026-10-19',intervalWeeks:4,lastCompletedCycle:0,lastCompletedDate:''};
  const current=api.cycle(planned),monthlyReport={id:current.id,studentId:'student-a',trainerId:'trainer-a',reportType:'monthly',monthlyCycleKey:current.key,dueDate:current.dueDate,answered:false};
  const weekly={kind:'scheduled',requestId:'',dueDate:'2026-11-16',requestKey:'scheduled:2026-11-16',pending:true};
  const weeklySchedule={studentId:'student-a',nextDueDate:'2026-11-16',intervalDays:7};
  context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};
  api.remember('student-a',planned);api.rememberReports('student-a',[monthlyReport]);
  let result=api.prioritizeWeekly(weekly,weeklySchedule,'2026-11-15');
  assert.equal(result.dueDate,'2026-11-23','The colliding weekly slot is skipped in the future schedule');
  result=api.prioritizeWeekly(weekly,weeklySchedule,'2026-11-16');
  assert.equal(result.pending,false);assert.equal(result.suppressedByMonthly,true,'Monthly is the only current request on the collision date');
  result=api.prioritizeWeekly({...weekly,dueDate:'2026-11-23'},weeklySchedule,'2026-11-20');
  assert.equal(result.suppressedByMonthly,true,'A prior weekly submission cannot displace the still-pending monthly report');
  api.rememberReports('student-a',[{...monthlyReport,answered:true,answeredAt:'2026-11-18T12:00:00Z'}]);
  result=api.prioritizeWeekly(weekly,weeklySchedule,'2026-11-24');
  assert.equal(result.pending,false);assert.equal(result.resumeDate,'2026-11-25');assert.equal(result.requestKey,'scheduled:2026-11-25');
  result=api.prioritizeWeekly(weekly,weeklySchedule,'2026-11-25');
  assert.equal(result.pending,true);assert.equal(result.dueDate,'2026-11-25');assert.equal(result.requestKey,'scheduled:2026-11-25');
  const manual={kind:'manual',requestId:'extra',dueDate:'2026-11-16',requestKey:'manual:extra',pending:true};
  assert.equal(api.prioritizeWeekly(manual,weeklySchedule,'2026-11-24').pending,false,'Weekly extras also respect the monthly response gap');
  assert.equal(api.prioritizeWeekly(manual,weeklySchedule,'2026-11-25').requestKey,'manual:extra','The manual request retains its authorized identity');
  result=api.prioritizeWeekly({...weekly,dueDate:'2026-12-02',requestKey:'scheduled:2026-12-02'},weeklySchedule,'2026-11-25');
  assert.equal(result.dueDate,'2026-12-02','A later explicit weekly date is preserved');
  assert.equal(weekly.dueDate,'2026-11-16','Computing the schedule cannot rewrite historical input');
  const nextPlan={...planned,lastCompletedCycle:1,lastCompletedDate:'2026-11-18'};
  api.remember('student-a',nextPlan);
  result=api.prioritizeWeekly({...weekly,dueDate:'2026-12-14',requestKey:'scheduled:2026-12-14'},weeklySchedule,'2026-12-13');
  assert.equal(result.dueDate,'2026-12-14','A late monthly submission moves the next monthly date, not the administrative review');
  result=api.prioritizeWeekly({...weekly,dueDate:'2026-12-16',requestKey:'scheduled:2026-12-16'},weeklySchedule,'2026-12-13');
  assert.equal(result.dueDate,'2026-12-23','The next collision uses the actual monthly delivery from November 18');
  api.remember('student-a',null);api.rememberReports('student-a',[]);
  assert.equal(api.prioritizeWeekly(weekly,weeklySchedule,'2026-11-16').pending,true,'Weekly-only students keep their normal schedule');
  assert.equal(api.prioritizeWeekly(weekly,{studentId:'other'},'2026-11-16').monthlyContextLoading,true,'Another pupil cannot borrow cached monthly metadata');
  context.CURRENT_USER=savedUser;date=savedDate;api.remember('student-a',schedule);
}

// Run the real Central loader and real weekly calculator, including long history.
context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-a';
context.navigator={onLine:true};context.fetchWeeklyCheckins=()=>[];context.openWeeklyCheckinModal=()=>{};
vm.runInContext(read('modules/weekly-report-integrity-v10_10_58.js'),context);
context.ensureReportCycleRuntime=async()=>{};context.student=()=>context.CURRENT_USER;context.uidOf=user=>user.uid;
context.studentUid=()=>context.CURRENT_USER.uid;context.timestamp=value=>value?.seconds||0;context.notifications=[];
const home=read('modules/student-home-profile-v10_10_12.js');
vm.runInContext(home.slice(home.indexOf('  const reportDate='),home.indexOf('\n  function renderNotifications()'))+'\nwindow.loadNotices=loadNotifications;window.paintReportAlert=presentReportNotice;window.TeamBullsStudentHome={reportNotice,presentReportNotice(){}};',context);
context.presentReportNotice=()=>{};
tables.protocolReviewSchedules.set('student-a',schedule);api.remember('student-a',schedule);
tables.questionnaires.set(first.id,{...first,answered:false,answers:null});
for(let i=0;i<110;i++)tables.questionnaires.set('old-'+i,{studentId:'student-a',answered:true});
tables.questionnaires.set('requested-older',{studentId:'student-a',trainerId:'trainer-a',dueDate:'2026-09-18',answered:false});
tables.checkinSchedules.set('student-a',{nextDueDate:'2026-09-14',intervalDays:7});
tables.weeklyCheckins.set('weekly-sent',{studentId:'student-a',requestKey:'scheduled:2026-09-14',requestKind:'scheduled',dueDate:'2026-09-14',submittedDate:'2026-09-20'});
date='2026-09-23';
let notices=await context.window.loadNotices();
assert.ok(notices.some(item=>item.id===first.id&&item.title==='Relatório mensal pendente'));
assert.ok(!notices.some(item=>item.id==='requested-older'),'an older pending report is counted rather than repeated as another alert');
assert.match(notices.find(item=>item.id===first.id).body,/2 relatórios em atraso/);
{
  const savedDocument=context.document,title={textContent:''},body={textContent:''};
  const button={textContent:'',removeAttribute(){}};
  let alert;
  const calls=[];
  context.document={
    getElementById:()=>alert,
    querySelector:()=>({insertAdjacentElement(position,node){assert.equal(position,'afterend');alert=node;}}),
    createElement:()=>({
      dataset:{},setAttribute(){},firstElementChild:null,hidden:false,
      set innerHTML(markup){this.firstElementChild=markup;},
      querySelector:tag=>({strong:title,p:body,button}[tag]),
      replaceChildren(){this.firstElementChild=null;}
    })
  };
  context.runNotice=(item,element)=>calls.push({id:item.id,element});
  context.window.paintReportAlert({latest:notices.find(item=>item.id===first.id)},'student-a');
  assert.equal(alert.hidden,false);assert.equal(title.textContent,'Relatório mensal pendente');
  assert.match(body.textContent,/2 relatórios em atraso/);
  assert.equal(button.textContent,'RESPONDER RELATÓRIO');
  button.onclick();
  assert.deepEqual(calls,[{id:first.id,element:button}]);
  context.window.paintReportAlert(null,'');
  assert.equal(alert.hidden,true,'the home clears the alert on logout or a completed cycle');
  context.document=savedDocument;
}
assert.ok(!notices.some(item=>item.id==='weekly-checkin'),'stale nextDueDate cannot resurrect a fulfilled weekly period');
tables.weeklyCheckins.clear();notices=await context.window.loadNotices();
assert.ok(!notices.some(item=>item.id==='weekly-checkin'),'A pending monthly report takes priority over an overdue weekly report');
tables.checkinSchedules.set('student-a',{nextDueDate:'2026-09-14',enabled:false});
notices=await context.window.loadNotices();assert.ok(!notices.some(item=>item.id==='weekly-checkin'));
assert.ok(notices.some(item=>item.id===first.id),'monthly is independent of weekly plan entitlement');
tables.questionnaires.set('requested-newer',{studentId:'student-a',trainerId:'trainer-a',dueDate:'2026-09-23',answered:false});
notices=await context.window.loadNotices();
assert.deepEqual(Array.from(notices.filter(item=>item.action==='questionnaire'),item=>item.id),['requested-newer'],'the newest available report must be the sole alert');
assert.match(notices.find(item=>item.id==='requested-newer').body,/2 relatórios em atraso/,'a report due today does not count as late');
tables.questionnaires.delete('requested-newer');
failedCollection='questionnaires';notices=await context.window.loadNotices();
assert.ok(notices.some(item=>item.source==='error'&&item.action==='retry'),'failed read must not claim there are no pending reports');
failedCollection='';

{
  const originalDate=date,originalFirst=tables.questionnaires.get(first.id),older=tables.questionnaires.get('requested-older');
  const historical={...originalFirst,answered:true,answers:['Histórico preservado']};
  tables.questionnaires.set(first.id,historical);tables.questionnaires.delete('requested-older');
  date='2026-12-14';
  const state=context.v109ProtocolState(schedule);
  assert.equal(state.pendingCycle,4);
  assert.equal(state.overdueCycles,3,'monthly due today is not counted as past due');
  notices=await context.window.loadNotices();
  assert.ok(notices.some(item=>item.id===next.id),'An existing open monthly request stays available instead of being replaced by a missing newer form');
  assert.equal(api.status(first),'superseded');
  tables.questionnaires.delete(next.id);
  notices=await context.window.loadNotices();
  assert.match(notices.find(item=>item.id==='monthly-not-prepared').body,/2 relatórios em atraso/,'one older monthly response is already on record');
  assert.ok(!notices.some(item=>item.action==='questionnaire'));
  context.CURRENT_USER={uid:'trainer-a',role:'trainer'};context.auth.currentUser.uid='trainer-a';
  const latest=await api.ensureForStudent('student-a');
  assert.equal(latest.dueDate,'2026-12-14','prepare the exact latest cycle when multiple are outstanding');
  assert.deepEqual(tables.questionnaires.get(first.id),historical,'the newest request cannot overwrite an older submission');
  context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-a';
  await api.assertAvailable(latest);
  await assert.rejects(()=>api.assertAvailable(next),/ciclo/);
  notices=await context.window.loadNotices();
  assert.deepEqual(Array.from(notices.filter(item=>item.action==='questionnaire'),item=>item.id),[latest.id]);
  assert.match(notices.find(item=>item.id===latest.id).body,/2 relatórios em atraso/);
  tables.questionnaires.delete(latest.id);tables.questionnaires.set(first.id,originalFirst);tables.questionnaires.set('requested-older',older);tables.questionnaires.set(next.id,next);
  date=originalDate;
}

// Exercise the real listener: first questionnaire snapshot, later protocol snapshot,
// midnight and app resumption must agree with Central without a new database write.
const listeners=new Map();
const docElement={style:{},dataset:{},classList:{toggle(){}},textContent:''};
context.document={getElementById:id=>id==='tb-home-notice-count'?null:docElement,querySelector:()=>null,addEventListener(){}};
context.ACCESS_MODE='cloud-active';context.V109_PROTOCOL_REVIEW_SCHEDULE=null;context.V109_PROTOCOL_REVIEW_STUDENT='';
context.WEEKLY_CHECKIN_SCHEDULE=null;context.WEEKLY_CHECKINS=[];context.WEEKLY_CHECKIN_REQUEST=null;context.WEEKLY_CHECKIN_STATE_UID='';
context.renderWeeklyCheckinCard=()=>{};
function listenCollection(name,filters=[]){const key=filters.some(([field])=>field==='reportType')?'monthly-questionnaires':name;return{where(field,op,value){return listenCollection(name,[...filters,[field,value]]);},limit(){return this;},onSnapshot(fn){listeners.set(key,fn);return()=>{};},doc:()=>({onSnapshot(fn){listeners.set(name,fn);return()=>{};}})};}
context.db={collection:listenCollection};
date='2026-09-20';api.remember('student-a',undefined);
vm.runInContext(read('modules/student-request-realtime-v10_10_32.js'),context);
listeners.get('questionnaires')({docs:[{id:first.id,data:()=>first}]});
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.questionnaires,0);
listeners.get('protocolReviewSchedules')({exists:true,data:()=>schedule});
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.questionnaires,0);
date='2026-09-21';context.window.TeamBullsStudentRequestRealtime.recompute();
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.questionnaires,1);
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.protocol,0,'trainer review must not count as a second student response');
listeners.get('checkinSchedules')({exists:true,data:()=>({studentId:'student-a',nextDueDate:'2026-09-21',intervalDays:7})});
listeners.get('weeklyCheckins')({docs:[]});
listeners.get('monthly-questionnaires')({docs:[{id:first.id,data:()=>first}]});
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.weekly,0,'The monthly and weekly badge counts cannot overlap on the same date');
assert.equal(context.WEEKLY_CHECKIN_REQUEST.suppressedByMonthly,true);
date='2026-09-24';
listeners.get('monthly-questionnaires')({docs:[{id:first.id,data:()=>({...first,answered:true,answeredAt:'2026-09-24T12:00:00Z'})}]});
listeners.get('questionnaires')({docs:[]});
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.weekly,0);
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().weeklyFutureDue,'2026-10-01','The date-boundary timer follows the actual monthly response');
date='2026-10-01';context.window.TeamBullsStudentRequestRealtime.recompute();
assert.equal(context.window.TeamBullsStudentRequestRealtime.status().counts.weekly,1,'The weekly request resumes automatically seven days after monthly submission');
assert.equal(context.WEEKLY_CHECKIN_REQUEST.dueDate,'2026-10-01');


const loader=read('modules/intelligence-suite-loader-v10_10_42.js');
assert.equal((loader.match(/monthly-report-cycle-v10_10_59.js\?v=10.10.59-monthly7/g)||[]).length,2,'both roles receive the monthly module');
assert.ok(core.includes('await window.TeamBullsMonthlyReports.assertAvailable(report)'));
assert.ok(core.includes('await window.TeamBullsMonthlyReports.ensureForStudent(studentUid)'));
assert.ok(!source.includes('setInterval('));assert.ok(!source.replace('historyReads.delete(key)','').includes('.delete('));
assert.ok(source.includes("db.collection('users').where('trainerId','==',trainerUid).where('role','==','student')"));
assert.ok(!source.includes("db.collection('protocolReviewSchedules').where("),'Rules 28 require per-student schedule reads');

{
  const planned={studentId:'student-a',trainerId:'trainer-a',startDate:'2026-10-19',intervalWeeks:4,lastCompletedCycle:0,lastCompletedDate:''};
  const cycle=api.cycle(planned),report={id:cycle.id,studentId:'student-a',trainerId:'trainer-a',reportType:'monthly',monthlyCycleKey:cycle.key,dueDate:cycle.dueDate,answered:false};
  context.CURRENT_USER={uid:'student-a',role:'student',trainerId:'trainer-a'};context.auth.currentUser.uid='student-a';
  context.MODE='cloud';date='2026-11-16';
  const history=[{id:'already-sent',studentId:'student-a',requestKind:'scheduled',requestKey:'scheduled:2026-11-16',dueDate:'2026-11-16',submittedDate:'2026-11-16'}];
  const before=JSON.stringify(history);
  let monthlyRows=[report],reads=0;
  context.window.TeamBullsStudentReportSubmitReconciliation={readWeeklyPeriod:async()=>{
    reads++;return{schedule:{studentId:'student-a',nextDueDate:'2026-11-16',intervalDays:7},history,protocolSchedule:planned,monthlyReports:monthlyRows};
  }};
  const weekly=context.window.TeamBullsWeeklyReportIntegrity;
  await assert.rejects(()=>weekly.assertSubmissionCurrent({studentId:'student-a',kind:'scheduled',requestId:'',requestKey:'scheduled:2026-11-23',dueDate:'2026-11-23',pending:true}),/mensal/,'A weekly form opened earlier must be rejected when a monthly report takes priority');
  assert.equal(context.WEEKLY_CHECKIN_REQUEST.suppressedByMonthly,true);
  const nodes=new Map(),node=()=>({style:{},dataset:{},classList:{toggle(){}},innerHTML:'',textContent:'',querySelector:()=>null});
  context.document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},querySelector:()=>null,addEventListener(){}};
  const host=context.document.getElementById('tb-weekly-report-current');host.querySelector=()=>({addEventListener(){}});
  vm.runInContext(fn('renderWeeklyCheckinCard'),context);
  vm.runInContext(read('modules/student-weekly-report-entry-v10_10_35.js'),context);
  context.renderWeeklyCheckinCard();
  assert.equal(context.document.getElementById('weekly-checkin-card').style.display,'none');
  assert.equal(context.document.getElementById('weekly-checkin-home-banner').style.display,'none');
  assert.equal(host.hidden,true,'Reports tab must hide the competing weekly action');
  monthlyRows=[{...report,answered:true,answeredAt:'2026-11-18T12:00:00Z'}];date='2026-11-25';
  await weekly.assertSubmissionCurrent({studentId:'student-a',kind:'scheduled',requestId:'',requestKey:'scheduled:2026-11-25',dueDate:'2026-11-25',pending:true});
  context.renderWeeklyCheckinCard();
  assert.equal(context.document.getElementById('weekly-checkin-card').style.display,'block');
  assert.equal(host.hidden,false);assert.match(host.innerHTML,/2026-11-25/);
  assert.equal(JSON.stringify(history),before,'The mistakenly submitted historical weekly report must be preserved');
  assert.equal(reads,2,'Both decisions use fresh server metadata');
}

{
  // Registros artificiais com a sequência observada no histórico de dezembro.
  // Exercita o mesmo calendário de Brasília usado em dispositivos de outros países.
  vm.runInContext(core.slice(core.indexOf('let reportDayFormatter;'),core.indexOf('function reportTimelineDate(')),context);
  context.reportToday=()=>date;
  const uid='student-december',owner='trainer-a';
  const plan={studentId:uid,trainerId:owner,startDate:'2026-11-18',intervalWeeks:4,lastCompletedDate:'',lastCompletedCycle:0};
  const weekly={studentId:uid,nextDueDate:'2026-11-27',cycleStartDate:'2026-09-23',intervalDays:7};
  const month=(day,extra={})=>({id:'request-'+day,studentId:uid,trainerId:owner,reportType:'monthly',
    dueDate:day,monthlyCycleKey:JSON.stringify([owner,uid,'2026-09-01',4,'2026-09-01',day]),answered:false,...extra});
  const rows=[month('2026-10-13'),month('2026-10-19'),month('2026-11-16',{cancelledAt:'2026-11-17'}),
    month('2026-11-23',{cancelledAt:'2026-11-24'}),month('2026-12-10'),month('2026-12-16')];
  const sentWeekly={studentId:uid,requestKind:'scheduled',requestKey:'scheduled:2026-12-13',dueDate:'2026-12-13',submittedDate:'2026-12-13'};
  context.db={collection};date='2026-12-15';
  tables.protocolReviewSchedules.set(uid,plan);
  for(const row of rows)tables.questionnaires.set(row.id,row);
  tables.weeklyCheckins.set('late-weekly',sentWeekly);
  context.CURRENT_USER={role:'trainer',uid:owner};context.auth.currentUser.uid=owner;
  const initialWrites=writes;
  const confirmed=await api.ensureForStudent(uid);
  assert.equal(confirmed.id,rows[4].id,'The weekly submitted on Dec 13 and upcoming Dec 16 cannot replace Dec 10');
  assert.equal(writes,initialWrites,'Recover the existing request without overwriting history');
  const view=await api.trainerCalendar(uid,weekly,plan);
  assert.equal(view.monthly.dueDate,'2026-12-10');assert.equal(view.monthly.overdueCount,1);assert.equal(view.weekly,null);
  assert.equal(api.status(rows[4]),'pending');assert.equal(api.status(rows[5]),'superseded');
  assert.equal(api.status(rows[1]),'superseded');assert.equal(api.status(rows[2]),'cancelled');
  assert.equal(api.cycle(plan,date,[rows[0]]).dueDate,'2026-10-13','Changing the workout cannot erase an outstanding form');
  context.CURRENT_USER={uid,role:'student',trainerId:owner};context.auth.currentUser.uid=uid;
  await api.assertAvailable(rows[4]);
  assert.equal(context.computeCheckinRequest(weekly,[sentWeekly]).suppressedByMonthly,true);
  const delivered={...rows[4],answered:true,answeredAt:{seconds:Date.parse('2026-12-16T01:50:00Z')/1000},
    answers:['01/01/1999'],writtenReportDate:'2026-10-05',submittedDate:'2026-12-16'};
  tables.questionnaires.set(delivered.id,delivered);
  await api.loadWeeklyContext(uid);
  await assert.rejects(()=>api.assertAvailable(rows[4]),/ciclo/);
  assert.equal(api.studentCycle(uid).dueDate,'2027-01-12','The server instant falls on December 15 in São Paulo');
  assert.equal(api.studentCycle(uid).delivered,'2026-12-15');
  assert.equal(api.status(rows[5]),'superseded','Do not open the pre-existing request the day after delivery');
  for(const day of ['2026-12-15','2026-12-16','2026-12-21']){
    date=day;const result=context.computeCheckinRequest(weekly,[sentWeekly]);
    assert.equal(result.pending,false);assert.equal(result.resumeDate,'2026-12-22');
  }
  date='2026-12-22';
  const late={...sentWeekly,submittedDate:'2026-12-21'};
  const due=context.computeCheckinRequest({...weekly,nextDueDate:'2026-12-31'},[late]);
  assert.equal(due.pending,true);assert.equal(due.dueDate,'2026-12-22','An old schedule cannot displace the new seven-day interval');
  assert.equal(context.computeCheckinRequest({...weekly,intervalDays:10},[sentWeekly]).resumeDate,'2026-12-25');
  const weekTwo={...sentWeekly,dueDate:'2026-12-22',requestKey:'scheduled:2026-12-22',submittedDate:'2026-12-24'};
  date='2026-12-26';
  assert.equal(context.computeCheckinRequest(weekly,[sentWeekly,weekTwo]).dueDate,'2026-12-31');
  date='2027-01-12';
  const waiting=api.studentCycle(uid);
  assert.equal(waiting.prepared,false);assert.equal(waiting.pending,true);
  assert.equal(context.computeCheckinRequest(weekly,[sentWeekly,weekTwo]).suppressedByMonthly,true);
  const summary=context.window.TeamBullsStudentHome.reportNotice([],null,date,plan,[...rows,delivered]);
  assert.equal(summary.latest.id,'monthly-not-prepared','Waiting for the trainer must not produce a weekly form or a broken monthly button');
  context.CURRENT_USER={role:'trainer',uid:owner};context.auth.currentUser.uid=owner;
  const prepared=await api.ensureForStudent(uid);
  assert.equal(prepared.dueDate,'2027-01-12');assert.equal(prepared.id,waiting.id);
  assert.equal(tables.questionnaires.get(delivered.id).answers[0],'01/01/1999');
  assert.equal(writes,initialWrites+1);
  const old=[...Array.from({length:3},(_,index)=>month('2026-10-13',{id:'old-'+index})),
    month('2026-10-26',{answered:true,answeredAt:'2026-11-14T18:00:00Z'}),month('2026-11-23'),
    month('2026-12-01',{reportType:'standard-extra',answered:true,answeredAt:'2026-12-01T18:00:00Z'}),
    month('2026-12-02',{trainerId:'other',answered:true,answeredAt:'2026-12-02T18:00:00Z'})];
  assert.equal(api.cycle(plan,'2026-12-04',old).dueDate,'2026-12-12');
  assert.equal(api.cycle({...plan,intervalWeeks:5},'2026-12-04',old).dueDate,'2026-12-19');
  const afterCancel=api.cycle(plan,'2026-12-13',[...old,month('2026-12-12',{cancelledAt:'2026-12-12'})]);
  assert.equal(afterCancel.pending,false);assert.equal(afterCancel.dueDate,'2027-01-09');
}

{
  const plan={...schedule,startDate:'2027-01-02',intervalWeeks:4};
  const weekend=api.cycle(plan,'2027-01-04',[]);
  assert.equal(weekend.dueDate,'2027-01-31','Sábado + 30 cairia segunda. Antecipar para domingo.');
  assert.equal(api.cycle({...plan,startDate:'2027-01-03'},'2027-01-04',[]).dueDate,'2027-01-31');
  assert.equal(api.cycle({...plan,startDate:'2027-01-04'},'2027-01-05',[]).dueDate,'2027-02-03','Meio da semana usa 30 dias civis.');
  assert.equal(api.cycle({...plan,intervalWeeks:5},'2027-01-04',[]).dueDate,'2027-02-06','Preservar ciclos personalizados.');
  const existing={studentId:plan.studentId,trainerId:plan.trainerId,id:'legacy-cycle',reportType:'monthly',monthlyCycleKey:'prepared',dueDate:'2027-01-30',answered:false};
  assert.equal(api.cycle(plan,'2027-01-29',[existing]).id,existing.id,'Preservar pedido de outra instalação, mesmo futuro');
  assert.equal(api.cycle(plan,'2027-02-08',[existing]).id,existing.id,'Não trocar a ficha em andamento');
  const received={...existing,answered:true,answeredAt:'2027-02-01T03:10:00Z',firstAttemptAtMs:Date.parse('2027-02-01T02:55:00Z')};
  assert.equal(api.cycle(plan,'2027-02-02',[received]).dueDate,'2027-03-03','O recebimento de segunda inicia o novo ciclo, mesmo se a tentativa foi domingo.');
  const next=api.prioritizeWeekly({kind:'scheduled',dueDate:'2027-01-31',pending:true},{studentId:plan.studentId,intervalDays:7},'2027-02-01',{monthlySchedule:plan,monthlyReports:[received]});
  assert.equal(next.resumeDate,'2027-02-08');
  assert.equal(next.pending,false);
  // O pedido completo reaproveita a ficha e nunca substitui respostas.
  const uid='student-early',actor=plan.trainerId;
  context.MODE='cloud';context.CURRENT_USER={uid:actor,role:'trainer'};context.auth.currentUser.uid=actor;
  const earlyPlan={...plan,studentId:uid};
  tables.protocolReviewSchedules.set(uid,earlyPlan);
  context.db={collection,runTransaction:async fn=>fn({
    get:async ref=>({id:ref.id,...await ref.get()}),
    update:(ref,patch)=>Object.assign(tables.questionnaires.get(ref.id),patch)
  })};
  date='2027-01-27';
  const early=await api.ensureForStudent(uid);
  assert.equal(await api.releaseForFullExtra(uid,'full','standard-extra'),null,'Quatro dias antes, o extra continua independente');
  date='2027-01-28';
  for(const mode of ['photos','written'])assert.equal(await api.releaseForFullExtra(uid,mode,'standard-extra'),null);
  assert.equal(await api.releaseForFullExtra(uid,'full','custom'),null);
  assert.equal(api.status(early),'scheduled');
  assert.equal(await api.releaseForFullExtra(uid,'full','standard-extra'),early.id);
  const ready={...tables.questionnaires.get(early.id),id:early.id};
  api.rememberReports(uid,[ready]);
  assert.ok(ready.earlyReleaseAt);
  assert.equal(api.status(ready),'pending');
  assert.equal(await api.releaseForFullExtra(uid,'full','standard-extra'),early.id);
  assert.equal(ready.dueDate,'2027-01-31');assert.equal(ready.answers,null);
  assert.equal(api.cycle(earlyPlan,date,[{...ready,answered:true,answeredAt:'2027-01-28T14:00:00Z'}]).dueDate,'2027-02-28','Conservar o próximo domingo planejado após o extra completo');
  date='2027-01-29';
  const changed={...earlyPlan,intervalWeeks:5,updatedAt:'2027-01-29T12:00:00Z'};
  tables.protocolReviewSchedules.set(uid,changed);
  const opened={...ready,earlyReleaseAt:'2027-01-28T16:00:00Z'};
  tables.questionnaires.set(ready.id,opened);
  context.CURRENT_USER={uid,role:'student',trainerId:actor};context.auth.currentUser.uid=uid;
  await api.assertAvailable(opened);
  assert.equal(api.studentCycle(uid).id,ready.id,'Rascunho liberado permanece após a reprogramação do treino');
  assert.equal(api.status(opened),'pending');
  assert.notEqual(api.cycle(changed,date,[{...opened,cancelledAt:'2027-01-29T13:00:00Z'}]).id,ready.id);
  assert.notEqual(api.cycle(changed,date,[opened,{...opened,id:'later',answered:true,answeredAt:'2027-01-29T15:00:00Z'}]).id,ready.id);
}

// Verifica a lógica em uma carteira fictícia. Não mede latência do servidor.
{
  const identities=new Set(),count=1001;
  const started=performance.now();
  for(let index=0;index<count;index++){
    const uid='sample-'+index;
    const plan={...schedule,studentId:uid,trainerId:'coach-'+index%3,startDate:'2027-01-02'};
    const initial=api.cycle(plan,'2027-01-20',[]);
    assert.equal(initial.dueDate,'2027-01-31');
    assert(!identities.has(initial.id));identities.add(initial.id);
    const report={reportType:'monthly',studentId:uid,trainerId:plan.trainerId,id:initial.id,
      monthlyCycleKey:initial.key,dueDate:initial.dueDate,answered:false};
    const delivered={...report,answered:true,answeredAt:'2027-02-01T03:10:00Z'};
    const history=[{...delivered,studentId:'other'},{...delivered,trainerId:'other'},index%2?delivered:report];
    api.remember(uid,plan);
    api.rememberReports(uid,history);
    const weekly=api.prioritizeWeekly({kind:'scheduled',pending:true,dueDate:'2027-01-31'},
      {studentId:uid,intervalDays:7},'2027-02-01');
    assert.equal(weekly.pending,false);
    if(index%2)assert.equal(weekly.resumeDate,'2027-02-08');
    else assert.equal(weekly.monthlyReportId,initial.id);
  }
  console.log('Calendário local ·',identities.size,'alunos fictícios em',Math.round(performance.now()-started),'ms');
}
console.log('APROVADO — ciclo mensal automático, concorrência, datas, carteira, histórico, Central e retomada do aluno.');
