import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=p=>fs.readFileSync(p,'utf8');
const context={console,Date,setTimeout:()=>0,clearTimeout(){},CURRENT_USER:{role:'trainer'},MODE:'cloud',db:{},window:{addEventListener(){}},document:{addEventListener(){},getElementById(){return null;}}};
context.Date=class extends Date{
  static now(){return Date.parse((context.today?.()||'2026-09-22')+'T15:00:00Z');}
};
vm.createContext(context);
vm.runInContext(read('modules/weekly-report-integrity-v10_10_58.js'),context);
const integrity=context.window.TeamBullsWeeklyReportIntegrity;
const photos=Array.from({length:6},(_,i)=>'photo-'+i);
const row={id:'a',studentId:'student-a',requestKey:'scheduled:2026-09-14',requestKind:'scheduled',submittedDate:'2026-09-14',dueDate:'2026-09-14',weight:82.5,questions:['Como foi?'],answers:['Bem'],photoIds:photos,createdAt:{seconds:new Date('2026-09-14T15:00:00Z').getTime()/1000}};
const later={...row,id:'b',createdAt:{seconds:new Date('2026-09-20T15:00:00Z').getTime()/1000},photoIds:photos.map(p=>p+'-new')};
assert.equal(integrity.dedupe([row,later]).length,2,'different submissions with stale requestKey must survive');
assert.equal(integrity.dedupe([row,later])[0].submittedDate,'2026-09-20');
function midnight(){
  for(const [time,date] of [['02:59:59','2026-09-20'],['03:00:00','2026-09-21']]){
    const entry={...later,writtenReportDate:'2026-09-18',createdAt:{seconds:Date.parse('2026-09-21T'+time+'Z')/1000}};
    assert.equal(integrity.dedupe([entry])[0].submittedDate,date,'A entrega deve usar a virada do dia em Brasília.');
    assert.equal(entry.submittedDate,'2026-09-14');
  }
}
midnight();
assert.equal(integrity.dedupe([row,{...row,id:'copy'}]).length,1);
assert.equal(integrity.dedupe([{...row,requestKey:''},{...row,id:'copy',requestKey:''}]).length,1);
assert.equal(integrity.dedupe([row,{...row,id:'other',answers:['Diferente']}]).length,2);
assert.equal(integrity.dedupe([row,{...row,id:'other',studentId:'student-b'}]).length,2);
assert.equal(row.submittedDate,'2026-09-14','source data stays untouched');
// Execute the real cycle implementation, then its shared normalization wrapper.
const core=read('app_v10_10_9_core.js');
vm.runInContext(core.slice(core.indexOf('function stableHash('),core.indexOf('function sessionFingerprint(')),context);
vm.runInContext(core.match(/function weeklyCheckinDocId[^\n]+/)[0],context);
const recoveryId=context.weeklyCheckinDocId('student-a','scheduled:2026-09-21:recovery:v1');
assert.equal(recoveryId,context.weeklyCheckinDocId('student-a','scheduled:2026-09-21:recovery:v1'));
assert.notEqual(recoveryId,context.weeklyCheckinDocId('student-a','scheduled:2026-09-21'));
assert.notEqual(recoveryId,context.weeklyCheckinDocId('student-b','scheduled:2026-09-21:recovery:v1'));
vm.runInContext(core.slice(core.indexOf('function parseCivilDate('),core.indexOf('async function fetchWeeklyCheckins(')),context);
vm.runInContext(core.slice(core.indexOf('let reportDayFormatter;'),core.indexOf('function reportTimelineDate(')),context);
context.today=()=> '2026-09-22';
const workflow=read('modules/workflow-controls-v10_10_10.js');
vm.runInContext(workflow.slice(workflow.indexOf('  function latestScheduledCheckin('),workflow.indexOf("  if(typeof renderWeeklyCheckinCard==='function')")),context);
integrity.install();
midnight();
const next=context.computeCheckinRequest({nextDueDate:'2026-09-14',intervalDays:7},[row,{...later,writtenReportDate:'2026-09-19'}]);
assert.equal(next.dueDate,'2026-09-27');
assert.equal(context.computeCheckinRequest({nextDueDate:'2026-09-14',enabled:false},[]),null);
// Reproduce the production pattern using synthetic identities: two submissions
// on the 14th, one consuming the 21st early. A real new submission must be possible.
const earlyRows=[{...row,id:'old-1',dueDate:'2026-09-13',requestKey:'scheduled:2026-09-13'},
  {...row,id:'old-2',dueDate:'2026-09-21',requestKey:'scheduled:2026-09-21',photoIds:photos.map(p=>p+'-copy')}];
for(const storedDue of ['2026-09-13','2026-09-21']){
  const recovery=context.computeCheckinRequest({nextDueDate:storedDue,intervalDays:7},earlyRows);
  assert.equal(recovery.dueDate,'2026-09-21');assert.equal(recovery.pending,true);
  assert.equal(recovery.documentKey,'scheduled:2026-09-21:recovery:v1');
  assert.equal(recovery.requestKey,'scheduled:2026-09-21','Rules 28 requestKey schema stays valid');
  const recovered={...row,id:'recovered',dueDate:recovery.dueDate,requestKey:recovery.requestKey,submittedDate:'2026-09-22',createdAt:{seconds:new Date('2026-09-22T15:00:00Z').getTime()/1000}};
  const after=context.computeCheckinRequest({nextDueDate:storedDue,intervalDays:7},[...earlyRows,recovered]);
  assert.equal(after.dueDate,'2026-09-29');assert.equal(after.pending,false);
  assert.equal(integrity.dedupe([...earlyRows,recovered]).length,3,'recovery never erases historical documents');
}
assert.equal(context.computeCheckinRequest({nextDueDate:'2026-09-30'},earlyRows).dueDate,'2026-09-30','explicit unfulfilled trainer reschedule wins');
const extra=context.computeCheckinRequest({nextDueDate:'2026-09-21',extraRequestId:'extra-a',extraRequestedAt:'2026-09-22'},earlyRows);
assert.equal(extra.requestKey,'manual:extra-a');assert.equal(extra.pending,true);
context.today=()=> '2026-09-28';
const catchup=context.computeCheckinRequest({nextDueDate:'2026-09-14',intervalDays:7},[]);
assert.equal(catchup.requestKey,'scheduled:2026-09-28','the student opens only the newest weekly request');
assert.equal(catchup.overdueCount,2,'all older weekly periods remain counted and the period due today is excluded');
context.today=()=> '2026-09-14';
assert.equal(context.computeCheckinRequest({nextDueDate:'2026-09-13'},earlyRows).pending,false,'cannot consume next period on same day');
context.today=()=> '2026-09-22';
// Run the real Central merge against canonical documents and stale secondary IDs.
let central=read('modules/trainer-canonical-inbox-v10_10_58.js');
central=central.replace('  start();[150,700,1800]', '  window.testMerge=mergeRows;\n  [150,700,1800]');
vm.runInContext(central,context);
const centralRow=r=>({id:'w-'+r.id,type:'weekly_checkin',sourceId:r.id,studentId:r.studentId,_weeklyFingerprint:integrity.fingerprint(r),submittedDate:integrity.effectiveSubmittedDate(r)});
assert.equal(context.window.testMerge([centralRow(row),centralRow(later)],[{id:'legacy-event',type:'weekly_checkin',sourceId:row.id}]).length,2);
assert.equal(context.window.testMerge([centralRow(row),centralRow({...row,id:'copy'})],[]).length,1);
assert.equal(context.window.testMerge([centralRow(row)],[{id:'legacy-event',type:'weekly_checkin',sourceId:row.id,read:true}])[0].read,true);
// Concurrent taps must share the preflight lock, before the REST action lock.
let releaseRead,submits=0;
let readBarrier=Promise.resolve();
context.CURRENT_USER={uid:'student-a',role:'student'};context.auth={currentUser:{uid:'student-a'}};context.navigator={onLine:true};
context.db={collection:name=>({doc:()=>({get:async()=>{await readBarrier;return {exists:true,data:()=>({nextDueDate:'2026-09-14'})};}}),where:()=>({get:async()=>({docs:[]})})})};
context.submitWeeklyCheckin=Object.assign(async()=>{submits++;return true;},{__tbRestCanonical101057:true,__tbWeeklyAttempt6:true});
context.openWeeklyCheckinModal=()=>true;
context.WEEKLY_CHECKIN_REQUEST={requestKey:'scheduled:2026-09-14'};
context.WEEKLY_CHECKIN_SCHEDULE=null;context.WEEKLY_CHECKINS=[];context.WEEKLY_CHECKIN_STATE_UID='';
integrity.install();
assert.equal(await context.openWeeklyCheckinModal(),true);
readBarrier=new Promise(resolve=>{releaseRead=resolve;});
const first=context.submitWeeklyCheckin();
assert.equal(await context.submitWeeklyCheckin(),false);
releaseRead();assert.equal(await first,true);assert.equal(submits,1);
assert.equal(await context.submitWeeklyCheckin(),false,'completed form cannot be reused');
// A fresh server snapshot changing the request must reject this form, not retarget it.
readBarrier=Promise.resolve();let serverSchedule={nextDueDate:'2026-09-14'};
context.db={collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>serverSchedule})}),where:()=>({get:async()=>({docs:[]})})})};
assert.equal(await context.openWeeklyCheckinModal(),true);
serverSchedule={nextDueDate:'2026-09-15'};
assert.equal(await context.submitWeeklyCheckin(),false);assert.equal(submits,1);
serverSchedule={nextDueDate:'2026-09-30'};
assert.equal(await context.openWeeklyCheckinModal(),false,'future period cannot open');
serverSchedule={nextDueDate:'2026-09-14',enabled:false};
assert.equal(await context.openWeeklyCheckinModal(),false,'disabled schedule cannot open');
serverSchedule={nextDueDate:'2026-09-14'};
assert.equal(await context.openWeeklyCheckinModal(),true);
context.CURRENT_USER={uid:'student-b',role:'student'};context.auth.currentUser.uid='student-b';
assert.equal(await context.submitWeeklyCheckin(),false,'another student cannot submit the open form');
// A transient preflight failure must revalidate Firestore before retrying, and
// a failed revalidation must never send the report or discard the open form.
context.CURRENT_USER={uid:'student-a',role:'student'};context.auth.currentUser.uid='student-a';
context.setTimeout=(callback,ms=0)=>{if(Number(ms)<2000)queueMicrotask(callback);return 0;};
let scheduleReadFailures=0,forcedRechecks=0,rejectForcedRecheck=false;
const serverReadOptions=[];const serverScheduleForRetry={nextDueDate:'2026-09-14',intervalDays:7};
context.db={collection:name=>({
  doc:()=>({get:async options=>{
    serverReadOptions.push({name,options});
    if(name==='checkinSchedules'&&scheduleReadFailures>0){scheduleReadFailures--;throw Object.assign(new Error('temporary network failure'),{code:'unavailable'});}
    return{exists:true,data:()=>serverScheduleForRetry};
  }}),
  where:()=>({get:async options=>{serverReadOptions.push({name,options});return{docs:[]};}})
})};
context.window.TeamBullsForegroundWriteResilience={awaitReady:async options=>{
  assert.equal(options.force,true,'recovery must actively probe instead of trusting cached readiness');
  forcedRechecks++;
  if(rejectForcedRecheck)throw new Error('server probe unavailable');
  return true;
}};
assert.equal(await context.openWeeklyCheckinModal(),true);
scheduleReadFailures=1;serverReadOptions.length=0;
assert.equal(await context.submitWeeklyCheckin(),true,'transient report preflight failure should recover once and reuse the same request');
assert.equal(forcedRechecks,1);
assert.equal(submits,2);
assert.ok(serverReadOptions.length>=3&&serverReadOptions.every(item=>item.options?.source==='server'),'all retried preflight reads must still be server-authoritative');
assert.equal(await context.openWeeklyCheckinModal(),true);
scheduleReadFailures=1;rejectForcedRecheck=true;const submitsBeforeFailedProbe=submits;
assert.equal(await context.submitWeeklyCheckin(),false,'a failed connection recheck must keep the report unsent');
assert.equal(submits,submitsBeforeFailedProbe);
rejectForcedRecheck=false;
assert.equal(await context.submitWeeklyCheckin(),true,'the same open request can be retried after connectivity returns');
assert.equal(submits,submitsBeforeFailedProbe+1);
// A saved weekly submission retains its original authorized period when the
// display moves on, and does not depend on the newer monthly context.
{
  context.today=()=> '2026-09-29';
  const original=Object.freeze({kind:'scheduled',studentId:'student-a',requestKey:'scheduled:2026-09-21',dueDate:'2026-09-21',pending:true});
  const baseSchedule={studentId:'student-a',nextDueDate:'2026-09-14',intervalDays:7};
  let schedule=baseSchedule,history=[];
  const reject=(opened,reason)=>assert.rejects(integrity.assertQueuedSubmission(opened),error=>error?.code==='team-bulls/weekly-'+reason);
  context.window.TeamBullsStudentReportSubmitReconciliation={readWeeklyPeriod:async(uid,options)=>{
    assert.equal(uid,'student-a');assert.equal(options.weeklyOnly,true);
    return {schedule,history};
  }};
  assert.equal(context.computeCheckinRequest(baseSchedule,[]).dueDate,'2026-09-28');
  assert.equal(await integrity.assertQueuedSubmission(original),true);
  assert.equal(await integrity.assertQueuedSubmission({...original,scheduleVersion:'2026-09-14|7'}),true);
  await reject({...original,studentId:'student-b'},'request-invalid');
  await reject({...original,pending:false},'request-invalid');
  await reject({...original,dueDate:'2026-09-31',requestKey:'scheduled:2026-09-31'},'request-invalid');

  schedule={...baseSchedule,studentId:'student-b'};await reject(original,'schedule-invalid');
  schedule={...baseSchedule,enabled:false};await reject(original,'schedule-disabled');
  schedule={...baseSchedule,nextDueDate:'2026-09-28'};
  assert.equal(context.computeCheckinRequest(schedule,[]).dueDate,'2026-09-28');
  assert.equal(await integrity.assertQueuedSubmission(original),true,'an older authorized job keeps its date even when the stored anchor advances');
  await reject({...original,scheduleVersion:'2026-09-14|7'},'schedule-changed');
  schedule={...baseSchedule,intervalDays:10};await reject({...original,scheduleVersion:'2026-09-14|7'},'schedule-changed');
  schedule=baseSchedule;history=[{...row,requestKey:'',dueDate:original.dueDate,createdAt:{seconds:Date.parse('2026-09-21T15:00:00Z')/1000}}];
  await reject(original,'already-delivered');
  history=[{...earlyRows[1]}];
  assert.equal(await integrity.assertQueuedSubmission({...original,recovery:true,documentKey:original.requestKey+':recovery:v1'}),true);
  await reject({...original,documentKey:original.requestKey+':recovery:v1'},'request-invalid');

  const manual={...original,kind:'manual',requestKey:'manual:extra-a',dueDate:'2026-09-22'};
  history=[];schedule={...baseSchedule,extraRequestId:'extra-a',extraRequestedAt:manual.dueDate};
  assert.equal(await integrity.assertQueuedSubmission(manual),true);
  history=[{...row,requestKind:'manual',requestKey:manual.requestKey}];await reject(manual,'already-delivered');
  history=[];schedule={...schedule,extraRequestedAt:'2026-09-23'};await reject(manual,'schedule-changed');
  context.window.TeamBullsStudentReportSubmitReconciliation.readWeeklyPeriod=async()=>{
    context.auth.currentUser={uid:'student-b'};
    return {schedule:baseSchedule,history:[]};
  };
  await reject(original,'session-changed');
  context.auth.currentUser={uid:'student-a'};
  delete context.window.TeamBullsStudentReportSubmitReconciliation;
}
// Exercise the canonical submit: denied create must not confirm an old document;
// uncertain delivery only succeeds if all seven persisted writes match.
const submitContext={...context,window:{addEventListener(){}},CURRENT_USER:{uid:'student-a',role:'student'},auth:{currentUser:{uid:'student-a'}},navigator:{onLine:true},File:class File{},beginAction:()=>true,endAction(){},weeklyCheckinDocId:()=> 'weekly-id',today:()=> '2026-09-20',buildWeeklyCheckinQuestions:()=>({questions:['Como foi?'],sectionAt:{}}),CHECKIN_POSES:photos,loadWeeklyCheckinState:async()=>{},renderCalendar(){},showToast(){},alert(){},CFG:{projectId:'test'},setTimeout:(fn,delay)=>{if(!delay)queueMicrotask(fn);return 0;},clearTimeout(){},document:{getElementById:()=>({value:'82.5'}),querySelectorAll:()=>[{value:'Bem'}]}};
submitContext.WEEKLY_CHECKIN_REQUEST={requestKey:row.requestKey,kind:'scheduled',dueDate:row.dueDate};
submitContext.window.TeamBullsWeeklyReportIntegrity={submissionRequest:()=>({...submitContext.WEEKLY_CHECKIN_REQUEST,studentId:'student-a',pending:true})};
submitContext.WEEKLY_CHECKIN_FILES=photos.map(()=>new submitContext.File());
vm.createContext(submitContext);
let submit=read('modules/student-report-submit-reconciliation-v10_10_57.js');
submit=submit.replace('  install();[120,500,1400].forEach(delay=>setTimeout(install,delay));',`  window.testSubmit=robustWeeklySubmit;
  window.configure=(commit,get)=>{restCommit=commit;restGet=get;authHeaders=async()=>({});readWeeklyReceipt=id=>get('weeklyCheckins',id);preparePhoto=async(file,options)=>({data:{userId:options.userId,dataUrl:'new-photo',...options.extra}});};`);
vm.runInContext(submit,submitContext);
let reads=0;
submitContext.window.configure(async()=>{throw {definite:true,status:409};},async()=>{reads++;return {fields:{}};});
assert.equal(await submitContext.window.testSubmit(),false);
assert.equal(reads,0,'definite rejection cannot become success by reading an old ID');
let saved=[];
submitContext.window.configure(async writes=>{saved=writes;throw {definite:false};},async(collection,id)=>{const w=saved.find(w=>w.update.name.endsWith('/'+collection+'/'+id));return {name:w.update.name,fields:w.update.fields};});
assert.equal(await submitContext.window.testSubmit(),true);
assert.equal(saved.length,7);
assert.ok(saved.every(write=>write.currentDocument.exists===false),'all atomic creates reject concurrent overwrites');
submitContext.WEEKLY_CHECKIN_FILES=photos.map(()=>new submitContext.File());
submitContext.window.configure(async writes=>{saved=writes;throw {definite:false};},async(collection,id)=>{const w=saved.find(w=>w.update.name.endsWith('/'+collection+'/'+id));return {name:w.update.name,fields:{...w.update.fields,dataUrl:{stringValue:'old-photo'}}};});
assert.equal(await submitContext.window.testSubmit(),false,'same IDs with old photos are not confirmation');
// Start a separate ambiguous attempt with an unavailable receipt.
submitContext.WEEKLY_CHECKIN_FILES=photos.map(()=>new submitContext.File());
submitContext.window.configure(async()=>{throw {definite:false};},async()=>{throw {status:503};});
assert.equal(await submitContext.window.testSubmit(),false);
// A realtime period change cannot turn an unconfirmed attempt into a new create.
let commits=0;
submitContext.WEEKLY_CHECKIN_REQUEST={requestKey:'scheduled:2026-09-27',kind:'scheduled',dueDate:'2026-09-27'};
submitContext.window.configure(async()=>{commits++;},async()=>null);
assert.equal(await submitContext.window.testSubmit(),false);
assert.equal(commits,0);

// Reopening with a saved attempt verifies only the authenticated student's
// history. Permission errors, truncated replies and cached reads cannot unlock it.
{
  const uid='student-a',id='weekly-id',ownerField={stringValue:uid};
  const requests=[],notices=[],diagnostics=[],sdkOptions=[];
  const name='projects/test-project/databases/(default)/documents/weeklyCheckins/';
  const row={document:{name:name+'older-week',fields:{studentId:ownerField}}};
  let response={status:403,body:{error:{message:'permission denied'}}};
  let serverRead=()=>{throw {code:'permission-denied'};};
  const receipt={owner:uid,source:'report',status:'pending',reportKind:'w',recordId:id,until:Date.now()-1000,updatedAt:Date.now()};
  const recovery={
    MODE:'cloud',CURRENT_USER:{uid,role:'student'},auth:{currentUser:{uid,getIdToken:async()=> 'fixture-token'}},
    navigator:{onLine:true},CFG:{firebase:{projectId:'test-project'}},AbortController,
    document:{getElementById:()=>null},showToast:message=>notices.push(message),
    setTimeout:()=>0,clearTimeout(){},
    window:{addEventListener(){},TeamBullsWorkflowSync:{recordError:(error,stage)=>diagnostics.push([error.code,stage])},
      TeamBullsWorkflowStorage:{list:async()=>[receipt],get:async()=>receipt,put:async(_,data)=>{receipt.status=data.status;}}},
    db:{collection(collection){assert.equal(collection,'weeklyCheckins');return {where(...args){
      assert.deepEqual(args,['studentId','==',uid]);return {get(options){sdkOptions.push(options.source);return serverRead();}};
    }};}},
    async fetch(url,options){
      assert(url.endsWith('/documents:runQuery'),'verification cannot write or probe a missing document by ID');
      requests.push(JSON.parse(options.body).structuredQuery);
      return {ok:response.status===200,status:response.status,json:async()=>response.body};
    }
  };
  vm.createContext(recovery);
  vm.runInContext(read('modules/student-report-submit-reconciliation-v10_10_57.js').replace(
    '  install();[120,500,1400].forEach(delay=>setTimeout(install,delay));',''
  ),recovery);
  const verify=recovery.window.TeamBullsStudentReportSubmitReconciliation;
  assert.equal(await verify.reconcileWeeklyPending({openingForm:true}),false);
  assert.match(notices.at(-1),/recusou a consulta/);
  assert.deepEqual(diagnostics.at(-1),['permission-denied','report-confirmation']);
  assert.equal(receipt.status,'pending');

  serverRead=async()=>({metadata:{fromCache:true,hasPendingWrites:false},docs:[]});
  assert.equal(await verify.reconcileWeeklyPending({openingForm:true}),false);
  assert.equal(receipt.status,'pending');

  response={status:200,body:[]};
  assert.equal(await verify.reconcileWeeklyPending({openingForm:true}),false);
  response={status:200,body:[row,{error:{status:'PERMISSION_DENIED'}}]};
  assert.equal(await verify.reconcileWeeklyPending({openingForm:true}),false);
  assert.equal(receipt.status,'pending');
  assert.deepEqual(diagnostics.at(-1),['permission-denied','report-confirmation']);

  response={status:403,body:{error:{message:'permission denied'}}};
  serverRead=async()=>({metadata:{fromCache:false,hasPendingWrites:false},docs:[{id:'older-week'}]});
  assert.equal(await verify.reconcileWeeklyPending({openingForm:true}),null,'known absence should let the first tap open the form');
  assert.equal(receipt.status,'retry-available');
  assert.deepEqual(sdkOptions,['server','server','server','server']);
  assert.ok(requests.every(query=>query.from[0].collectionId==='weeklyCheckins'&&
    query.where.fieldFilter.field.fieldPath==='studentId'&&query.where.fieldFilter.value.stringValue===uid));

  // A 403 from runQuery may still be resolved by a fresh SDK snapshot.
  // Preserve its Firestore Timestamp through the REST field comparison.
  vm.runInContext(core.slice(core.indexOf('let reportDayFormatter;'),core.indexOf('function reportDateFromTimestamp(')),recovery);
  receipt.status='pending';
  receipt.writes=[{update:{name:name+id,fields:{studentId:ownerField}}}];
  serverRead=async()=>({metadata:{fromCache:false,hasPendingWrites:false},docs:[{
    id,data:()=>({studentId:uid,createdAt:{toDate:()=>new Date('2026-12-12T01:03:45.123Z')}})
  }]});
  assert.equal(await verify.retry('w:'+id),true);
  assert.equal(receipt.status,'confirmed');
  assert.match(notices.at(-1),/22:03:45 \(Brasília\)/);
}
// The secondary index must use the confirmed recovery ID and do nothing on failure.
const indexed=[];
let bridgeResult=false;
const bridgeContext={console,MODE:'cloud',db:{},CURRENT_USER:{uid:'student-a',role:'student'},setTimeout:()=>0,window:{addEventListener(){},TeamBullsStudentReportSubmitReconciliation:{weeklyReceipt:()=>({studentId:'student-a',sourceId:recoveryId})}},submitWeeklyCheckin:async()=>bridgeResult};
vm.createContext(bridgeContext);
let bridge=read('modules/student-trainer-activity-bridge-v10_10_47.js');
bridge=bridge.replace('  install();','  indexWeekly=id=>recordIndex(id);\n  install();');
bridgeContext.recordIndex=id=>indexed.push(id);
vm.runInContext(bridge,bridgeContext);
await bridgeContext.submitWeeklyCheckin();assert.equal(indexed.length,0);
bridgeResult=true;await bridgeContext.submitWeeklyCheckin();assert.deepEqual(indexed,[recoveryId]);
console.log('APROVADO — execução de datas, ciclos, histórico, Central e confirmação atômica semanal.');
