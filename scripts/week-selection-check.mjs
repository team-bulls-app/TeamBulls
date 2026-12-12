import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=file=>fs.readFileSync(file,'utf8');
const core=read('app_v10_10_9_core.js');
const section=(start,end)=>{
  const from=core.indexOf(start),to=core.indexOf(end,from+start.length);
  assert(from>=0&&to>from,`Trecho ausente: ${start}`);
  return core.slice(from,to);
};
const dateSource=section('const today=', 'const fmt=')+
  section('function parseCivilDate(', 'function checkinRequestKey(')+
  section('function v104DateDiffDays(', 'function v104CycleRange(');
const fixedTime='2026-03-08T04:45:00Z';
class TestDate extends Date{
  constructor(...args){super(...(args.length?args:[fixedTime]));}
}

const originalZone=process.env.TZ;
try{
  for(const [zone,day,week] of [
    ['America/Sao_Paulo','2026-03-08',2],['America/New_York','2026-03-07',1],
    ['Europe/London','2026-03-08',2],['Asia/Kathmandu','2026-03-08',2],['Pacific/Auckland','2026-03-08',2]
  ]){
    process.env.TZ=zone;
    const dates=vm.runInNewContext(dateSource+'\n({today,v104CycleWeek,addDaysIso,v104DateDiffDays})',{Date:TestDate});
    assert.equal(dates.today(),day,zone);
    assert.equal(dates.v104CycleWeek('2026-03-01'),week,zone);
    assert.equal(dates.v104CycleWeek('2026-03-06','2026-03-13'),2,zone);
    assert.equal(dates.v104CycleWeek('2026-10-30','2026-11-06'),2,zone);
    assert.equal(dates.addDaysIso('2026-03-07',2),'2026-03-09',zone);
    assert.equal(dates.v104DateDiffDays('2026-10-31','2026-11-02'),2,zone);
    assert.equal(dates.v104CycleWeek('2026-02-30','2026-04-12'),1,zone);
  }
}finally{
  if(originalZone===undefined)delete process.env.TZ;else process.env.TZ=originalZone;
}

const dateField={value:'2026-03-22'},select={value:'2'},memory=new Map(),messages=[],rendered=[];
let mayReplace=true,editorHasData=false;
const workout={id:'plan',startDate:'2026-03-01'};
const context={window:{confirm:()=>mayReplace},confirm:()=>mayReplace,MODE:'cloud',CURRENT_USER:{uid:'a',role:'student'},
  CUR_WORKOUT:'plan',CUR_EX:'first',SESSION_WID:'plan',SESSION_EID:'first',SESSION_CREATE_ID:'draft-1',
  SESSION_EDITOR_WEEK:2,LAST_SESSION_WEEK:2,getW:()=>workout,sessionEditorHasData:()=>editorHasData,
  document:{getElementById:id=>id==='input-session-week'?select:id==='input-session-date'?dateField:{classList:{contains:()=>true}}},
  localStorage:{getItem:key=>memory.get(key),setItem:(key,value)=>memory.set(key,value),removeItem:key=>memory.delete(key)},
  showToast:message=>messages.push(message),populateSessionEditorForWeek:week=>rendered.push(week),Date:TestDate
};
vm.createContext(context);
vm.runInContext(dateSource+section('function onSessionWeekChange()', 'function addSetRow(')+
  section('function syncSessionWeekFromDate(', '/* Cópia da prescrição'),context);
const weekModule=read('modules/week-selection-fix-v10_10_9.js');
vm.runInContext(weekModule,context);
const prefs=context.window.TeamBullsWeekSelectionFix;
assert.equal(prefs.weekPreference(workout),0);
assert.equal(prefs.workoutWeek(workout,'2026-03-22'),4);
assert.equal(prefs.setWorkoutWeek(workout,3),3);
assert.equal(prefs.workoutWeek(workout,'2026-04-12'),3);
assert.equal(prefs.weekPreference({...workout,id:'other'}),0);
assert.equal(prefs.weekPreference({...workout,startDate:'2026-03-05'}),0);
context.CURRENT_USER={uid:'b',role:'student'};
assert.equal(prefs.weekPreference(workout),0);
context.CURRENT_USER={uid:'a',role:'trainer'};
assert.equal(prefs.weekPreference(workout),0);
context.CURRENT_USER={uid:'a',role:'student'};
delete context.window.TeamBullsWeekSelectionFix;
vm.runInContext(weekModule,context);
const reopened=context.window.TeamBullsWeekSelectionFix;
assert.equal(reopened.weekPreference(workout),3,'A escolha manual sobrevive ao reload para o mesmo treino e aluno.');
reopened.rememberExerciseWeek(workout,'first',6);
assert.equal(reopened.editorWeek(workout,'first'),6);
assert.equal(reopened.editorWeek(workout,'second'),3);

let guidedWeek=2,finishWeek;
const changes=[];
context.window.TeamBullsWorkoutCompletion={
  setSessionWeek(week,options){changes.push([week,options.automatic]);guidedWeek=week;return Promise.resolve(true);},
  sessionWeekOverride:()=>guidedWeek,
  awaitSessionWeek:()=>new Promise(resolve=>{finishWeek=resolve;})
};
editorHasData=true;mayReplace=false;select.value='5';context.onSessionWeekChange();
assert.equal(select.value,'2');assert.equal(changes.length,0);
mayReplace=true;select.value='5';context.onSessionWeekChange();
assert.deepEqual(changes,[[5,false]]);assert.equal(context.SESSION_EDITOR_WEEK,5);
context.syncSessionWeekFromDate(true);
assert.deepEqual(changes,[[5,false],[4,true]]);assert.deepEqual(rendered,[5,4]);

const saved=context.ensureGuidedSessionWeekBeforeSave();finishWeek(true);assert.equal(await saved,true);
const conflict=context.ensureGuidedSessionWeekBeforeSave();guidedWeek=3;finishWeek(true);assert.equal(await conflict,false);
assert.match(messages.at(-1),/semana/);
const stale=context.ensureGuidedSessionWeekBeforeSave();context.SESSION_CREATE_ID='new-draft';finishWeek(true);assert.equal(await stale,false);
delete context.window.TeamBullsWorkoutCompletion;
context.syncSessionWeekFromDate(true);assert.equal(reopened.weekPreference(workout),0);

assert.match(read('config_v10_7.js'),/week-selection-fix-v10_10_9\.js\?v=10\.10\.9-weekselection2/);
assert.match(read('index.html'),/Calcular pela data da sessão/);
assert.match(read('modules/session-save-performance-v10_10_9.js'),/ensureGuidedSessionWeekBeforeSave\(\)/);
console.log('APROVADO — semana por data local em cinco fusos, seleção isolada por perfil e ciclo e guarda de salvamento do treino guiado.');
