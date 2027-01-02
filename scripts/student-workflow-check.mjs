import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {source} from './session-variant-protocol-check.mjs';

const read=file=>fs.readFileSync(file,'utf8');

// Use the delivered authenticated preflight transport with synthetic responses.
const reportCalls=[],reportTimeouts=[];
const reportUser={uid:'student',getIdToken:async()=> 'synthetic-id-token'};
const report=vm.createContext({
  window:{addEventListener(){}},console,setTimeout:(_,ms)=>reportTimeouts.push(ms),clearTimeout(){},AbortController,
  CURRENT_USER:{uid:'student',role:'student'},MODE:'cloud',db:{},
  auth:{currentUser:reportUser},CFG:{firebase:{projectId:'example'},appCheckSiteKey:'configured'},
  firebase:{appCheck:()=>({getToken:async()=>({token:'synthetic-app-check'})})},
  fetch:async(url,options)=>{
    reportCalls.push([url,options]);
    const body=options.method==='GET'
      ?{fields:{nextDueDate:{stringValue:'2026-11-12'},intervalDays:{integerValue:'7'}}}
      :[{document:{name:'projects/example/databases/(default)/documents/weeklyCheckins/w',
        fields:{studentId:{stringValue:'student'},createdAt:{timestampValue:'2026-11-01T10:30:00Z'},photoIds:{arrayValue:{values:[{stringValue:'p'}]}}}}}];
    return{ok:true,json:async()=>body};
  }
});
const reportModule=read('modules/student-report-submit-reconciliation-v10_10_57.js').replace(
  "  install();[120,500,1400].forEach(delay=>setTimeout(install,delay));",
  `  window.testWeeklyReceipt=async id=>readWeeklyReceipt(id,reportScope(),await authHeaders());
  window.testReportCommit=(writes=[{}])=>restCommit(writes,'teste',reportScope());`
);
vm.runInContext(reportModule,report);
const readPeriod=report.window.TeamBullsStudentReportSubmitReconciliation.readWeeklyPeriod;
const fresh=await readPeriod('student');
assert.equal(fresh.schedule.intervalDays,7);
assert.equal(fresh.history[0].createdAt.toDate().toISOString(),'2026-11-01T10:30:00.000Z');
assert.equal(fresh.history[0].photoIds[0],'p');
assert(reportCalls[0][0].endsWith('/checkinSchedules/student'));
assert.equal(reportCalls[0][1].headers['X-Firebase-AppCheck'],'synthetic-app-check');
assert.equal(reportCalls[0][1].headers.Authorization,'Bearer synthetic-id-token');
assert.equal(JSON.parse(reportCalls[1][1].body).structuredQuery.where.fieldFilter.value.stringValue,'student');
await assert.rejects(readPeriod('other'),/sessão/);
assert.equal(reportCalls.length,4);
assert(reportCalls.some(([url])=>url.endsWith('/protocolReviewSchedules/student')));
const monthlyQuery=reportCalls.map(([,options])=>options.body?JSON.parse(options.body).structuredQuery:null).find(query=>query?.from?.[0]?.collectionId==='questionnaires');
assert.deepEqual(monthlyQuery.where.compositeFilter.filters,[
  {fieldFilter:{field:{fieldPath:'studentId'},op:'EQUAL',value:{stringValue:'student'}}},
  {fieldFilter:{field:{fieldPath:'reportType'},op:'EQUAL',value:{stringValue:'monthly'}}}
]);
assert.equal(fresh.monthlyReports.length,1);
assert(reportCalls.every(([,options])=>options.headers.Authorization==='Bearer synthetic-id-token'&&options.headers['X-Firebase-AppCheck']==='synthetic-app-check'));

// The receipt query can establish absence without reading a missing document.
const receipt=await report.window.testWeeklyReceipt('w');
assert.equal(receipt.name,'projects/example/databases/(default)/documents/weeklyCheckins/w');
const receiptQuery=JSON.parse(reportCalls.at(-1)[1].body).structuredQuery;
assert.deepEqual(receiptQuery.where,{fieldFilter:{field:{fieldPath:'studentId'},op:'EQUAL',value:{stringValue:'student'}}});
assert.equal(await report.window.testWeeklyReceipt('different-week'),null,'another week cannot confirm the attempted report');
assert.equal(reportCalls.at(-1)[1].headers['X-Firebase-AppCheck'],'synthetic-app-check');
report.fetch=async()=>({ok:true,json:async()=>[{readTime:'2026-11-01T10:30:00Z'}]});
assert.equal(await report.window.testWeeklyReceipt('w'),null);
report.fetch=async()=>({ok:true,json:async()=>[]});
await assert.rejects(report.window.testWeeklyReceipt('w'),/não foi confirmado/);
for(const [status,definite] of [[403,true],[409,true],[408,false],[429,false],[503,false]]){
  report.fetch=async()=>({ok:false,status,json:async()=>({error:{message:'synthetic'}})});
  await assert.rejects(report.window.testReportCommit(),error=>error.status===status&&error.definite===definite);
}
report.fetch=async()=>({ok:true,json:async()=>({})});
await assert.rejects(report.window.testReportCommit(),error=>error.definite===false,'An incomplete success response must be reconciled');
report.fetch=async()=>({ok:true,json:async()=>({writeResults:[{}],commitTime:'2026-11-01T10:30:00Z'})});
await report.window.testReportCommit();
assert.equal(reportTimeouts.at(-1),35000,'written reports keep the original deadline');
await report.window.testReportCommit([{data:'x'.repeat(3600000)}]);
assert(reportTimeouts.at(-1)>=150000,'a large photo report must have time to upload on a slow link');
await report.window.testReportCommit([{data:'x'.repeat(6600000)}]);
assert.equal(reportTimeouts.at(-1),180000,'even the largest report has a bounded upload');

// Never reuse a load from another variation or overwrite a value typed in the current set.
{
  const inputs=[{value:'',dispatchEvent(){}},{value:'12',dispatchEvent(){}}];
  const rows=inputs.map(input=>({querySelector:()=>input}));
  const exercise={name:'Supino'};
  const ctx=vm.createContext({SESSION_WID:'w',SESSION_EID:'e',sessionExerciseForSave:()=>exercise,
    normalizedName:s=>s.toLowerCase(),selectedVariantData:()=>({performedExerciseItemId:'bar',performedExerciseName:'Supino com barra'}),
    getSharedSessions:()=>[{performedExerciseItemId:'bar',sets:[{weight:40},{weight:50}],date:'2026-11-27'},
      {performedExerciseItemId:'machine',sets:[{weight:90}],date:'2026-11-28'}],
    document:{querySelectorAll:()=>rows},Event,showToast(){},fmt:d=>d});
  vm.runInContext(source('fillLastSessionWeights')+'\nfillLastSessionWeights();',ctx);
  assert.deepEqual(inputs.map(input=>input.value),['40','12']);
}

const currentDay={id:'day',name:'Dia A'};
const priorDay={id:'prior',name:'Anterior'},laterDay={id:'later',name:'Dia B'};
const exercises=['first','second','third'].map(id=>({id,sessions:[]}));
const priorExercise={id:'prev',sessions:[{date:'2026-11-14',week:1,sets:[{weight:10,reps:8}]}]};
const otherExercise={id:'later-exercise',sessions:[]};
const workout={id:'w',isActive:true,startDate:'2026-11-01',exercises};
let activeScreen='screen-home',date='2026-11-15',confirmAction,sessionOpen=false,editorCount=0,weekPreference=0;
const actions=new Set();
const stored=new Map(),remote=new Map(),messages=[],opened=[];
const sessionWeekInput={value:''};
const sessionModal={classList:{contains:name=>name==='open'&&sessionOpen}};
const pendingSeries=[];
const progress=vm.createContext({
  console,CURRENT_USER:{uid:'student',role:'student',status:'active'},MODE:'cloud',ACCESS_MODE:'cloud',
  auth:{currentUser:{uid:'student'}},navigator:{onLine:true},AUTH_STATE_REVISION:1,
  CUR_WORKOUT:'w',CUR_DAY:'Dia A',CUR_EX:null,LAST_SESSION_WEEK:1,SESSION_WID:'',SESSION_EID:'',SESSION_CREATE_ID:'',
  openCalDay:null,getCalendarMonthData:null,openExerciseFromCalendar:null,openCalendar:null,
  window:{addEventListener(){},TeamBullsWeekSelectionFix:{weekPreference:()=>weekPreference,setWorkoutWeek:(_workout,week)=>{weekPreference=week;}},
    TeamBullsSessionPerformance:{sessions:()=>pendingSeries}},
  document:{createElement:()=>({}),head:{appendChild(){}},addEventListener(){},getElementById(id){return id==='modal-session'?sessionModal:id==='input-session-week'?sessionWeekInput:null;},querySelector(){return null;}},
  localStorage:{getItem:id=>stored.get(id),setItem:(id,value)=>stored.set(id,value),removeItem:id=>stored.delete(id)},
  Date,today:()=>date,v104CycleWeek:()=>1,normalizedName:value=>String(value).toLowerCase(),
  activeScreenId:()=>activeScreen,getWorkouts:()=>[workout],activeWorkoutId:()=>workout.id,
  getWorkoutDays:()=>[priorDay,currentDay,laterDay],getW:()=>workout,
  exercisesForDay:(_workout,name)=>name===currentDay.name?exercises:name===priorDay.name?[priorExercise]:[otherExercise],
  showToast:message=>messages.push(message),
  beginAction:name=>{if(actions.has(name))return false;actions.add(name);return true;},endAction:name=>actions.delete(name),
  showConfirm:(_title,message,confirmed)=>{messages.push(message);confirmAction=confirmed;},
  EXERCISE_OPTIONS:{groups:[]},cachedExerciseCatalog:()=>null,findExerciseGroup:()=>null,
  prescriptionCompactSummary:exercise=>({rx:{sets:Array.from({length:exercise.planned??1},()=>({ger:2}))}}),
  exerciseResultUnit:()=>'reps',prescribedRangeLabel:()=>'8–12',fmt:iso=>iso.split('-').reverse().join('/'),
  canUseCatalogVideos:()=>false,studentTechniqueLabels:()=>'<span>Execução controlada</span>',
  openLogSessionModal:()=>{
    opened.push([progress.CUR_WORKOUT,progress.CUR_EX]);
    progress.SESSION_WID=progress.CUR_WORKOUT;progress.SESSION_EID=progress.CUR_EX;progress.SESSION_CREATE_ID='editor-'+ ++editorCount;
    sessionWeekInput.value=String(progress.window.TeamBullsWorkoutCompletion.sessionWeekOverride());sessionOpen=true;
  },
  openWorkout:()=>{throw new Error('Unexpected navigation to the workout tab');},
  cloudGet:async query=>{
    assert(query.filters.some(([field,value])=>field==='studentUid'&&value==='student'),'Access requires an owner-scoped query');
    return {docs:[...remote].filter(([key,value])=>key.startsWith(query.collection+'/')&&query.filters.every(([field,expected])=>value[field]===expected)).map(([key,value])=>({id:key.split('/')[1],data:()=>value}))};
  },
  cloudWrite:promise=>promise,firebase:{firestore:{FieldValue:{serverTimestamp:()=>123}}}
});
function collection(name,filters=[]){
  return {collection:name,filters,where:(field,_op,value)=>collection(name,[...filters,[field,value]]),
    doc:id=>({set:async value=>{
      assert(!remote.has(name+'/'+id),'Rules prohibit updating a completion after creation');
      remote.set(name+'/'+id,value);
    }})};
}
progress.db={collection};
vm.runInContext(read('modules/student-training-calendar-v10_10_70.js'),progress);
const api=progress.window.TeamBullsWorkoutCompletion;
const storeKey='team_bulls_workout_progress_v2_student';
const guide=()=>JSON.parse(stored.get(storeKey)||'null')?.guide;
// Confirmações de treino exigem uma leitura inteira do servidor, na mesma sessão.
{
  const uid='student',cycle='w|2026-11-01',id='wcomp_student_w_2026-11-01_1_day';
  const base={studentUid:uid,workoutId:'w',startDate:workout.startDate};
  const state={...base,initialWeek:1,docId:'cycle'};
  const done={...base,week:1,dayId:'day',dayName:'Dia A',completedDate:date};
  function fixture(withGuide=false){
    let disk=JSON.stringify({uid,revision:1,states:{[cycle]:state},
      completions:withGuide?{}:{[id]:{...done,pendingSync:true}},
      guide:withGuide?{id:'g',uid,cycle,week:1,dayId:'day',date,done:[],deferred:[]}:null});
    const reads=[],writes=[];
    const ctx=vm.createContext({...progress,console:{warn(){}},window:{addEventListener(){}},
      CURRENT_USER:{...progress.CURRENT_USER},auth:{currentUser:{uid}},navigator:{onLine:true},
      localStorage:{getItem:key=>key===storeKey?disk:null,setItem(key,value){if(key===storeKey)disk=value;}},
      db:{collection(name){const ref=collection(name);ref.doc=key=>({set:async data=>writes.push({key,data})});return ref;}},
      cloudGet:async query=>{
        reads.push(query.filters);
        assert(query.filters.some(([field,value])=>field==='studentUid'&&value===uid));
        if(ctx.failure&&query.filters.length>1)throw Object.assign(Error('consulta'),{code:ctx.failure});
        const isState=query.collection==='workoutCycleStates';
        const row={id:isState?'cycle':id,data:()=>isState?state:done};
        const snap={docs:ctx.empty&&!isState?[]:[row]};
        if(ctx.flag&&!isState)(ctx.child?row:snap).metadata={[ctx.flag]:true};
        if(ctx.hold)await ctx.hold;
        return snap;
      }
    });
    vm.runInContext(read('modules/student-training-calendar-v10_10_70.js')
      .replace('  window.TeamBullsWorkoutCompletion=','  window.loadCycle=loadCycleData;\n  window.TeamBullsWorkoutCompletion='),ctx);
    return {ctx,api:ctx.window.TeamBullsWorkoutCompletion,load:()=>ctx.window.loadCycle(workout,uid),data:()=>JSON.parse(disk),reads,writes};
  }
  const failures=[];
  for(const flag of ['fromCache','hasPendingWrites']){
    for(const child of [false,true]){
      const pos=child?'documento':'consulta';
      const queued=fixture();
      Object.assign(queued.ctx,{flag,child});
      if(await queued.api.syncPending(uid)||!queued.data().completions[id].pendingSync)failures.push(flag+' '+pos+' confirmou uma pendência');
      queued.ctx.flag=null;
      assert(await queued.api.syncPending(uid));
      assert.equal(queued.writes.length,0);
      assert.equal(queued.api.diagnostics().pending,0);
      const guided=fixture(true);
      Object.assign(guided.ctx,{flag,child});
      if(await guided.load()||!guided.data().guide)failures.push(flag+' '+pos+' encerrou o guia');
      guided.ctx.flag=null;
      assert(await guided.load());
      assert.equal(guided.data().guide,null);
      if(guided.reads.length!==4)failures.push('falha reutilizada por 60s');
      await guided.load();
      if(guided.reads.length>4)failures.push('leitura confirmada repetida');
    }
  }
  for(const failure of ['permission-denied','unauthenticated','unavailable']){
    const trial=fixture();
    trial.ctx.failure=failure;
    if(await trial.api.syncPending(uid)||trial.reads.length!==1)failures.push(failure+' ampliou a consulta');
  }
  const absent=fixture();
  Object.assign(absent.ctx,{flag:'fromCache',empty:true});
  if(await absent.api.syncPending(uid)||absent.writes.length)failures.push('cache vazio autorizou gravação');
  absent.ctx.flag=null;
  assert(await absent.api.syncPending(uid));
  assert.equal(absent.writes.length,1);
  const missingIndex=fixture();
  missingIndex.ctx.failure='failed-precondition';
  assert(await missingIndex.api.syncPending(uid));
  assert.equal(missingIndex.reads.length,2);
  assert.equal(missingIndex.writes.length,0);
  assert.deepEqual(failures,[]);
}
// O treinador só pode usar o calendário confirmado do aluno aberto na sessão.
{
  const month='2026-11-15',calls=[];
  let failure='cache';
  const summary={},grid={querySelectorAll:()=>[]};
  const ctx=vm.createContext({...progress,console:{warn(){}},window:{addEventListener(){}},
    CURRENT_USER:{uid:'coach',role:'trainer'},auth:{currentUser:{uid:'coach'}},VIEW_STUDENT:{uid:'student',workouts:[]},
    CAL_YEAR:2026,CAL_MONTH:10,activeScreenId:()=>'screen-calendar',
    LOCAL_DB:{freeMealLogs:[{date:month,mealName:'de outra conta'}]},
    document:{...progress.document,getElementById:id=>id==='cal-grid'?grid:id==='cal-summary'?summary:null},
    normalizeDietDocument:()=>({plans:[]}),db:{collection:name=>name==='mealPlans'?{doc:id=>({id})}:collection(name)},addDaysIso:iso=>new Date(Date.parse(iso)+86400000).toISOString().slice(0,10),
    renderCalendar(){},localStorage:{getItem:key=>key===storeKey?JSON.stringify({uid:'student',revision:1,states:{},
      completions:{local:{studentUid:'student',dayName:'Progresso local',week:1,completedDate:month,pendingSync:true}}}):null},
    cloudGet:async query=>{
      if(!query.collection)return {id:query.id,exists:false};
      calls.push(query);
      if(query.collection!=='mealCompletions')return {docs:[]};
      if(failure==='permission-denied'||failure==='unavailable')throw Object.assign(Error('leitura'),{code:failure});
      const doc={id:'m',data:()=>({studentUid:failure==='wrong-owner'?'other':'student',date:month,mealId:'m'})};
      if(failure==='pending')doc.metadata={hasPendingWrites:true};
      return {docs:[doc],metadata:{fromCache:failure==='cache'}};
    }
  });
  vm.runInContext(read('modules/student-training-calendar-v10_10_70.js')
    .replace('  window.TeamBullsWorkoutCompletion=','  window.loadMonth=loadCalendarMonth;\n  window.TeamBullsWorkoutCompletion='),ctx);
  const events=()=>ctx.getCalendarMonthData(2026,10)[month]||[];
  for(const reason of ['cache','pending','unavailable','permission-denied','wrong-owner']){
    ctx.AUTH_STATE_REVISION++;failure=reason;
    const before=calls.length;
    await ctx.window.loadMonth();
    assert.equal(events().length,0,'Não importar dados deste aparelho nem leituras não confirmadas no painel do treinador');
    assert.match(summary.textContent,/incompleto|Acesso não confirmado/);
    assert.equal(calls.length-before,4,'Uma falha de rede ou permissão não autoriza consultar o histórico inteiro');
    failure='';
    await ctx.window.loadMonth();
    assert.equal(events().length,1);
    assert.equal(events()[0].mealId,'m');
    assert.match(summary.textContent,/1 dia com alimentação/);
    await ctx.window.loadMonth();
    assert.equal(calls.length-before,8,'Reutilizar somente o mês confirmado');
  }
  ctx.auth.currentUser=null;
  assert.equal(events().length,0);
  const before=calls.length;
  await ctx.window.loadMonth();
  assert.equal(calls.length,before);
}
// A cópia local pode continuar gravável mesmo quando não conseguimos lê-la.
// Não substituir o conteúdo, publicar fila vazia nem confirmar uma sincronização.
{
  const saved=JSON.stringify({uid:'student',revision:3,states:{},completions:{
    local:{studentUid:'student',dayName:'Treino anterior',pendingSync:true,syncError:'offline'}
  }});
  const disk=new Map([[storeKey,saved]]);
  let unreadable=true,opens=0,release,canOpen=false,abortWrite=false;
  let indexed={uid:'student',revision:4,states:{},completions:{
    primary:{studentUid:'student',dayName:'Treino no banco',pendingSync:true}
  }};
  const transaction=mode=>{
    let next=null,aborted=false;
    const tx={
      abort(){aborted=true;queueMicrotask(()=>tx.onabort());},
      objectStore:()=>({
        get(key){
          const req={result:indexed};
          queueMicrotask(()=>{
            req.onsuccess();
            if(aborted)return;
            if(mode==='readwrite'&&abortWrite)return tx.abort();
            if(next)indexed=next;
            tx.oncomplete();
          });
          return req;
        },
        put(value){next=value;}
      })
    };
    return tx;
  };
  const local=vm.createContext({...progress,window:{addEventListener(){},indexedDB:{}},navigator:{onLine:true},
    setTimeout,clearTimeout,withTimeout:p=>p,
    localStorage:{
      getItem:key=>{if(key===storeKey&&unreadable)throw Error('read denied');return disk.get(key);},
      setItem:(key,value)=>disk.set(key,value)
    },
    openMediaDb:async()=>{opens++;if(!canOpen)return null;return{transaction:(_store,mode)=>transaction(mode)};}
  });
  vm.runInContext(read('modules/student-training-calendar-v10_10_70.js'),local);
  const workflow=local.window.TeamBullsWorkoutCompletion;
  assert.equal(workflow.diagnostics().available,false);
  assert.equal(await workflow.syncPending('student'),false);
  assert.equal(workflow.diagnostics().available,false);
  assert.equal(await workflow.startGuidedFromHome(),false);
  assert.match(messages.at(-1),/ler o progresso/);
  assert.equal(disk.get(storeKey),saved);
  assert.equal(remote.size,0);
  unreadable=false;
  assert.equal(await workflow.ready('student'),false,'IndexedDB inacessível não é uma leitura vazia');
  assert.equal(workflow.diagnostics().available,false);
  canOpen=true;
  const connect=local.openMediaDb;
  local.openMediaDb=async()=>{await new Promise(resolve=>{release=resolve;});return connect();};
  const before=opens,first=workflow.ready('student'),second=workflow.ready('student');
  assert.equal(workflow.diagnostics().available,false);
  release();
  assert.equal(await first,true);
  assert.equal(await second,true);
  assert.equal(opens,before+1,'Duas consultas simultâneas compartilham a mesma leitura');
  assert.equal(workflow.diagnostics().pending,2);
  assert.equal(workflow.diagnostics().failed,1);
  local.auth={currentUser:null};
  assert.equal(workflow.diagnostics().available,false);
  assert.equal(await workflow.ready(),false);
  assert.equal(workflow.syncItems().length,0);
  local.auth=progress.auth;
  const stale=workflow.ready('student');
  local.AUTH_STATE_REVISION++;
  local.CURRENT_USER={uid:'other',role:'student',status:'active'};
  release();
  assert.equal(await stale,false);
  assert.equal(await workflow.ready('student'),false);
  assert.equal(workflow.diagnostics().available,false);
  local.CURRENT_USER=progress.CURRENT_USER;
  local.openMediaDb=connect;
  assert.equal(await workflow.ready(),true);
  unreadable=true;
  assert.equal(workflow.diagnostics().available,false);
  assert.equal(await workflow.ready(),false);
  unreadable=false;
  assert.equal(await workflow.ready(),true);
  assert.equal(workflow.diagnostics().pending,2);
  const prior=indexed;
  indexed={...prior,uid:'different'};
  assert.equal(await workflow.ready(),false);
  assert.equal(workflow.diagnostics().available,false);
  indexed=undefined;
  assert.equal(await workflow.ready(),true,'Leitura sem linha em IndexedDB é diferente de falha');
  indexed=prior;
  disk.set(storeKey,'{broken');
  assert.equal(await workflow.startGuidedFromHome(),false);
  assert.equal(disk.get(storeKey),'{broken');
  disk.set(storeKey,saved);
  local.navigator.onLine=false;
  abortWrite=true;
  assert.equal(await workflow.startGuidedFromHome(),true,'Erro de escrita após leitura íntegra permite salvar a cópia alternativa');
  assert.equal(typeof JSON.parse(disk.get(storeKey)).guide.id,'string');
  assert.equal(Object.keys(JSON.parse(disk.get(storeKey)).completions).length,2);
  assert.equal(indexed.revision,4);
  assert.equal(remote.size,0);
}
assert(await api.startGuidedFromHome());
assert.equal(activeScreen,'screen-home','Starting at home must not navigate');
assert.equal(guide().dayId,'day','Prior session selects the next unfinished day');
assert.equal(guide().exerciseId,'first');
await api.syncPending('student');
assert.equal(api.finishExercise(),false,'Cannot advance with no sets logged');
assert.deepEqual(opened.at(-1),['w','first'], 'Registration uses the existing session editor with the prescribed exercise');
activeScreen='screen-day';progress.CUR_DAY='Anterior';
assert.equal(await api.startGuidedWorkout(),false,'The same account cannot start another day');
progress.CUR_DAY='Dia A';
assert(await api.startGuidedWorkout());
{
  // Reproduz a abertura do editor e o retorno sem recarregar a tela do treino.
  const first=exercises[0],lookup=progress.document.getElementById;
  first.name='Supino';first.planned=2;first.catalogItemId='bar';
  first.sessions.push(
    {id:'old',date:'2026-11-10',week:1,performedExerciseItemId:'bar',sets:[{weight:20},{weight:22.5}]},
    {id:'other',date:'2026-11-13',week:1,performedExerciseItemId:'machine',sets:[{weight:91}]},
    {id:'foreign',userId:'other-account',date,week:1,sets:[{weight:89}]},
    {id:'future',date:'2026-11-18',week:1,sets:[{weight:90}]});
  const summary={},panel={querySelector:selector=>selector==='.student-guided-record'?summary:null};
  progress.document.getElementById=id=>id==='student-workout-completion'?panel:lookup(id);
  progress.navigator.onLine=false;
  api.renderStudentDay();
  assert.match(panel.innerHTML,/Série 1 de 2/);
  assert.match(panel.innerHTML,/Última carga.*22,5 kg.*10\/11\/2026/);
  assert.match(panel.innerHTML,/Execução controlada[\s\S]*Registrar série[\s\S]*Descanso entre séries/);
  assert.doesNotMatch(panel.innerHTML,/91 kg|89 kg|90 kg/);
  let onClose;
  progress.MutationObserver=class {constructor(cb){onClose=cb;} observe(){} disconnect(){onClose=null;}};
  assert(api.registerGuided());
  const saved={id:'new',date,week:1,workoutId:'w',exerciseId:'first',performedExerciseItemId:'bar',sets:[{weight:27.5}]};
  first.sessions.push({...saved,sets:[{weight:35}]});
  pendingSeries.push(saved);
  sessionOpen=false;
  onClose();
  assert.equal(onClose,null);
  assert.match(summary.innerHTML,/Série 2 de 2.*27,5 kg/,'A gravação local substitui a projeção antiga sem duplicar a série');
  assert.equal(await api.finishGuided(),false);
  assert.match(messages.at(-1),/3 exercícios por finalizar · 3 séries sem registro\. Supino \(1\)/);
  first.sessions.length=0;pendingSeries.length=0;
  delete first.planned;
  delete progress.MutationObserver;
  progress.document.getElementById=lookup;
  progress.navigator.onLine=true;
}
assert(api.postponeExercise());
assert.match(messages.at(-1),/volte aos aparelhos ocupados logo depois/);
assert.equal(guide().exerciseId,'first','The order changes only after confirmation');
assert(await confirmAction());
assert.equal(guide().exerciseId,'second');
assert.deepEqual(guide().waitingIds,['first']);
assert.deepEqual(guide().order,['second','first','third']);
assert.equal(api.resumeWaitingExercise('third'),false,'Não se pode retomar um exercício que não foi adiado');
assert(await api.resumeWaitingExercise('first'));
assert.deepEqual(guide().order,['first','second','third'],'Voltar ao exercício adiado preserva o restante da fila');
assert.deepEqual(guide().waitingIds,[]);
assert.deepEqual(guide().done,[]);
assert(api.postponeExercise());assert(await confirmAction());
assert.equal(guide().exerciseId,'second');
assert(api.postponeExercise());
assert(await confirmAction());
assert.deepEqual(guide().order,['third','first','second'],'Aparelhos seguidos ocupados não prendem o aluno entre os dois');
assert(api.pauseGuided());
assert.equal(guide().status,'active');
assert(await confirmAction());
assert.equal(guide().status,'paused');
assert.equal(guide().exerciseId,'third');
progress.CURRENT_USER={uid:'other',role:'student',status:'active'};
assert.equal(api.dayState(workout,currentDay),'','The saved guide is scoped to its student');
progress.CURRENT_USER={uid:'student',role:'student',status:'active'};
activeScreen='screen-home';
assert(await api.startGuidedFromHome());
assert.equal(guide().status,'active');

assert.equal(await api.registerGuided(),true);
assert.equal(sessionWeekInput.value,'1','A abertura usa a semana do treino, antes do modal aparecer');
sessionWeekInput.value='3';
const weekChange=api.setSessionWeek(3);
assert.equal(await api.awaitSessionWeek(),true,'Salvar aguarda a escolha de semana do treino guiado');
assert.equal(await weekChange,true);
assert.equal(guide().week,3);
assert.equal(api.currentWeek(workout),3,'O dia e o treino guiado compartilham a semana manual');
assert.equal(guide().exerciseId,'third','Trocar de semana mantém o exercício atual');
sessionOpen=false;
assert.equal(api.sessionWeekOverride(),0);
assert.equal(api.awaitSessionWeek(),null);
pendingSeries.push({id:'different-week',workoutId:'w',exerciseId:'third',week:1,date,sets:[{weight:10,reps:8}]});
exercises[2].sessions.push({id:'different-week',workoutId:'w',exerciseId:'third',week:3,date,sets:[{weight:10,reps:8}]});
assert.equal(api.finishExercise(),false,'A edição local mudou a semana e prevalece sobre a projeção antiga');
exercises[2].sessions.pop();sessionOpen=false;
assert.equal(api.finishExercise(),false,'Uma série de outra semana não dá avanço no treino atual');
sessionOpen=false;
pendingSeries.push({id:'local-guided-series',workoutId:'w',exerciseId:'third',week:3,date:'2026-11-10',
  sets:[{weight:10,reps:8}],createdAt:{seconds:Math.ceil(Date.now()/1000)}});
assert.equal(await api.finishExercise(),true,'Uma série gravada localmente avança sem esperar a nuvem ou o histórico redesenhar');
assert.equal(guide().exerciseId,'first');
progress.exerciseTimerPresets=(exercise,week)=>exercise.id==='first'&&week===3?[20,30]:[60,90];
let timerSeconds=null;
progress.startRestTimer=seconds=>{timerSeconds=seconds;};
api.startGuidedRest(20);
assert.equal(timerSeconds,20,'O descanso acompanha a técnica e a semana do exercício atual');
api.startGuidedRest(90);
assert.equal(timerSeconds,20,'O descanso de outro exercício não pode ser aplicado aqui');
assert.equal(await api.updateGuidedWeekForWorkout(workout,0),true);
assert.equal(guide().week,1,'O modo automático volta à semana calculada pela data');
assert.equal(guide().exerciseId,'third','O exercício da semana anterior é retomado');
assert.equal(guide().done.length,0,'O progresso de outra semana não é reatribuído');
assert.equal(await api.updateGuidedWeekForWorkout(workout,3),true);
assert.equal(guide().done[0],'third','A semana escolhida preserva o seu próprio progresso');
assert.equal(guide().exerciseId,'first');
assert.equal(await api.updateGuidedWeekForWorkout(workout,0),true);
pendingSeries.length=0;

for(const id of ['third','second','first']){
  if(id==='second'){
    assert.equal(guide().exerciseId,'first','Aparelho ocupado volta logo depois do próximo exercício');
    assert(api.postponeExercise(false));
    assert.match(messages.at(-1),/fim do treino/);
    assert(await confirmAction());
  }
  assert.equal(guide().exerciseId,id);
  exercises.find(item=>item.id===id).sessions.push({date:'2026-11-15',week:1,sets:[{weight:10,reps:8}]});
  assert(await api.finishExercise());
}
assert.equal(guide().done.length,3);
progress.navigator.onLine=false;
exercises[0].planned=2;
assert.equal(await api.finishGuided(),false,'Mesmo com a fila concluída, o resumo avisa se faltou uma série');
assert.match(messages.at(-1),/1 série sem registro\. Supino \(1\)/);
exercises[0].sessions[0].sets.push({weight:11,reps:8});
assert(await api.finishGuided());
assert.equal(guide(),null);
assert.equal(Object.values(JSON.parse(stored.get(storeKey)).completions)[0].completedDate,'2026-11-15');
assert.equal(await api.syncPending('student'),false);
assert.equal(api.diagnostics().pending,1);
progress.navigator.onLine=true;
assert.equal(await api.syncPending('student'),true);
assert.equal(remote.size,2);
assert.equal(api.diagnostics().pending,0);
assert.equal(await api.syncPending('student'),true);
assert.equal(remote.size,2);
assert.equal(await api.startGuidedFromHome(),false,'A finished workout is not offered again from Home on the same day');

date='2026-11-16';activeScreen='screen-day';
progress.CUR_DAY='Dia A';
assert.equal(await api.startGuidedWorkout(),false);
assert.equal(guide(),null);
assert.match(messages.at(-1),/último treino que você concluiu/);
assert.match(messages.at(-1),/Dia B/);
const originalCompletion=JSON.stringify(JSON.parse(stored.get(storeKey)).completions);
exercises[0].sessions.push({id:'before-repeat',date,week:1,sets:[{weight:10,reps:8}]});
assert(await confirmAction());
assert.equal(guide().repeat,true);
assert.equal(api.finishExercise(),false,'Earlier series from the same date cannot advance the repeat');
assert.equal(await api.finishGuided(),false);
assert(await confirmAction());
assert.equal(guide(),null);
assert.equal(JSON.stringify(JSON.parse(stored.get(storeKey)).completions),originalCompletion,'Repeating leaves the original cycle completion intact');

progress.CUR_DAY='Anterior';
assert.equal(await api.startGuidedWorkout(),false);
assert.match(messages.at(-1),/sequência planejada pelo treinador.*Dia B/);
activeScreen='screen-home';
await confirmAction();
assert.equal(guide(),null,'Changing screens invalidates the start confirmation');
activeScreen='screen-day';progress.CUR_DAY='Dia B';
assert(await api.startGuidedWorkout(),'The recommended day starts immediately from the day screen');
assert(api.cancelGuided());
assert(guide());
assert(await confirmAction());
assert.equal(guide(),null);
assert.equal(priorExercise.sessions.length,1,'Cancelling does not remove logged series');

progress.CUR_DAY='Anterior';
assert.equal(await api.startGuidedWorkout(),false);
assert(await confirmAction());
assert.equal(await api.finishGuided(),false,'An early end must ask for confirmation');
assert.match(messages.at(-1),/prejudicar sua evolução/);
assert(await confirmAction());
assert.equal(guide(),null);

progress.CUR_DAY='Dia A';
assert.equal(await api.startGuidedWorkout(),false);
assert.match(messages.at(-1),/já concluiu este treino nesta semana/);
assert(await confirmAction());
assert.equal(await api.finishGuided(),false);
assert(await confirmAction());
assert.equal(await api.startGuidedWorkout(),false);
assert.match(messages.at(-1),/último treino que você concluiu/,'A finished repeat becomes the most recent without advancing the cycle');

const math=vm.createContext({Date});
vm.runInContext(['dietVariantForDate','studentMyoRepBand'].map(source).join('\n'),math);
const high={name:'Carbo alto',weekdays:[1]},mid={name:'Carbo médio',weekdays:[3]},low={name:'Carbo baixo',restWeekdays:[0]};
assert.equal(math.dietVariantForDate({variants:[high,mid,low]},'2026-11-15'),low);
assert.equal(math.dietVariantForDate({variants:[high,mid,low]},'2026-11-16'),high);
assert.equal(math.dietVariantForDate({variants:[high,mid,low]},'2026-11-18'),mid);
assert.equal(math.dietVariantForDate({variants:[high,mid,low]},'2026-11-17'),null);
assert.equal(math.dietVariantForDate({variants:[mid,{weekdays:[3]}]},'2026-11-18'),null);
assert.equal(math.studentMyoRepBand({targetMin:5,targetMax:9}),'6–8');
assert.equal(math.studentMyoRepBand({targetMin:9,targetMax:12}),'8–12');
assert.equal(math.studentMyoRepBand({targetMin:10,targetMax:14}),'');

// Exercise the same entry function against every registered screen.
function scrollNode(id){
  const classes=new Set();
  return {id,scrollTop:0,scrollLeft:0,style:{},
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
    scrollTo({top,left,behavior}){assert.equal(behavior,'instant');this.scrollTop=top;this.scrollLeft=left;}};
}
const application=scrollNode('app'),page=scrollNode('page'),frames=[];
const screenIds=[...read('index.html').matchAll(/class="screen(?: active)?" id="([^"]+)"/g)].map(match=>match[1]);
assert(screenIds.length>20);
const screens=screenIds.map(scrollNode);
const navigation=vm.createContext({
  CURRENT_USER:{role:'student'},VIEW_STUDENT:null,MODE:'cloud',NAVIGATION_SEQ:0,
  window:{},console,closeModal(){},closeTrainerProgress(){},canSelfManagePlan:()=>false,finishBoot(){},
  requestAnimationFrame:fn=>frames.push(fn),
  document:{scrollingElement:page,querySelectorAll:()=>screens,getElementById:id=>id==='app'?application:screens.find(node=>node.id===id)}
});
vm.runInContext('const photoObservers=new WeakMap();\n'+['clearSecureImages','isNavigationCurrent','resetScreenScroll','showScreen'].map(source).join('\n'),navigation);
for(const screen of screens){
  for(const node of [page,application,screen]){node.scrollTop=72;node.scrollLeft=12;}
  if(/^(?:screen-trainer(?:-|$)|screen-ts-)/.test(screen.id)){
    assert.equal(navigation.showScreen(screen.id),false,'A student cannot open '+screen.id);
    assert.equal(application.scrollTop,72);
    navigation.CURRENT_USER.role='trainer';
  }
  assert(navigation.showScreen(screen.id));
  navigation.CURRENT_USER.role='student';
  for(const node of [page,application,screen])assert.equal(node.scrollTop+node.scrollLeft,0,screen.id);
  for(const node of [page,application,screen])node.scrollTop=40;
  while(frames.length)frames.shift()();
  for(const node of [page,application,screen])assert.equal(node.scrollTop,40,screen.id+' must preserve scrolling after entry');
}
application.scrollTop=120;
assert.equal(navigation.showScreen(screens[0].id,-1),false);
assert.equal(application.scrollTop,120);

console.log(`PASS student workflow: authenticated report period, guided registration and deferred return, owner-scoped offline retry, diet weekday selection, Myo Reps ranges and ${screenIds.length} screen entries.`);
