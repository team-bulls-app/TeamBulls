import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the production functions with controlled async reads and no DOM rendering.
function harness(file, expose, extra={}) {
  const context=vm.createContext({console, Date, structuredClone,
    CURRENT_USER:{uid:'trainer-1',role:'trainer'},MODE:'cloud',db:{},
    VIEW_STUDENT:{uid:'a'},today:()=> '2026-10-15',
    document:{readyState:'loading',addEventListener(){}},
    addEventListener(){},showScreen(){},confirmLogout(){this.CURRENT_USER=null;},
    ...extra});
  context.window=context;
  const code=fs.readFileSync(file,'utf8');
  vm.runInContext(code.replace(/\}\)\(\);\s*$/,`${expose}\n})();`),context,{filename:file});
  return context;
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
const pending=[];
const progress=harness('modules/student-progress-hub-v10_10_42.js',`
  render=()=>{};
  patchLogout();
  window.test={sessionCount,longestTrainingStreak,hasHistoricalLoadProgress,cycleBounds,load,
    snapshot:()=>({state,loading,loadingUid})};`,{
  CURRENT_USER:{uid:'a',role:'student'},
  db:{collection(){return{doc(){return{};},where(){return{};}};}},
  cloudGet(){const read=deferred();pending.push(read);return read.promise;}
});
const sessions=[
  {date:'2026-10-01',workoutId:'w',exerciseId:'x',sets:[{weight:10}]},
  {date:'2026-10-01',workoutId:'w',exerciseId:'y',sets:[{weight:10}]},
  {date:'2026-10-08',workoutId:'w',exerciseId:'x',sets:[{weight:20}]},
  {date:'2026-10-15',workoutId:'w',exerciseId:'x',sets:[{weight:5}]}
];
assert.equal(progress.test.sessionCount(sessions),3,'exercise documents must count as workouts');
assert.equal(progress.test.hasHistoricalLoadProgress(sessions),true,'a deload must not erase a past achievement');
assert.equal(progress.test.longestTrainingStreak(['2026-09-07','2026-09-14','2026-09-28','2026-10-05'].map(date=>({date}))),2);
assert.equal(progress.test.longestTrainingStreak(['2026-09-07','2026-09-14','2026-09-21','2026-09-28'].map(date=>({date}))),4);
const first=progress.test.load();
progress.confirmLogout();
progress.CURRENT_USER={uid:'b',role:'student'};
const second=progress.test.load();
pending.slice(0,3).forEach(p=>p.resolve({exists:false,docs:[]}));
await first;
assert.equal(progress.test.snapshot().state,null,'old account response must be discarded');
assert.equal(progress.test.snapshot().loadingUid,'b','old response must not unlock new account load');
pending.slice(3).forEach(p=>p.resolve({exists:false,docs:[]}));
await second;
assert.equal(progress.test.snapshot().loading,false);

const data=harness('modules/trainer-intelligence-data-v10_10_42.js','');
const api=data.TeamBullsTrainerIntelligenceData;
assert.equal(api.trainingSessionCount(sessions),3);
const schedule={startDate:'2026-09-01',intervalWeeks:4,lastCompletedCycle:0};
assert.equal(api.currentCycleBounds(schedule).key,progress.test.cycleBounds(schedule).key);
assert.equal(api.currentCycleBounds({...schedule,lastCompletedCycle:1}).key,'2026-09-01:2');
const row={student:{uid:'a'},checkinSchedule:null,protocolSchedule:schedule};
const old={activity:[{studentId:'a',type:'weekly_checkin',read:false}],payments:[]};
const fresh={sessions,feedbacks:[],activity:[],payments:[]};
assert.equal(api.analyze(row,old,fresh).newReport,false,'fresh student history must replace stale global slice');
assert.equal(api.analyze(row,{activity:[{studentId:'a',type:'payment',read:false}],payments:[]}).newReport,false);

// The trainer's radar and queue must use the same number of overdue periods as
// the calendar, even when today's obligation is the newest one.
let reportDay='2026-12-31';
data.reportDateFromTimestamp=()=>reportDay;
const due=(kind,dueDate,overdueCount)=>({
  student:{uid:kind+dueDate},checkinSchedule:{enabled:true},protocolSchedule:schedule,
  reportCalendar:{date:reportDay,[kind]:{dueDate,overdueCount,pending:true}}
});
const empty={activity:[],payments:[]};
const early=due('monthly','2027-01-02',0),today=due('monthly',reportDay,0);
const late=due('weekly',reportDay,3),monthly=due('monthly','2026-12-22',2);
monthly.reportCalendar.weekly=late.reportCalendar.weekly;
assert.equal(api.summary([early,today],empty).monthlyOverdue,0,'early release and due today are pending, not overdue');
const totals=api.summary([late,monthly],empty);
assert.equal(totals.weeklyOverdue,3,'weekly overdue periods still count when the latest request is due today');
assert.equal(totals.monthlyOverdue,2,'count missed cycles, not students');
assert.equal(api.analyze(monthly).weeklyDue,'','a pending monthly request has priority over the weekly schedule');
assert.equal(api.analyze(late).light,'red');
const unavailable={...row,reportCalendar:{unavailable:true}};
assert(!api.analyze(unavailable).signals.some(item=>item.key.endsWith('_missing')),'an unread schedule must not trigger reconfiguration');
assert.notEqual(api.analyze(unavailable).light,'green');
assert.equal(api.summary([unavailable],empty).calendarUnavailable,true);

let events='unavailable',scheduleReads=0,fromCache=false,wrongOwner=false;
const ref=name=>({
  doc(){return this;},collection:ref,where(){return this;},orderBy(){return this;},limit(){return this;},
  async get(){
    if(name==='events'&&events==='unavailable')throw Error('network unavailable');
    if(name==='events'||name==='payments')return{docs:[],metadata:{fromCache:name==='events'&&events==='cache'}};
    scheduleReads++;
    return {exists:wrongOwner,metadata:{fromCache},data:()=>({studentId:'other',trainerId:'coach-2'})};
  }
});
Object.assign(data,{AUTH_STATE_REVISION:1,auth:{currentUser:{uid:'trainer-1'}},db:{collection:ref},
  readTrainerRoster:async()=>[{uid:'a'}],
  TeamBullsMonthlyReports:{trainerCalendar:async()=>({date:reportDay,monthly:null,weekly:null})}});
const incomplete=await api.loadDashboard();
assert.equal(incomplete.activityUnavailable,true,'a failed activity query must not appear as an empty inbox');
events='cache';
assert.equal((await api.loadDashboard()).activityUnavailable,true,'offline cache cannot confirm all pending reports');
events='confirmed';
assert.equal((await api.loadDashboard()).activityUnavailable,false,'the next read retries incomplete queries');
assert.equal(scheduleReads,2,'reuse confirmed schedules within the same day');
reportDay='2027-01-01';
assert.equal((await api.loadShallow('a')).reportCalendar.date,reportDay,'do not reuse a previous Brasília day across midnight');
fromCache=true;
assert.equal((await api.loadShallow('a',true)).reportCalendar.unavailable,true);
fromCache=false;
assert.equal((await api.loadShallow('a')).reportCalendar.date,reportDay);
assert.equal(scheduleReads,8,'retry an incomplete schedule even when an older snapshot was valid');
wrongOwner=true;
const differentStudent=await api.loadShallow('a',true);
assert.equal(differentStudent.reportCalendar.unavailable,true,'a schedule belonging to another student must not be used');
assert.equal(differentStudent.checkinSchedule,undefined);
wrongOwner=false;
const delayed=api.loadDashboard(true);
data.AUTH_STATE_REVISION++;
const stale=await delayed;
assert.equal(stale.rows.length,0);
assert(stale.activityUnavailable);
let rosterReads=0;
data.readTrainerRoster=async()=>[{uid:'student-'+(++rosterReads)}];
assert.equal((await api.loadRoster(true))[0].uid,'student-1');
data.AUTH_STATE_REVISION++;
assert.equal((await api.loadRoster())[0].uid,'student-2','a new session must verify the roster again, even with the same trainer');
const lateRoster=deferred();
data.readTrainerRoster=()=>lateRoster.promise;
const loadingRoster=api.loadRoster(true);
data.AUTH_STATE_REVISION++;
lateRoster.resolve([{uid:'revoked'}]);
assert.equal((await loadingRoster).length,0,'a response from a prior session must not replace the active roster');

const reads=[];
const insights=harness('modules/trainer-student-insights-v10_10_42.js',`
  render=()=>{};ensureEntry=()=>{};patchLogout();
  window.test={snapshot:()=>({studentId,bundle,loading}),comparison,goalProgress,
    setBundle:value=>{bundle=value;}};`,{
  TeamBullsTrainerIntelligenceData:{...api,loadDeepStudent(id){const d=deferred();reads.push({id,...d});return d.promise;}}
});
const openA=insights.TeamBullsTrainerStudentInsights.open();
insights.VIEW_STUDENT={uid:'b'};
const openB=insights.TeamBullsTrainerStudentInsights.open();
reads[1].resolve({studentId:'b'});await openB;
reads[0].resolve({studentId:'a'});await openA;
assert.equal(insights.test.snapshot().bundle.studentId,'b');
assert.equal(insights.test.snapshot().loading,false);
for(const problem of [{historyUnavailable:true},{accessUnavailable:true},{reportCalendar:{unavailable:true}},{studentId:'a'}]){
  const retry=insights.TeamBullsTrainerStudentInsights.refresh();
  reads.at(-1).resolve({studentId:'b',...problem});
  await retry;
  assert.equal(insights.test.snapshot().bundle,null,'Nunca interpretar histórico incompleto ou alheio como confirmado');
}
const restored=insights.TeamBullsTrainerStudentInsights.refresh();
reads.at(-1).resolve({studentId:'b'});await restored;
assert.equal(insights.test.snapshot().bundle.studentId,'b');
insights.test.setBundle({sessions,checkins:[{submittedDate:'2026-10-15',weight:80},{submittedDate:'2026-10-01'}],protocolSchedule:{...schedule,lastCompletedCycle:1,cycleGoals:{cycleKey:'2026-09-01:1',sessionsTarget:99}}});
assert.equal(insights.test.comparison().weightDelta,null,'missing weight must not become a false delta');
assert.equal(insights.test.goalProgress().sessions,3);
assert.equal(insights.test.goalProgress().g.sessionsTarget,undefined,'prior cycle goals must not leak into this cycle');

const dashboardRead=deferred();
const command=harness('modules/trainer-command-center-v10_10_42.js',`
  render=()=>{};patchLogout();`,{
  TeamBullsTrainerIntelligenceData:{loadDashboard:()=>dashboardRead.promise}
});
const load=command.TeamBullsTrainerCommandCenter.refresh();
command.confirmLogout();
dashboardRead.resolve({rows:[]});await load;
assert.equal(command.TeamBullsTrainerCommandCenter.snapshot().loaded,false,'late radar response must not repopulate state after logout');
console.log('APROVADO — inteligência: sessões agrupadas, conquista histórica, semanas consecutivas, ciclo, dados frescos, peso ausente e respostas tardias de aluno/logout.');
