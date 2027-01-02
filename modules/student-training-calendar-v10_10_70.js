/* Team Bulls v10.10.70 — Batalha do dia, conclusão do treino e calendário integrado. */
'use strict';
(()=>{
  if(window.__TB_STUDENT_TRAINING_CALENDAR_101070__)return;
  window.__TB_STUDENT_TRAINING_CALENDAR_101070__=true;

  const LOCAL_PREFIX='team_bulls_workout_cycle_v1_';
  const cycleLoads=new Map(),syncFlights=new Map();
  const cycleLoadedAt=new Map();
  const monthCache=new Map();
  let calendarReturn='home',calendarLoadSeq=0,trainerCalendarExerciseReturn=null;
  let guidedEditor=null,guideWeekFlight=null;
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
  const validWeek=value=>Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=8?Number(value):0;
  const currentUser=()=>{try{return CURRENT_USER||null;}catch(error){return null;}};
  const mode=()=>{try{return String(MODE||'');}catch(error){return'';}};
  const localOwner=()=>{try{return String(INACTIVE_UID||LOCAL_OWNER_UID||LOCAL_GUEST_OWNER||'local-guest');}catch(error){return'local-guest';}};
  const ownerUid=()=>currentUser()?.role==='student'?String(currentUser().uid||''):mode()==='local'?localOwner():'';
  function shouldSync(uid){if(mode()==='cloud')return currentUser()?.role==='student'&&currentUser()?.uid===uid&&currentUser()?.status==='active';return mode()==='local'&&ACCESS_MODE==='offline-registered'&&!!uid&&hasCloudLinkedWorkouts();}
  const trainerTargetUid=()=>currentUser()?.role==='trainer'&&VIEW_STUDENT?.uid?String(VIEW_STUDENT.uid):'';
  const calendarUid=()=>currentUser()?.role==='trainer'?trainerTargetUid():ownerUid();
  const cycleStartDate=workout=>validDate(workout?.startDate)?String(workout.startDate):'1970-01-01';
  const cycleKey=(workout)=>String(workout?.id||'')+'|'+cycleStartDate(workout);
  const cleanOwner=value=>String(value||'local-guest').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,128);
  const storageKey=uid=>LOCAL_PREFIX+cleanOwner(uid);
  const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const idFor=(prefix,...parts)=>typeof stableEntityId==='function'?stableEntityId(prefix,...parts):prefix+'_'+parts.map(value=>String(value||'')).join('_').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,100);
  const progressKey=uid=>'workout-progress:'+String(uid);
  const fallbackKey=uid=>'team_bulls_workout_progress_v2_'+encodeURIComponent(uid);
  const guideKey=uid=>'team_bulls_guided_workout_v1_'+encodeURIComponent(uid);
  const snapshots=new Map(),progressLoads=new Map(),verifiedProgress=new Map();
  const sessionRevision=()=>typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
  const usesIndexed=()=>typeof openMediaDb==='function'&&'indexedDB' in window;
  let progressChannel=null;
  try{if(typeof BroadcastChannel==='function')progressChannel=new BroadcastChannel('team-bulls-workout-progress-v2');}catch(error){}
  function readJson(key,check){
    try{
      const raw=localStorage.getItem(key);
      if(raw==null)return null;
      const value=JSON.parse(raw);
      if(isRecord(value))return value;
    }catch(error){}
    if(check)check.available=false;
    return null;
  }
  const isRecord=value=>value&&typeof value==='object'&&!Array.isArray(value);
  const validCopy=(value,uid)=>value?.uid===uid&&Number.isSafeInteger(value.revision)&&value.revision>0&&isRecord(value.states)&&isRecord(value.completions);
  function validGuide(guide,uid){
    return guide?.uid===uid&&guide.id&&validDate(guide.date)&&Array.isArray(guide.done)&&Array.isArray(guide.deferred)?guide:null;
  }
  function progressData(value,uid){
    const owned=records=>Object.fromEntries(Object.entries(isRecord(records)?records:{}).filter(([,item])=>item?.studentUid===uid));
    return {uid,revision:Number(value?.revision)||0,guideRevision:Number(value?.guideRevision)||0,states:owned(value?.states),completions:owned(value?.completions),guide:validGuide(value?.guide,uid),lastFinish:value?.lastFinish?.studentUid===uid?value.lastFinish:null};
  }
  function mergeProgress(latest,other){
    if(latest.revision===other.revision)return latest;
    const merge=(left,right)=>{
      const output={...right,...left};
      for(const [key,record] of Object.entries(right)){
        if(record.pendingSync===false&&left[key]?.pendingSync===true)output[key]=record;
      }
      return output;
    };
    const guideSource=other.guideRevision>latest.guideRevision?other:latest;
    const lastFinish=(other.lastFinish?.completedAtMs||0)>(latest.lastFinish?.completedAtMs||0)?other.lastFinish:latest.lastFinish;
    return {...latest,lastFinish,guide:guideSource.guide,guideRevision:guideSource.guideRevision,states:merge(latest.states,other.states),completions:merge(latest.completions,other.completions)};
  }
  function latestProgress(uid,check,...candidates){
    const valid=candidates.filter(value=>value?.uid===uid&&value.revision>0).sort((a,b)=>b.revision-a.revision);
    if(valid.length)return valid.reduce(mergeProgress);
    return progressData({...readJson(storageKey(uid),check),guide:readJson(guideKey(uid),check)},uid);
  }
  function readLocal(uid,check,...extra){
    if(!uid)return progressData(null,uid);
    const fallback=readJson(fallbackKey(uid),check);
    if(check&&fallback&&!validCopy(fallback,uid))check.available=false;
    return latestProgress(uid,check,...extra,snapshots.get(uid),validCopy(fallback,uid)?progressData(fallback,uid):null);
  }
  async function progressTransaction(uid,write,callback){
    if(!usesIndexed())return null;
    let database;
    try{database=await withTimeout(openMediaDb(),2500,'abrir progresso do treino');}catch(error){return null;}
    if(!database)return null;
    return new Promise(resolve=>{
      let tx,timer,result=null;
      const finish=value=>{clearTimeout(timer);resolve(value);};
      try{
        tx=database.transaction('media',write?'readwrite':'readonly');
        const store=tx.objectStore('media'),key=progressKey(uid),request=store.get(key);
        tx.oncomplete=()=>finish(result);
        tx.onabort=()=>finish(null);
        request.onsuccess=()=>{
          try{
            const value=request.result;
            if(value!==undefined&&!validCopy(value,uid)){tx.abort();return;}
            result=callback(value?progressData(value,uid):null);
            if(write&&result?.next)store.put(result.next,key);
          }catch(error){tx.abort();}
        };
        // Abortar a transação evita confirmar um fallback enquanto a gravação
        // original ainda pode ser aplicada.
        timer=setTimeout(()=>{try{tx.abort();finish(null);}catch(error){if(!write)finish(null);}},2500);
      }catch(error){finish(null);}
    });
  }
  function ensureProgress(uid){
    if(!uid)return Promise.resolve(false);
    const revision=sessionRevision(),running=progressLoads.get(uid);
    if(running&&running.revision===revision)return running.pending;
    // A leitura sem registro é válida. Uma transação que nem chegou a ler não é.
    const pending=progressTransaction(uid,false,indexed=>({indexed})).then(result=>{
      if(revision!==sessionRevision())return false;
      const check={available:!!result||!usesIndexed()};
      const value=readLocal(uid,check,result?.indexed);
      snapshots.set(uid,value);
      if(check.available)verifiedProgress.set(uid,revision);
      else verifiedProgress.delete(uid);
      return check.available;
    }).finally(()=>{if(progressLoads.get(uid)?.pending===pending)progressLoads.delete(uid);});
    progressLoads.set(uid,{revision,pending});
    return pending;
  }
  function ownProgress(uid){
    if(!uid||uid!==ownerUid()||currentUser()?.role==='trainer')return false;
    return mode()!=='cloud'||(typeof auth!=='undefined'&&auth?.currentUser?.uid===uid);
  }
  async function ready(uid=ownerUid()){
    if(!ownProgress(uid))return false;
    const revision=sessionRevision();
    return await ensureProgress(uid)&&revision===sessionRevision()&&ownProgress(uid);
  }
  async function mutateProgress(uid,mutate){
    let observed=null;
    const apply=previous=>{
      const check={available:true};
      observed=readLocal(uid,check,previous);
      if(!check.available)return {status:'unavailable',snapshot:observed};
      const draft={...observed,states:{...observed.states},completions:{...observed.completions}};
      if(!mutate(draft))return {status:'unchanged',snapshot:observed};
      draft.revision=Math.max(Date.now(),observed.revision+1);
      if(draft.guide!==observed.guide)draft.guideRevision=draft.revision;
      return {status:'saved',next:draft};
    };
    let result=await progressTransaction(uid,true,apply);
    if(!result){
      // Se a leitura principal falhou, não substitua um treino que pode estar
      // apenas no IndexedDB. O espelho continua disponível após erro de escrita.
      if(usesIndexed()&&!observed){verifiedProgress.delete(uid);return 'unavailable';}
      result=apply(observed);
      if(result.next){
        try{localStorage.setItem(fallbackKey(uid),JSON.stringify(result.next));}
        catch(error){result={status:'unavailable',snapshot:observed};}
      }
    }
    const next=result.next||result.snapshot;
    snapshots.set(uid,readLocal(uid,null,next));
    if(result.status==='unavailable')verifiedProgress.delete(uid);
    if(result.status==='saved')progressChannel?.postMessage(uid);
    return result.status;
  }
  function matchesGuide(saved,expected){
    return saved?.id===expected?.id&&saved?.revision===expected?.revision;
  }
  function workoutDays(workout){try{return typeof getWorkoutDays==='function'?getWorkoutDays(workout):[];}catch(error){return[];}}
  function legacyInitialWeek(workout){
    try{if(validDate(workout?.startDate)&&typeof v104CycleWeek==='function'&&typeof today==='function')return Math.max(1,Math.min(8,Number(v104CycleWeek(workout.startDate,today()))||1));}catch(error){}
    const weeks=(workout?.exercises||[]).flatMap(exercise=>(exercise.sessions||[]).map(session=>Number(session.week)||0)).filter(week=>week>=1&&week<=8);
    return weeks.length?Math.max(...weeks):1;
  }
  function stateFor(workout,uid=ownerUid()){
    return uid&&workout?.id?readLocal(uid).states[cycleKey(workout)]||null:null;
  }
  function newCycleState(workout,uid){
    return {docId:idFor('wcs',uid,workout.id,cycleStartDate(workout)),studentUid:uid,workoutId:String(workout.id),startDate:cycleStartDate(workout),initialWeek:legacyInitialWeek(workout),pendingSync:shouldSync(uid),syncError:''};
  }
  function completionId(uid,workout,week,day){return idFor('wcomp',uid,workout.id,cycleStartDate(workout),week,day.id);}
  function completionFor(workout,week,day,uid=ownerUid()){
    if(!uid)return null;const data=readLocal(uid);return data.completions[completionId(uid,workout,week,day)]||null;
  }
  function workoutWeekPreference(workout){
    return validWeek(window.TeamBullsWeekSelectionFix?.weekPreference?.(workout));
  }
  function automaticWeek(workout,uid=ownerUid()){
    if(validDate(workout?.startDate))return legacyInitialWeek(workout);
    if(!workout)return 1;const state=stateFor(workout,uid),initial=Math.max(1,Math.min(8,Number(state?.initialWeek)||legacyInitialWeek(workout))),days=workoutDays(workout);
    if(!days.length)return initial;
    const data=readLocal(uid);
    for(let week=initial;week<=8;week++){
      if(days.some(day=>!data.completions[completionId(uid,workout,week,day)]))return week;
    }
    return 8;
  }
  function currentWeek(workout,uid=ownerUid()){
    return workoutWeekPreference(workout)||automaticWeek(workout,uid);
  }
  function isWeekComplete(workout,week,uid=ownerUid()){
    const days=workoutDays(workout);return days.length>0&&days.every(day=>!!completionFor(workout,week,day,uid));
  }
  const cycleReadKey=(uid,workout)=>uid+'|'+sessionRevision()+'|'+cycleKey(workout);
  const confirmedProgress=snapshot=>!!snapshot&&!snapshot.metadata?.fromCache&&!snapshot.metadata?.hasPendingWrites;
  async function queryStudentRecords(collection,uid,workoutId){
    const revision=sessionRevision(),service=db;
    const current=()=>ownProgress(uid)&&revision===sessionRevision()&&mode()==='cloud'&&db===service;
    const byOwner=service.collection(collection).where('studentUid','==',uid);
    let snapshot;
    try{snapshot=await cloudGet(byOwner.where('workoutId','==',workoutId),'progresso do treino');}
    catch(error){
      // Só a ausência de índice justifica consultar outros treinos do mesmo aluno.
      if(!current()||String(error?.code||'').split('/').pop()!=='failed-precondition')throw error;
      snapshot=await cloudGet(byOwner,'progresso do treino');
    }
    // Uma cópia local não confirma nem a entrega nem a ausência do registro.
    const docs=snapshot?.docs;
    if(!current()||!confirmedProgress(snapshot)||!Array.isArray(docs)||!docs.every(confirmedProgress)){
      throw new Error('O servidor ainda não confirmou o progresso do treino.');
    }
    const records=docs.map(doc=>({...doc.data(),id:doc.id}));
    if(records.some(item=>item.studentUid!==uid))throw new Error('Não foi possível confirmar a conta do treino.');
    return records.filter(item=>String(item.workoutId||'')===String(workoutId));
  }
  function syncPending(uid){
    if(mode()!=='cloud'||!shouldSync(uid)||navigator.onLine===false)return Promise.resolve(false);
    const key=uid+'|'+sessionRevision();
    if(syncFlights.has(key))return syncFlights.get(key);
    const task=syncStudentProgress(uid).finally(()=>syncFlights.delete(key));
    syncFlights.set(key,task);
    return task;
  }
  async function syncStudentProgress(uid){
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const current=()=>mode()==='cloud'&&shouldSync(uid)&&(revision===null||revision===AUTH_STATE_REVISION)&&auth?.currentUser?.uid===uid;
    if(!await ready(uid)||!current())return false;
    const data=readLocal(uid),lookups=new Map();
    let ok=true;
    for(const [bucket,collection] of [['states','workoutCycleStates'],['completions','workoutCompletions']]){
      for(const [key,record] of Object.entries(data[bucket])){
        if(!record?.pendingSync)continue;
        if(!current())return false;
        const cycle={studentUid:uid,workoutId:record.workoutId,startDate:record.startDate};
        const completion=bucket==='completions';
        const id=completion?key:record.docId;
        const lookupKey=collection+'|'+record.workoutId;
        const changes={};
        try{
          // A leitura direta de um doc ainda inexistente falha pelas regras de propriedade.
          // A consulta restrita ao dono permite distinguir ausência de falta de acesso.
          if(!lookups.has(lookupKey))lookups.set(lookupKey,queryStudentRecords(collection,uid,record.workoutId));
          const rows=await lookups.get(lookupKey);
          if(!current())return false;
          const belongs=saved=>saved.studentUid===uid&&saved.workoutId===record.workoutId&&saved.startDate===record.startDate&&
            (!completion||(Number(saved.week)===Number(record.week)&&saved.dayId===record.dayId));
          const existing=rows.find(belongs);
          if(!existing){
            const details=completion?{week:record.week,dayId:record.dayId,dayName:record.dayName,completedDate:record.completedDate}:{initialWeek:record.initialWeek};
            await cloudWrite(db.collection(collection).doc(id).set({...cycle,...details,createdAt:firebase.firestore.FieldValue.serverTimestamp()}),'sincronizar progresso do treino');
          }else if(!completion)changes.initialWeek=Math.max(1,Math.min(8,Number(existing.initialWeek)||record.initialWeek));
          Object.assign(changes,{pendingSync:false,syncError:''});
        }catch(error){changes.syncError=String(error?.message||error).slice(0,180);ok=false;}
        if(!current())return false;
        const saved=await mutateProgress(uid,draft=>{
          const entry=draft[bucket][key];
          if(!current()||!entry?.pendingSync)return false;
          draft[bucket][key]={...entry,...changes};return true;
        });
        if(saved==='unavailable')ok=false;
      }
    }
    return ok;
  }
  async function loadCycleData(workout,uid=ownerUid()){
    if(!ownProgress(uid)||!workout?.id)return false;
    const key=cycleReadKey(uid,workout);
    if(cycleLoads.has(key))return cycleLoads.get(key);
    if(Date.now()-(cycleLoadedAt.get(key)||0)<60000)return true;
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const current=()=>ownProgress(uid)&&revision===sessionRevision();
    const promise=(async()=>{
      if(!await ready(uid)||!current())return false;
      if(mode()!=='cloud'||navigator.onLine===false)return true;
      try{
        const [states,completions]=await Promise.all([
          queryStudentRecords('workoutCycleStates',uid,workout.id),
          queryStudentRecords('workoutCompletions',uid,workout.id)
        ]);
        if(!current()||mode()!=='cloud')return false;
        const startDate=cycleStartDate(workout),cloudState=states.find(item=>item.studentUid===uid&&item.startDate===startDate);
        const days=new Map(workoutDays(workout).map(day=>[String(day.id),day]));
        const saved=await mutateProgress(uid,local=>{
          if(!current()||mode()!=='cloud')return false;
          const cycle=cycleKey(workout);
          if(cloudState){
            local.states[cycle]={...newCycleState(workout,uid),docId:cloudState.id,initialWeek:Math.max(1,Math.min(8,Number(cloudState.initialWeek)||1)),pendingSync:false};
          }else local.states[cycle]??=newCycleState(workout,uid);
          for(const saved of completions){
            const day=days.get(String(saved.dayId)),week=Number(saved.week);
            if(saved.studentUid!==uid||saved.startDate!==startDate||!validDate(saved.completedDate)||!day||!Number.isInteger(week)||week<1||week>8)continue;
            const id=completionId(uid,workout,week,day);
            local.completions[id]={studentUid:uid,workoutId:String(workout.id),startDate,week,dayId:String(day.id),dayName:String(saved.dayName||day.name),completedDate:saved.completedDate,completedAtMs:local.completions[id]?.completedAtMs||(typeof createdMillis==='function'?createdMillis(saved.createdAt):0),pendingSync:false,syncError:''};
          }
          if(local.guide?.cycle===cycle&&!local.guide.repeat){
            const day=days.get(local.guide.dayId);
            if(day&&local.completions[completionId(uid,workout,local.guide.week,day)])local.guide=null;
          }
          return true;
        });
        if(saved!=='saved'||!current())return false;
        cycleLoadedAt.set(key,Date.now());
        void syncPending(uid).catch(()=>{});
        return true;
      }catch(error){
        console.warn('Falha ao carregar o progresso do ciclo',error);
        return false;
      }
    })();
    cycleLoads.set(key,promise);try{return await promise;}finally{cycleLoads.delete(key);}
  }
  function studentCanComplete(uid){
    const user=currentUser();if(user?.role==='student'&&user.status==='active'&&user.uid===uid)return true;
    if(mode()==='local'&&ACCESS_MODE==='local-guest')return true;
    if(mode()==='local'&&ACCESS_MODE==='offline-registered'&&uid&&hasCloudLinkedWorkouts())return true;
    return false;
  }
  function setCompletionPanel(workout,day,uid){
    const host=document.getElementById('student-workout-completion');if(!host||!workout||!day)return;
    renderStudentScheduleNotice(workout,day,uid);
    const guide=readGuide(uid),week=sameDay(guide,workout,day)?guide.week:currentWeek(workout,uid);
    const state=stateFor(workout,uid),record=completionFor(workout,week,day,uid),days=workoutDays(workout),done=days.filter(item=>completionFor(workout,week,item,uid)).length;
    const canWrite=studentCanComplete(uid),allDone=isWeekComplete(workout,week,uid),cycleDone=week===8&&allDone;
    const pending=Object.values(readLocal(uid).completions).filter(item=>item.workoutId===String(workout.id)&&item.startDate===cycleStartDate(workout)&&item.pendingSync);
    const needsRetry=!!(pending.length||state?.pendingSync);
    const status=record?.pendingSync
      ?(record.syncError?'Dia concluído neste aparelho · falha na sincronização':'Dia concluído neste aparelho · aguardando sincronização')
      :record?(mode()==='cloud'?'Dia concluído nesta semana · sincronizado':'Dia concluído nesta semana')
      :state?.syncError?'Não foi possível carregar ou sincronizar o progresso.':state?.pendingSync?'Progresso salvo neste aparelho · aguardando sincronização':'';
    const pendingNote=pending.length&&!record?.pendingSync?`<div class="workout-completion-status pending">${pending.length} confirmação(ões) aguardando sincronização</div>`:'';
    const start=guide
      ?(sameDay(guide,workout,day)?guidedPanel(guide):`<p class="student-guided-context">Você já tem um treino iniciado.</p>${guideButton('Abrir treino iniciado','showFullDay()')}`)
      :canWrite&&exercisesForDay(workout,day.name).length?guideButton('Iniciar treino','startGuidedWorkout()',true):'';
    const content=`<div class="workout-completion-progress">
      <div class="workout-completion-head"><div><span>PROGRESSO DO CICLO</span><strong>${cycleDone?'Ciclo de 8 semanas concluído':`Semana ${week} de 8`}</strong></div><span class="workout-completion-count">${done}/${days.length} dias</span></div>
      <div class="workout-completion-track"><span style="width:${days.length?Math.round(done/days.length*100):0}%"></span></div>
      ${status?`<div class="workout-completion-status ${needsRetry?'pending':''}" role="status">${escapeHtml(status)}</div>`:''}
      ${!canWrite?'<div class="workout-completion-status">Somente leitura</div>':''}${pendingNote}
      ${canWrite&&needsRetry?'<button class="workout-completion-retry" type="button" onclick="TeamBullsWorkoutCompletion.retrySync()">TENTAR SINCRONIZAR</button>':''}
    </div>${start?`<div class="student-workout-start">${start}</div>`:''}`;
    renderBattleContent(host,content);
  }
  function renderStudentDay(){
    const host=document.getElementById('student-workout-completion');if(!host)return;
    let workout=null,dayName='',uid=ownerUid();try{if(typeof CUR_WORKOUT!=='undefined')workout=getW(CUR_WORKOUT);dayName=String(CUR_DAY||'');}catch(error){}
    const day=workoutDays(workout).find(item=>String(item.name)===dayName||normalizedDay(item.name)===normalizedDay(dayName));
    if(!workout||!day){host.innerHTML='';renderStudentScheduleNotice(null,null,uid);return;}
    const before=currentWeek(workout,uid);try{LAST_SESSION_WEEK=before;}catch(error){}
    setCompletionPanel(workout,day,uid);
    const active=uid?homeWorkout():null;
    const loads=[loadCycleData(workout,uid)];
    if(active&&String(active.id)!==String(workout.id))loads.push(loadCycleData(active,uid));
    Promise.all(loads).then(()=>{
      if(document.getElementById('student-workout-completion')!==host||ownerUid()!==uid||String(CUR_WORKOUT)!==String(workout.id)||normalizedDay(CUR_DAY)!==normalizedDay(day.name))return;
      const after=currentWeek(workout,uid);try{LAST_SESSION_WEEK=after;}catch(error){}
      setCompletionPanel(workout,day,uid);
      if(after!==before&&document.getElementById('screen-day')?.classList.contains('active'))setTimeout(()=>{if(typeof renderDay==='function')renderDay();},0);
    });
  }
  function normalizedDay(value){try{return normalizedName(value);}catch(error){return String(value||'').trim().toLowerCase();}}
  async function completeDay({uid,workout,day,week,guide}){
    if(!guide||!workout||!day||!uid||!studentCanComplete(uid)){showToast('Esta confirmação exige uma conta ativa ou um plano local editável.',true);return false;}
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const id=completionId(uid,workout,week,day),action='complete-day:'+id;
    const current=()=>ownerUid()===uid&&studentCanComplete(uid)&&(revision===null||revision===AUTH_STATE_REVISION);
    if(!beginAction(action))return false;
    try{
      const saved=await mutateProgress(uid,draft=>{
        if(!current()||!matchesGuide(draft.guide,guide))return false;
        // A conclusão e o encerramento do guia sobrevivem juntos à reabertura do app.
        draft.states[cycleKey(workout)]??=newCycleState(workout,uid);
        const completedAtMs=Math.max(Date.now(),(draft.lastFinish?.completedAtMs||0)+1);
        const finished={studentUid:uid,workoutId:String(workout.id),startDate:cycleStartDate(workout),week,dayId:String(day.id),dayName:String(day.name),completedDate:today(),completedAtMs};
        draft.completions[id]??={...finished,pendingSync:shouldSync(uid),syncError:''};
        draft.lastFinish=finished;
        draft.guide=null;
        return true;
      });
      if(!current())return false;
      if(saved==='unavailable'){showToast('O aparelho não conseguiu guardar a conclusão. Tente concluir novamente.',true);return false;}
      refreshBattleScreens();
      if(saved!=='saved')return false;
      if(activeScreenId()==='screen-day'&&CUR_WORKOUT===workout.id&&normalizedDay(CUR_DAY)===normalizedDay(day.name))renderStudentDay();
      monthCache.clear();
      showToast(guide.repeat?'✓ Repetição encerrada':readLocal(uid).completions[id]?.pendingSync?'✓ Treino concluído neste aparelho · sincronização pendente':'✓ Treino concluído');
      if(mode()==='cloud')void syncPending(uid).then(ok=>{
        if(ok&&current()&&readLocal(uid).completions[id]?.pendingSync)return syncPending(uid);
      }).then(()=>{if(current())refreshBattleScreens();}).catch(()=>{});
      return true;
    }finally{
      endAction(action);
    }
  }
  async function retrySync(){
    const uid=ownerUid(),button=document.querySelector('#student-workout-completion .workout-completion-retry');
    if(!uid||mode()!=='cloud'||navigator.onLine===false){
      showToast('Conecte-se ao app com sua conta para sincronizar o treino salvo.',true);return false;
    }
    if(button){button.disabled=true;button.textContent='SINCRONIZANDO…';}
    const revision=sessionRevision(),synced=await syncPending(uid);
    if(revision!==sessionRevision()||!ownProgress(uid))return false;
    for(const key of cycleLoadedAt.keys())if(key.startsWith(uid+'|'))cycleLoadedAt.delete(key);
    if(activeScreenId()==='screen-day')renderStudentDay();
    monthCache.clear();
    if(activeScreenId()==='screen-calendar')void loadCalendarMonth();
    showToast(synced?'✓ Progresso do treino sincronizado':'O progresso continua salvo neste aparelho. Tente sincronizar de novo.',!synced);
    return synced;
  }
  function diagnostics(){
    const uid=ownerUid(),unknown={available:false,pending:0,failed:0};
    if(!ownProgress(uid)||progressLoads.has(uid)||verifiedProgress.get(uid)!==sessionRevision())return unknown;
    const check={available:true},data=readLocal(uid,check);
    if(!check.available)return unknown;
    const pending=[...Object.values(data.states),...Object.values(data.completions)].filter(item=>item?.pendingSync);
    return {available:true,pending:pending.length,failed:pending.filter(item=>!!item.syncError).length};
  }

  function readGuide(uid=ownerUid()){
    return uid&&currentUser()?.role!=='trainer'?readLocal(uid).guide:null;
  }
  async function saveGuide(uid,current,next,completionKey=''){
    if(!uid||ownerUid()!==uid)return false;
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const sameOwner=()=>ownerUid()===uid&&studentCanComplete(uid)&&(revision===null||revision===AUTH_STATE_REVISION);
    const result=await mutateProgress(uid,draft=>{
      if(!sameOwner()||!matchesGuide(draft.guide,current))return false;
      if(completionKey){
        const workout=getW(next.workoutId);
        if(!workout||cycleKey(workout)!==next.cycle||!!draft.completions[completionKey]!==!!next.repeat)return false;
        draft.states[next.cycle]??=newCycleState(workout,uid);
      }
      draft.guide=next?{...next,revision:(current?.revision??0)+1}:null;
      return true;
    });
    if(!sameOwner())return false;
    if(result==='unavailable'){showToast('O armazenamento do aparelho está indisponível. Tente novamente.',true);return false;}
    refreshBattleScreens();
    if(result==='unchanged'){
      showToast('O progresso mudou. Confira o dia atual antes de continuar.',true);return false;
    }
    if(next?.status==='active'&&(!current||current.status==='paused'||next.exerciseId!==current.exerciseId)){
      document.querySelector('.screen.active .student-guided-card h3')?.focus({preventScroll:true});
    }
    return true;
  }
  function sameDay(guide,workout,day){
    return !!(guide&&workout&&day&&guide.cycle===cycleKey(workout)&&guide.dayId===String(day.id));
  }
  function guideContext(guide=readGuide()){
    if(!guide)return null;
    const workout=getW(guide.workoutId),day=workoutDays(workout).find(day=>String(day.id)===guide.dayId);
    if(!sameDay(guide,workout,day))return null;
    const exercises=exercisesForDay(workout,day.name);
    const remaining=exercises.filter(item=>!guide.done.includes(String(item.id)));
    const pending=new Map(remaining.map(item=>[String(item.id),item]));
    const order=Array.isArray(guide.order)?guide.order:[
      ...remaining.filter(item=>!guide.deferred.includes(String(item.id))).map(item=>String(item.id)),
      ...guide.deferred
    ];
    const queue=[];
    for(const id of [guide.exerciseId,...order]){
      if(!pending.has(id))continue;
      queue.push(pending.get(id));pending.delete(id);
    }
    queue.push(...pending.values());
    const exercise=queue[0];
    return {uid:guide.uid,workout,day,week:guide.week,guide,exercises,remaining,queue,exercise};
  }
  function canUseGuide(guide){return !!guide&&studentCanComplete(guide.uid)&&ownerUid()===guide.uid;}
  function dayState(workout,day){
    const guide=readGuide();
    return sameDay(guide,workout,day)?guide.status:'';
  }
  function homeWorkout(){
    const workouts=getWorkouts()||[],activeId=activeWorkoutId(workouts);
    return workouts.find(workout=>String(workout.id)===activeId);
  }
  function homeTraining(workout,uid,date){
    if(!workout)return {status:'empty'};
    if(validDate(workout.startDate)&&date<workout.startDate)return {status:'future'};
    const days=workoutDays(workout),week=currentWeek(workout,uid),cycleStart=cycleStartDate(workout),data=readLocal(uid);
    const completions=Object.values(data.completions).filter(item=>item.workoutId===String(workout.id)&&item.startDate===cycleStart&&item.completedDate<=date);
    const manual=!!workoutWeekPreference(workout);
    const completedToday=completions.find(item=>item.completedDate===date&&(!manual||Number(item.week)===week));
    if(completedToday)return {status:'today-complete',workout,week,day:days.find(day=>String(day.id)===String(completedToday.dayId))};
    const ordered=days.map(day=>{
      const exercises=exercisesForDay(workout,day.name);
      let latest='';
      for(const exercise of exercises)for(const session of exercise.sessions||[]){
        const written=String(session?.date||'');
        if(Number(session?.week)===week&&session?.sets?.length&&written>=cycleStart&&written<=date&&written>latest)latest=written;
      }
      return {day,exercises,latest,record:data.completions[completionId(uid,workout,week,day)]};
    });
    const available=item=>item.exercises.length&&!item.record;
    const underway=ordered.find(item=>available(item)&&item.latest===date);
    if(underway)return {status:'ready',workout,week,day:underway.day};
    const prior=ordered.map((item,index)=>{
      const lastCompletion=completions.filter(record=>String(record.dayId)===String(item.day.id)).reduce((last,record)=>record.completedDate>last?record.completedDate:last,'');
      return {index,date:lastCompletion>item.latest?lastCompletion:item.latest};
    }).sort((a,b)=>b.date.localeCompare(a.date)||b.index-a.index)[0];
    const pivot=prior?.date?prior.index+1:0;
    const next=[...ordered.slice(pivot),...ordered.slice(0,pivot)].find(available);
    const weekday=(new Date(date+'T12:00:00').getDay()+6)%7;
    const weekdays=workout.trainingRecommendations?.weekdays;
    const rest=Array.isArray(weekdays)&&weekdays.length&&!weekdays.includes(weekday);
    return next?{status:rest?'rest':'ready',workout,week,day:next.day}:{status:ordered.some(item=>item.exercises.length)?(week===8?'cycle-complete':'week-complete'):'empty',week};
  }
  function matchesScheduledDay(plan,workout,day){
    return !!plan.workout&&!!plan.day&&String(plan.workout.id)===String(workout.id)&&String(plan.day.id)===String(day.id);
  }
  function renderStudentScheduleNotice(workout,day,uid){
    let notice=document.getElementById('student-day-schedule-notice');
    const planned=workout&&day&&uid&&currentUser()?.role!=='trainer'&&snapshots.has(uid)
      ?homeTraining(homeWorkout(),uid,today()):null;
    const show=planned?.day&&['ready','today-complete'].includes(planned.status)&&!matchesScheduledDay(planned,workout,day);
    if(!show){
      if(notice){notice.hidden=true;renderBattleContent(notice,'');}
      return;
    }
    if(!notice){
      const summary=document.getElementById('student-day-summary');
      if(!summary)return;
      notice=document.createElement('div');
      notice.id='student-day-schedule-notice';
      notice.className='student-day-schedule-notice';
      notice.setAttribute('role','status');
      summary.before(notice);
    }
    const detail=planned.status==='today-complete'?'Treino de hoje já concluído':'Programado para hoje';
    const description=String(planned.workout.id)!==String(workout.id)
      ?planned.workout.name+' · '+planned.day.name:planned.day.name;
    notice.hidden=false;
    renderBattleContent(notice,'<strong>Este não é o treino de hoje.</strong><span>'+detail+' · '+escapeHtml(description)+'</span>');
  }
  function beginGuide(workout,day,uid,week,repeat=false){
    if(!studentCanComplete(uid)||readGuide(uid)||!workout||!day||(!repeat&&completionFor(workout,week,day,uid)))return false;
    if(validDate(workout.startDate)&&today()<workout.startDate){showToast('Este protocolo ainda não começou.',true);return false;}
    const exercises=exercisesForDay(workout,day.name),first=exercises[0];
    if(!first){showToast('Este dia ainda não tem exercícios prescritos.',true);return false;}
    const date=today(),startedAt=Date.now(),priorSessions=repeat?exercises.flatMap(exercise=>(exercise.sessions||[])
      .filter(session=>session.date===date&&Number(session.week)===week&&session.id).map(session=>String(session.id))):[];
    const weekMode=workoutWeekPreference(workout)?'manual':'automatic';
    return saveGuide(uid,null,{id:idFor('guide',uid,startedAt),uid,workoutId:workout.id,dayId:String(day.id),cycle:cycleKey(workout),week,weekMode,date,startedAt,done:[],deferred:[],exerciseId:String(first.id),status:'active',repeat,priorSessions},completionId(uid,workout,week,day));
  }
  async function startGuidedFromHome(allowRest=false){
    const uid=ownerUid();
    const loaded=await ready(uid);
    if(!ownProgress(uid)||activeScreenId()!=='screen-home')return false;
    if(!loaded){showToast('Não foi possível ler o progresso neste aparelho. Tente iniciar novamente.',true);return false;}
    if(readGuide(uid))return resumeGuided();
    const workout=homeWorkout();
    if(!workout||!studentCanComplete(uid)||!beginAction('begin-guided'))return false;
    try{
      await loadCycleData(workout,uid);
      if(ownerUid()!==uid||activeScreenId()!=='screen-home'||homeWorkout()?.id!==workout.id)return false;
      const plan=homeTraining(homeWorkout(),uid,today());
      if(plan.status!=='ready'&&!(allowRest&&plan.status==='rest')){refreshHomeSummary();return false;}
      return await beginGuide(plan.workout,plan.day,uid,plan.week);
    }finally{endAction('begin-guided');}
  }
  function workoutStartDecision(workout,day,uid,date){
    const week=currentWeek(workout,uid),repeat=!!completionFor(workout,week,day,uid);
    const progress=readLocal(uid);
    const completions=[...Object.values(progress.completions),progress.lastFinish].filter(record=>validDate(record?.completedDate)&&record.completedDate<=date);
    const recent=completions.sort((a,b)=>b.completedDate.localeCompare(a.completedDate)||(Number(b.completedAtMs)||0)-(Number(a.completedAtMs)||0))[0];
    const last=recent&&recent.workoutId===String(workout.id)&&recent.startDate===cycleStartDate(workout)&&recent.dayId===String(day.id);
    const planned=homeTraining(homeWorkout(),uid,date);
    const samePlan=matchesScheduledDay(planned,workout,day);
    const recommendation=planned.status==='ready'&&!samePlan?` O treino recomendado agora é “${planned.day.name}”.`:'';
    let warning=null;
    if(last){
      warning=['Repetir o último treino?',`Este foi o último treino que você concluiu.${recommendation} Deseja repetir mesmo assim?`];
    }else if(repeat){
      warning=['Repetir um treino já concluído?',`Você já concluiu este treino nesta semana.${recommendation} Deseja repetir mesmo assim?`];
    }else if(planned.status==='rest'){
      warning=['Treinar no dia de descanso?', 'Hoje é um dia de descanso recomendado pelo treinador. Deseja iniciar este treino mesmo assim?'];
    }else if(planned.status==='today-complete'){
      warning=['Iniciar outro treino hoje?', 'O treino programado para hoje já foi concluído. Deseja iniciar outro treino mesmo assim?'];
    }else if(!samePlan){
      warning=['Treino fora da sequência recomendada',`Iniciar este treino pode alterar a sequência planejada pelo treinador.${recommendation} Deseja continuar mesmo assim?`];
    }
    return {week,repeat,warning};
  }
  async function startGuidedWorkout(){
    const uid=ownerUid(),workout=getW(CUR_WORKOUT),dayName=String(CUR_DAY||'');
    const authRevision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const navigation=typeof NAVIGATION_SEQ==='number'?NAVIGATION_SEQ:null;
    const current=()=>ownerUid()===uid&&CUR_WORKOUT===workout?.id&&CUR_DAY===dayName&&activeScreenId()==='screen-day'&&
      (authRevision===null||authRevision===AUTH_STATE_REVISION)&&(navigation===null||navigation===NAVIGATION_SEQ);
    const loaded=await ready(uid);
    if(!current()||!ownProgress(uid))return false;
    if(!loaded){showToast('Não foi possível ler o progresso neste aparelho. Tente iniciar novamente.',true);return false;}
    const day=workoutDays(workout).find(item=>normalizedDay(item.name)===normalizedDay(dayName)),guide=readGuide(uid);
    if(guide)return sameDay(guide,workout,day)?resumeGuided():false;
    if(!day||!studentCanComplete(uid)||!beginAction('begin-guided'))return false;
    const context=()=>{
      const latest=getW(workout.id),latestDay=workoutDays(latest).find(item=>item.id===day.id);
      return current()&&latestDay&&cycleKey(latest)===cycleKey(workout)?{latest,latestDay}:null;
    };
    try{
      const active=homeWorkout();
      await Promise.all([loadCycleData(workout,uid),active&&active.id!==workout.id?loadCycleData(active,uid):null]);
      const selected=context();
      if(!selected||readGuide(uid))return false;
      const date=today(),decision=workoutStartDecision(selected.latest,selected.latestDay,uid,date);
      if(!decision.warning)return await beginGuide(selected.latest,selected.latestDay,uid,decision.week);
      showConfirm(...decision.warning,async()=>{
        const fresh=context();
        if(!fresh||!studentCanComplete(uid))return true;
        if(readGuide(uid)||today()!==date||JSON.stringify(workoutStartDecision(fresh.latest,fresh.latestDay,uid,date))!==JSON.stringify(decision)){
          showToast('A programação mudou. Toque em Iniciar treino para conferir novamente.',true);return true;
        }
        if(!beginAction('begin-guided'))return false;
        try{return await beginGuide(fresh.latest,fresh.latestDay,uid,decision.week,decision.repeat);}
        finally{endAction('begin-guided');}
      });
      return false;
    }finally{endAction('begin-guided');}
  }
  function resumeGuided(){
    const guide=readGuide();
    if(!canUseGuide(guide)||!guideContext(guide))return false;
    if(guide.status==='active'){refreshBattleScreens();return true;}
    return saveGuide(guide.uid,guide,{...guide,status:'active'});
  }
  function guideWeekMode(guide,workout){
    return guide.weekMode||(workoutWeekPreference(workout)?'manual':'automatic');
  }
  function weekProgress(guide){
    const {done,deferred,exerciseId,order,occupied,waitingIds}=guide;
    return {done,deferred,exerciseId,order,occupied,waitingIds};
  }
  function createdAtMillis(session){
    const stamp=session?.createdAt;
    if(typeof stamp?.toMillis==='function')return stamp.toMillis();
    if(stamp instanceof Date)return stamp.getTime();
    return Number(stamp?.seconds)*1000+(Number(stamp?.nanoseconds)||0)/1e6;
  }
  function exerciseSessions(context,queued){
    const api=window.TeamBullsSessionPerformance;
    const belongs=session=>session&&(!session.userId||session.userId===context.uid)&&
      (!session.workoutId||String(session.workoutId)===String(context.workout.id))&&
      (!session.exerciseId||String(session.exerciseId)===String(context.exercise.id));
    // Uma edição pendente pode já ter mudado semana, data ou carga enquanto a
    // projeção do histórico ainda guarda a cópia antiga da mesma sessão.
    const projected=(context.exercise?.sessions||[]).filter(belongs);
    const pending=(queued||api?.sessions?.(context.uid)||[]).filter(session=>session.workoutId&&session.exerciseId&&belongs(session));
    const changed=new Set(pending.map(session=>session.id));
    const rows=[...projected.filter(session=>!session.id||!changed.has(session.id)),...pending];
    return api?.filterDeleted?.(rows,context.uid)||rows;
  }
  // O indicador, o avanço e o encerramento devem reconhecer exatamente os mesmos registros.
  function guidedSetCount(guide,sessions){
    const date=today(),prior=new Set(guide.priorSessions||[]);
    let count=0;
    for(const session of sessions){
      if(validDate(session.date)&&session.date<=date&&Number(session.week)===Number(guide.week)&&
        Array.isArray(session.sets)&&!prior.has(String(session.id))&&
        (session.date>=guide.date||createdAtMillis(session)>=guide.startedAt))count+=session.sets.length;
    }
    return count;
  }
  function guidedLastLoad(sessions,exercise,variant){
    const id=String((variant?variant.id:exercise.catalogItemId)||''),name=normalizedName(variant?.name||exercise.name);
    const date=today();
    let last=null;
    for(const session of sessions){
      if(!validDate(session.date)||session.date>date||!Array.isArray(session.sets))continue;
      const performedId=String(session.performedExerciseItemId||session.variantId||'');
      const performedName=session.performedExerciseName||session.variantName||session.exerciseName;
      if(performedId?id!==performedId:normalizedName(performedName||exercise.name)!==name)continue;
      const time=createdAtMillis(session)||Number(session.createdAtMs)||0;
      if(last&&(session.date<last.date||session.date===last.date&&time<last.time))continue;
      for(let i=session.sets.length-1;i>=0;i--){
        const weight=session.sets[i]?.weight;
        if(weight==null||String(weight).trim()===''||!Number.isFinite(Number(weight))||Number(weight)<0)continue;
        last={date:session.date,time,weight:Number(weight)};
        break;
      }
    }
    return last;
  }
  function guidedRecord(context,variant,sets){
    const rows=exerciseSessions(context),logged=guidedSetCount(context.guide,rows);
    const load=guidedLastLoad(rows,context.exercise,variant);
    const count=logged===1?'1 série registrada':logged+' séries registradas';
    const progress=logged<sets.length?'Série '+(logged+1)+' de '+sets.length:
      logged?count:'Registre o que conseguiu realizar';
    const previous=load?'Última carga · <strong>'+String(load.weight).replace('.',',')+' kg</strong> · '+escapeHtml(fmt(load.date)):'Sem carga anterior nesta variação';
    return '<strong>'+progress+'</strong><span>'+previous+'</span>';
  }
  async function persistGuideWeek(context,week,automatic,focusedExerciseId){
    const {guide,workout,day,exercises}=context;
    if(!canUseGuide(guide)||!validWeek(week))return false;
    const weekMode=automatic?'automatic':'manual',sameWeek=Number(guide.week)===week;
    if(sameWeek&&guideWeekMode(guide,workout)===weekMode)return true;
    const savedWeeks={...guide.savedWeeks,[guide.week]:weekProgress(guide)};
    const saved=sameWeek?weekProgress(guide):savedWeeks[week];
    const requested=focusedExerciseId??saved?.exerciseId??String(context.exercise?.id||'');
    const nextExercise=requested&&!saved?.done.includes(requested)?requested:saved?.exerciseId||'';
    const progress=saved||{done:[],deferred:guide.deferred,order:guide.order,occupied:guide.occupied,waitingIds:guide.waitingIds};
    const repeat=!!completionFor(workout,week,day,guide.uid);
    const priorSessions=new Set(guide.priorSessions||[]);
    if(repeat&&!sameWeek)for(const item of exercises)for(const session of item.sessions||[]){
      if(session.id&&Number(session.week)===week&&!(createdAtMillis(session)>=guide.startedAt))priorSessions.add(String(session.id));
    }
    const next={...guide,...progress,exerciseId:nextExercise,week,weekMode,savedWeeks,repeat,priorSessions:[...priorSessions]};
    if(!await saveGuide(guide.uid,guide,next,completionId(guide.uid,workout,week,day)))return false;
    window.TeamBullsWeekSelectionFix?.setWorkoutWeek?.(workout,automatic?0:week);
    return true;
  }
  function switchGuideWeek(context,week,automatic,focusedExerciseId){
    const {guide}=context,previous=guideWeekFlight?.id===guide.id?guideWeekFlight.promise:null;
    const flight={id:guide.id,promise:null};
    const run=()=>{
      const latest=guideContext();
      if(latest?.guide.id!==guide.id||latest.uid!==guide.uid)return false;
      return persistGuideWeek(latest,week,automatic,focusedExerciseId);
    };
    flight.promise=Promise.resolve(previous).then(run).catch(error=>{
      console.warn('Falha ao trocar a semana do treino',error);
      return false;
    }).finally(()=>{if(guideWeekFlight===flight)guideWeekFlight=null;});
    guideWeekFlight=flight;
    return flight.promise;
  }
  function afterGuideWeekChange(action){
    const flight=guideWeekFlight,guide=readGuide();
    if(!flight||flight.id!==guide?.id)return null;
    const screen=activeScreenId(),navigation=typeof NAVIGATION_SEQ==='number'?NAVIGATION_SEQ:null;
    return flight.promise.then(ok=>ok&&ownerUid()===guide.uid&&readGuide()?.id===guide.id&&screen===activeScreenId()&&
      (navigation===null||navigation===NAVIGATION_SEQ)?action():false);
  }
  function updateGuidedWeekForWorkout(workout,week){
    const context=guideContext();
    if(!context||cycleKey(workout)!==context.guide.cycle)return null;
    return switchGuideWeek(context,week===0?automaticWeek(workout,context.uid):validWeek(week),week===0);
  }
  async function selectGuidedWeek(select){
    const context=guideContext();
    if(!context||select.disabled)return false;
    const automatic=select.value==='auto',week=automatic?automaticWeek(context.workout,context.uid):validWeek(select.value);
    select.disabled=true;
    try{return await switchGuideWeek(context,week,automatic);}
    finally{
      if(select.isConnected){
        const guide=readGuide();
        if(guide?.id===context.guide.id)select.value=guideWeekMode(guide,context.workout)==='automatic'?'auto':String(guide.week);
        select.disabled=false;
      }
    }
  }
  function editorForOpenSession(){
    const editor=guidedEditor;
    if(!editor||ownerUid()!==editor.uid||(editor.authRevision!==null&&AUTH_STATE_REVISION!==editor.authRevision))return null;
    if(editor.opening)return editor;
    const modal=document.getElementById('modal-session');
    return modal?.classList.contains('open')&&String(SESSION_WID)===editor.workoutId&&String(SESSION_EID)===editor.exerciseId&&
      (typeof SESSION_CREATE_ID==='undefined'||SESSION_CREATE_ID===editor.createId)?editor:null;
  }
  function currentEditorContext(editor){
    const context=guideContext();
    return context?.guide.id===editor.guideId&&context.exercises.some(item=>String(item.id)===editor.exerciseId)?context:null;
  }
  function sessionWeekOverride(){
    const editor=editorForOpenSession();
    return editor?validWeek(currentEditorContext(editor)?.guide.week):0;
  }
  function setSessionWeek(week,{automatic=false}={}){
    const editor=editorForOpenSession();
    if(!editor)return null;
    const task=Promise.resolve(editor.pending).then(()=>{
      if(editorForOpenSession()!==editor)return false;
      const context=currentEditorContext(editor);
      return context?switchGuideWeek(context,validWeek(week),automatic,editor.exerciseId):false;
    }).catch(()=>false);
    editor.pending=task;
    return task;
  }
  function awaitSessionWeek(){
    const editor=editorForOpenSession();
    if(!editor)return null;
    const pending=editor.pending;
    return Promise.resolve(pending).then(()=>{
      if(editorForOpenSession()!==editor)return false;
      if(editor.pending!==pending)return awaitSessionWeek();
      const week=validWeek(document.getElementById('input-session-week')?.value);
      return !!week&&week===sessionWeekOverride();
    });
  }
  function registerGuided(){
    const pending=afterGuideWeekChange(registerGuided);if(pending)return pending;
    const context=guideContext(),guide=context?.guide,exercise=context?.exercise;
    if(!exercise||guide.status!=='active'||!canUseGuide(guide))return false;
    const previous=[CUR_WORKOUT,CUR_DAY,CUR_EX,LAST_SESSION_WEEK];
    const editor={uid:guide.uid,guideId:guide.id,workoutId:String(guide.workoutId),exerciseId:String(exercise.id),
      authRevision:typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null,opening:true,pending:null};
    guidedEditor=editor;
    let opened=false;
    try{
      CUR_WORKOUT=context.workout.id;CUR_DAY=context.day.name;CUR_EX=exercise.id;LAST_SESSION_WEEK=guide.week;
      const {variant}=guidedVariant(exercise,guide);
      if(openLogSessionModal({itemId:variant?.id||'',name:variant?.name||exercise.name})===false)return false;
      const select=document.getElementById('input-session-week');
      if(select&&Number(select.value)!==guide.week){
        select.value=String(guide.week);SESSION_EDITOR_WEEK=guide.week;LAST_SESSION_WEEK=guide.week;
        populateSessionEditorForWeek(guide.week);
      }
      editor.createId=typeof SESSION_CREATE_ID==='undefined'?null:SESSION_CREATE_ID;
      opened=true;
      watchGuidedEditor(editor);
      return true;
    }finally{
      editor.opening=false;
      if(!opened&&guidedEditor===editor)guidedEditor=null;
      [CUR_WORKOUT,CUR_DAY,CUR_EX,LAST_SESSION_WEEK]=previous;
    }
  }
  function watchGuidedEditor(editor){
    const modal=document.getElementById('modal-session');
    if(!modal||typeof MutationObserver!=='function')return;
    // Só o resumo muda ao fechar o editor. Não reinicie o vídeo, a rolagem ou o descanso.
    const observer=new MutationObserver(()=>{
      if(modal.classList.contains('open'))return;
      observer.disconnect();
      if(guidedEditor!==editor||ownerUid()!==editor.uid||
        (editor.authRevision!==null&&AUTH_STATE_REVISION!==editor.authRevision))return;
      const context=currentEditorContext(editor);
      if(!canUseGuide(context?.guide)||String(context.exercise?.id)!==editor.exerciseId)return;
      const host=document.getElementById(activeScreenId()==='screen-home'?'home-daily-summary':'student-workout-completion');
      const summary=host?.querySelector('.student-guided-record');
      if(!summary)return;
      const {variant}=guidedVariant(context.exercise,context.guide);
      const content=guidedRecord(context,variant,prescriptionCompactSummary(context.exercise,context.week)?.rx?.sets||[]);
      if(summary.innerHTML!==content){summary.innerHTML=content;battleContent.delete(host);}
    });
    observer.observe(modal,{attributes:true,attributeFilter:['class']});
  }
  function finishExercise(){
    const pending=afterGuideWeekChange(finishExercise);if(pending)return pending;
    const context=guideContext(),guide=context?.guide,exercise=context?.exercise;
    if(!exercise||guide.status!=='active'||!canUseGuide(guide))return false;
    const logged=guidedSetCount(guide,exerciseSessions(context));
    if(!logged){showToast('Registre as séries realizadas antes de seguir para o próximo exercício.',true);registerGuided();return false;}
    const order=context.queue.slice(1).map(item=>String(item.id));
    return saveGuide(guide.uid,guide,{...guide,done:[...guide.done,String(exercise.id)],exerciseId:order[0]||'',order,occupied:[]});
  }
  function postponeExercise(occupied=true){
    const pending=afterGuideWeekChange(()=>postponeExercise(occupied));if(pending)return pending;
    const context=guideContext(),guide=context?.guide;
    if(guide?.status!=='active'||!canUseGuide(guide)||context.queue.length<2)return false;
    const [exercise,...others]=context.queue;
    const exerciseId=String(exercise.id),waiting=new Set(guide.occupied||[]);
    let order;
    if(occupied){
      const next=others.find(item=>!waiting.has(String(item.id)))||others[0];
      const later=others.filter(item=>item!==next);
      order=[next,...later.filter(item=>waiting.has(String(item.id))),exercise,...later.filter(item=>!waiting.has(String(item.id)))];
      waiting.add(exerciseId);
    }else{
      order=[...others,exercise];
      waiting.delete(exerciseId);
    }
    const ids=order.map(item=>String(item.id));
    const message=occupied
      ?'Faça o próximo exercício disponível e volte aos aparelhos ocupados logo depois. Confirma a mudança de ordem?'
      :'Este exercício ficará para o fim do treino. Se houver desconforto, confira as substituições e siga a orientação do treinador antes de tentar novamente.';
    showConfirm(occupied?'Aparelho ocupado':'Adiar exercício',message,()=>
      saveGuide(guide.uid,guide,{...guide,exerciseId:ids[0],order:ids,occupied:[...waiting],waitingIds:[...new Set([...(guide.waitingIds||[]),exerciseId])],deferred:occupied?guide.deferred.filter(id=>id!==exerciseId):[...new Set([...guide.deferred,exerciseId])]}));
    return true;
  }
  function resumeWaitingExercise(id){
    const pending=afterGuideWeekChange(()=>resumeWaitingExercise(id));if(pending)return pending;
    const context=guideContext(),guide=context?.guide;
    if(guide?.status!=='active'||!canUseGuide(guide))return false;
    const ids=context.queue.map(item=>String(item.id));
    if(ids.indexOf(id)<1||![...(guide.waitingIds||[]),...(guide.occupied||[]),...guide.deferred].includes(id))return false;
    const without=items=>(items||[]).filter(item=>item!==id);
    return saveGuide(guide.uid,guide,{...guide,exerciseId:id,order:[id,...without(ids)],
      waitingIds:without(guide.waitingIds),occupied:without(guide.occupied),deferred:without(guide.deferred)});
  }
  function guidedVariant(exercise,guide){
    const catalog=EXERCISE_OPTIONS.groups?.length?EXERCISE_OPTIONS:cachedExerciseCatalog();
    const group=findExerciseGroup(exercise,catalog),items=group?.items||[];
    const prescribed=items.find(item=>item.id===exercise.catalogItemId||normalizedName(item.name)===normalizedName(exercise.name));
    const alternatives=items.filter(item=>item.id!==prescribed?.id&&normalizedName(item.name)!==normalizedName(exercise.name));
    const variant=alternatives.find(item=>item.id===guide.variants?.[String(exercise.id)])||null;
    return {alternatives,variant};
  }
  function selectGuidedVariant(select){
    const context=guideContext(),guide=context?.guide,exercise=context?.exercise;
    if(!exercise||guide.status!=='active'||!canUseGuide(guide))return false;
    const {alternatives,variant}=guidedVariant(exercise,guide);
    const next=select.value,item=alternatives.find(item=>item.id===next),id=String(exercise.id);
    select.value=variant?.id||'';
    if(next===select.value||(next&&!item))return false;
    showConfirm(item?'Substituir exercício?':'Voltar ao exercício prescrito?',
      item?'Use a substituição quando necessário. A prescrição original é preservada e o histórico identificará o exercício realizado.':'O próximo registro usará o exercício prescrito pelo treinador.',
      ()=>saveGuide(guide.uid,guide,{...guide,variants:{...guide.variants,[id]:next}}));
    return true;
  }
  let guideCatalogOwner='',guideCatalogLoadedAt=0,guideCatalogLoad=null;
  function refreshGuideCatalog(uid){
    if(guideCatalogLoad||(navigator.onLine===false&&mode()!=='local'))return;
    if(guideCatalogOwner===uid&&Date.now()-guideCatalogLoadedAt<60000)return;
    guideCatalogLoad=Promise.resolve().then(()=>loadExerciseOptions()).then(()=>{
      guideCatalogOwner=uid;guideCatalogLoadedAt=Date.now();
    }).catch(()=>{}).finally(()=>{
      guideCatalogLoad=null;
      if(guideCatalogOwner===uid&&ownerUid()===uid)refreshBattleScreens();
    });
  }
  function pauseGuided(){
    const guide=readGuide();if(!canUseGuide(guide))return false;
    showConfirm('Pausar treino?','Seu progresso fica salvo neste aparelho. Ao voltar, você pode retomar do mesmo exercício.',()=>
      saveGuide(guide.uid,guide,{...guide,status:'paused'}));
    return true;
  }
  function cancelGuided(){
    const guide=readGuide();if(!canUseGuide(guide))return false;
    const message=guide.repeat
      ?'A posição desta repetição será descartada. As séries já registradas e a conclusão anterior continuam no histórico.'
      :'O início e a posição no treino serão descartados. As séries já registradas ficam no histórico e o dia permanece sem conclusão.';
    showConfirm('Cancelar o treino iniciado?',message,()=>saveGuide(guide.uid,guide,null));
    return true;
  }
  function guidedReview(context){
    const {guide,week,exercises,remaining}=context;
    const queued=window.TeamBullsSessionPerformance?.sessions?.(context.uid)||[];
    let missing=0;
    const names=[];
    for(const exercise of exercises){
      const planned=prescriptionCompactSummary(exercise,week)?.rx?.sets?.length||0;
      const count=planned?guidedSetCount(guide,exerciseSessions({...context,exercise},queued)):0;
      const left=Math.max(0,planned-count);
      missing+=left;
      if(left||remaining.includes(exercise)){
        const name=guidedVariant(exercise,guide).variant?.name||exercise.name;
        if(name)names.push(name+(left?' ('+left+')':''));
      }
    }
    const pending=remaining.length;
    const totals=[pending?(pending===1?'1 exercício por finalizar':pending+' exercícios por finalizar'):'',
      missing?(missing===1?'1 série sem registro':missing+' séries sem registro'):''].filter(Boolean);
    if(!totals.length)return '';
    return totals.join(' · ')+'. '+(names.length?names.slice(0,3).join(', ')+(names.length>3?' e mais '+(names.length-3):'')+'. ':'');
  }
  async function finishGuided(confirmPartial=false,expected=null){
    const pending=afterGuideWeekChange(()=>finishGuided(confirmPartial,expected));if(pending)return pending;
    const context=guideContext(),guide=context?.guide;
    if(!canUseGuide(guide))return false;
    if(expected&&(guide.id!==expected.id||guide.revision!==expected.revision))return false;
    const review=confirmPartial?'':guidedReview(context);
    if(review){
      showConfirm(context.remaining.length?'Encerrar treino com exercícios pendentes?':'Encerrar com séries sem registro?',
        review+'Encerrar antes de terminar pode prejudicar sua evolução. Se precisar parar, as séries registradas serão mantidas. Para continuar o treino, toque em Cancelar.',()=>finishGuided(true,guide));
      return false;
    }
    return completeDay(context);
  }
  function showGuidedHistory(){
    const context=guideContext(),exercise=context?.exercise;
    if(!exercise)return false;
    document.getElementById('battle-history-title').textContent='Histórico · '+exercise.name;
    buildSessions(exercise,'battle-history-list',true,context.workout.id);
    openModal('modal-battle-history');return true;
  }
  function showFullDay(){
    const context=guideContext();if(!context)return false;
    if(activeScreenId()!=='screen-day'||CUR_WORKOUT!==context.workout.id||normalizedDay(CUR_DAY)!==normalizedDay(context.day.name)){openWorkout(context.workout.id);openDay(context.day.name);}
    document.querySelector('#screen-day .weekly-plan-shell')?.scrollIntoView({block:'start'});
    return true;
  }
  function guideButton(label,action,primary=false){
    return `<button class="${primary?'btn-primary':'btn-ghost'}" type="button" onclick="TeamBullsWorkoutCompletion.${action}">${label}</button>`;
  }
  function guidedRestKey(guide=snapshots.get(ownerUid())?.guide){
    return guide?.status==='active'&&guide.uid===ownerUid()?JSON.stringify([guide.uid,guide.id,guide.week,guide.exerciseId]):'';
  }
  function guidedDurations(exercise,week){
    const times=typeof exerciseTimerPresets==='function'?exerciseTimerPresets(exercise,week):null;
    const valid=Array.isArray(times)?times.filter(time=>Number.isInteger(time)&&time>0&&time<=3600):[];
    return valid.length?valid:[60,90,120,150,180];
  }
  function startGuidedRest(seconds){
    const context=guideContext(),key=guidedRestKey(context?.guide);
    if(!key||!context?.exercise||!canUseGuide(context.guide)||!guidedDurations(context.exercise,context.week).includes(seconds))return;
    startRestTimer(seconds,null,key);
  }
  function guidedRestPanel(exercise,week){
    const durations=guidedDurations(exercise,week);
    return '<details class="student-guided-options"><summary>Descanso entre séries</summary><div class="student-guided-actions guided-rest-presets">'+
      durations.map(s=>guideButton(Math.floor(s/60)+':'+String(s%60).padStart(2,'0'),'startGuidedRest('+s+')')).join('')+
      '</div><div class="student-guided-actions"><output data-guide-clock aria-label="Tempo restante"></output><button type="button" class="btn-ghost" data-guide-stop hidden onclick="resetRestTimer()">Encerrar intervalo</button></div></details>';
  }
  function displayRest(clock,owner,remaining){
    for(const node of document.querySelectorAll('[data-guide-clock]')){
      node.textContent=owner?(remaining?clock:'Intervalo concluído'):'';
      const stop=node.parentElement.querySelector('[data-guide-stop]');if(stop)stop.hidden=!owner||!remaining;
    }
  }
  function guideQueueText(context){
    const next=context.queue[1],pending=new Set([...(context.guide.occupied||[]),...(context.guide.deferred||[]),...(context.guide.waitingIds||[])]);
    const waiting=context.queue.slice(1).filter(item=>pending.has(String(item.id))).map(item=>
      '<button type="button" class="btn-ghost" data-waiting-id="'+escapeHtml(item.id)+'" onclick="TeamBullsWorkoutCompletion.resumeWaitingExercise(this.dataset.waitingId)">Retomar '+escapeHtml(item.name)+'</button>');
    return (next?'<p class="student-guided-context"><strong>A seguir</strong> '+escapeHtml(next.name)+'</p>':'')+
      (waiting.length?'<div class="student-guided-actions guided-waiting">'+waiting.join('')+'</div>':'');
  }
  function guidedPrescription(exercise,week,prescription){
    const sets=prescription?.rx?.sets||[];
    if(!sets.length)return '<p class="student-guided-context">Nenhuma série prescrita para esta semana.</p>';

    const bc=typeof exerciseHasBcTechnique==='function'&&exerciseHasBcTechnique(exercise,week);
    const unit=exerciseResultUnit(exercise,week);
    const targets=sets.map(set=>bc?prescription.reps:prescribedRangeLabel(set));
    const sameTarget=targets.every(target=>target===targets[0]);
    const variedEffort=sets.some(set=>set.ger!==sets[0].ger||set.backoff);
    const targetLabel=bc?'Meta de carga':unit==='seg'?'Tempo por série':'Reps por série';
    const targetValue=sameTarget?targets[0]:'Variam';
    const detail=!sameTarget||variedEffort
      ?'<ol class="student-guided-prescribed-sets" aria-label="Metas de cada série">'+sets.map((set,index)=>{
        const target=targets[index]+(bc?'':' '+unit);
        const effort=[formatGerLevel(set.ger),set.backoff?'Back Off Set':''].filter(Boolean).join(' · ');
        return '<li><span>Série '+(index+1)+'</span><strong>'+escapeHtml(target)+'</strong><small>'+escapeHtml(effort)+'</small></li>';
      }).join('')+'</ol>'
      :prescription.ger?'<p class="student-guided-effort">'+escapeHtml(prescription.ger)+'</p>':'';
    return '<div class="student-guided-prescription"><dl class="student-guided-metrics">'+
      '<div><dt>Séries</dt><dd>'+sets.length+'</dd></div>'+
      '<div><dt>'+targetLabel+'</dt><dd>'+escapeHtml(targetValue)+(sameTarget&&unit==='seg'&&!bc?' <small>s</small>':'')+'</dd></div>'+
      '</dl>'+detail+'</div>';
  }
  function guidedVideo(button){
    const container=button.closest('.student-guided-video');
    if(!container||!container.isConnected||!canUseGuide(guideContext()?.guide))return;
    const existing=container.querySelector('iframe');
    if(existing){
      existing.remove();
      button.setAttribute('aria-expanded','false');
      button.textContent='Ver vídeo de execução';
      return;
    }
    if(navigator.onLine===false||!canUseCatalogVideos()){
      showToast('Conecte-se à internet para assistir ao vídeo.',true);
      return;
    }
    const template=container.querySelector('template');
    button.after(template.content.cloneNode(true));
    button.setAttribute('aria-expanded','true');
    button.textContent='Fechar vídeo';
  }
  function guidedTechniques(exercise,week){
    const labels=typeof studentTechniqueLabels==='function'?studentTechniqueLabels(exercise,week,true):'';
    if(!labels)return '';
    const items=typeof techniqueItemsForExercise==='function'?techniqueItemsForExercise(exercise,week):[];
    const explanations=items.map(item=>{
      const text=String(item.description||'').trim();
      if(!text)return '';
      const label=items.length>1?'<strong>'+escapeHtml(item.name)+'</strong> · ':'';
      return '<p class="student-guided-instructions">'+label+escapeHtml(text)+'</p>';
    }).join('');
    return '<div class="student-guided-instruction-box"><strong>Técnica da semana '+escapeHtml(week)+'</strong>'+labels+
      (explanations?'<details class="student-guided-options"><summary>Instruções por escrito</summary>'+explanations+'</details>':'')+'</div>';
  }
  function guidedPanel(guide){
    const context=guideContext(guide);
    if(!canUseGuide(guide))return '';
    if(!context)return `<p>O dia iniciado não está disponível neste protocolo.</p>${guideButton('Cancelar treino iniciado','cancelGuided()')}`;
    const {workout,day,exercise,exercises,remaining}=context;
    const done=exercises.length-remaining.length,finished=!remaining.length;
    const progress=`${done} de ${exercises.length} exercícios concluídos`;
    const paused=guide.status==='paused';
    const weekMode=guideWeekMode(guide,workout);
    const automatic=automaticWeek(workout,guide.uid);
    const weekLabel=weekMode==='automatic'&&guide.week===automatic?`Pela data (semana ${automatic})`:`Pela data (hoje: semana ${automatic})`;
    const weekOptions=Array.from({length:8},(_,index)=>index+1).map(week=>
      `<option value="${week}"${weekMode==='manual'&&guide.week===week?' selected':''}>Semana ${week}</option>`).join('');
    let step='';
    if(paused)step=guideButton('Retomar treino','resumeGuided()',true);
    else if(finished){
      const review=guidedReview(context);
      step=(review?'<p class="student-guided-context" role="status">'+escapeHtml(review)+'</p>':'')+
        guideButton(review?'Revisar e encerrar':'Concluir treino','finishGuided()',true);
    }
    else{
      refreshGuideCatalog(guide.uid);
      const {alternatives,variant}=guidedVariant(exercise,guide);
      const name=variant?.name||exercise.name;
      const video=navigator.onLine!==false&&canUseCatalogVideos()&&extractYouTubeId(variant?variant.videoUrl:resolveExerciseVideoUrl(exercise));
      const techniques=guidedTechniques(exercise,guide.week);
      const prescription=prescriptionCompactSummary(exercise,guide.week);
      step=`<div class="student-guided-step"><h3 tabindex="-1">${escapeHtml(name)}</h3>
        ${variant?`<p class="student-guided-context">Substitui ${escapeHtml(exercise.name)}</p>`:''}
        ${guidedPrescription(exercise,guide.week,prescription)}
        <div class="student-guided-record" role="status">${guidedRecord(context,variant,prescription?.rx?.sets||[])}</div>
        ${techniques}${exercise.instructions?`<div class="student-guided-instruction-box"><strong>Orientação do treinador</strong><p class="student-guided-instructions">${escapeHtml(exercise.instructions)}</p></div>`:''}
        <div class="student-guided-actions student-guided-primary">${guideButton('Registrar série','registerGuided()',true)}${guideButton(remaining.length===1?'Finalizar exercício':'Próximo exercício','finishExercise()')}</div>
        ${guidedRestPanel(exercise,guide.week)}
        ${video?`<div class="student-guided-video"><button class="btn-ghost" type="button" aria-expanded="false" onclick="TeamBullsWorkoutCompletion.guidedVideo(this)">Ver vídeo de execução</button><template><iframe title="Vídeo de execução de ${escapeHtml(name)}" referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/${escapeHtml(video)}?rel=0" allow="encrypted-media; picture-in-picture" allowfullscreen sandbox="allow-scripts allow-same-origin allow-presentation"></iframe></template><a href="https://www.youtube.com/watch?v=${escapeHtml(video)}" target="_blank" rel="noopener noreferrer">Abrir no YouTube</a></div>`:''}
        ${alternatives.length?`<label class="student-guided-substitution"><span>Substituir exercício</span><select class="form-input" onchange="TeamBullsWorkoutCompletion.selectGuidedVariant(this)"><option value="">${escapeHtml(exercise.name)} (prescrito)</option>${alternatives.map(item=>`<option value="${escapeHtml(item.id)}"${variant?.id===item.id?' selected':''}>${escapeHtml(item.name)}</option>`).join('')}</select></label>`:''}
        ${guideQueueText(context)}
        ${remaining.length>1?`<details class="student-guided-options"><summary>Pular exercício</summary><div class="student-guided-actions">${guideButton('Aparelho ocupado','postponeExercise(true)')}${guideButton('Desconforto ou outro problema','postponeExercise(false)')}</div></details>`:''}</div>`;
    }
    return `<div class="student-guided-card"><div class="student-guided-heading"><div><p class="student-guided-state">${paused?'Treino pausado':'Treino em andamento'}</p><strong>${escapeHtml(day.name)}</strong></div><span>Semana ${guide.week}</span></div>
      ${finished?'':`<label class="student-guided-week"><span>Semana do treino</span><select class="form-input" onchange="TeamBullsWorkoutCompletion.selectGuidedWeek(this)"><option value="auto"${weekMode==='automatic'?' selected':''}>${weekLabel}</option>${weekOptions}</select></label>`}
      <div class="student-guided-progress"><p role="status">${progress}</p><progress aria-label="${progress}" max="${exercises.length||1}" value="${done}"></progress></div>
      ${step}<details class="student-guided-options"><summary>Opções do treino</summary><div class="student-guided-actions">${exercise?guideButton('Ver histórico','showGuidedHistory()'):''}${guideButton('Ver treino todo','showFullDay()')}${!paused&&!finished?guideButton('Pausar treino','pauseGuided()'):''}${!finished?guideButton('Encerrar treino','finishGuided()'):''}${guideButton('Cancelar início','cancelGuided()')}</div></details></div>`;
  }
  const style=document.createElement('style');style.textContent=`
    .student-guided-card{border:1px solid var(--border-l);border-left:3px solid var(--accent);background:var(--surface);padding:12px;margin:12px 0}
    .student-guided-step .student-guided-prescription{display:grid;gap:7px;min-width:0}
    .student-guided-record{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;min-width:0;overflow-wrap:anywhere;color:var(--text-dim);font:500 calc(.94rem * var(--font-scale,1))/1.35 'Barlow',system-ui,sans-serif;font-variant-numeric:tabular-nums}
    .student-guided-record strong{color:var(--text);font-weight:700}
    .student-guided-record>strong{font-size:1.12em}
    .student-guided-week{display:grid;gap:4px;max-width:280px;margin:8px 0;font:600 calc(.815rem * var(--font-scale,1))/1.25 'Barlow',system-ui,sans-serif;color:var(--text-dim)}
    .student-guided-week select{width:100%;min-height:44px}
    .student-guided-step .student-guided-metrics{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:8px;margin:0}
    .student-guided-metrics>div{display:grid;gap:3px;align-content:center;min-width:0;min-height:72px;padding:10px 12px;border-radius:7px;background:#942332;color:#fff}
    .student-guided-metrics dt{font:700 calc(.85rem * var(--font-scale,1))/1.2 'Barlow',system-ui,sans-serif}
    .student-guided-metrics dd{margin:0;font:800 calc(1.8rem * var(--font-scale,1))/1.05 'Barlow Condensed','Arial Narrow',sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .student-guided-metrics dd small{font-size:.65em}
    .student-guided-effort{margin:0;color:var(--text-dim);font:600 calc(.8rem * var(--font-scale,1))/1.4 'DM Mono',monospace}
    .student-guided-prescribed-sets{display:grid;gap:4px;margin:0;padding:0;list-style:none}
    .student-guided-prescribed-sets li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:2px 8px;padding:7px 9px;border-radius:5px;background:var(--card);color:var(--text);overflow-wrap:anywhere}
    .student-guided-prescribed-sets small{grid-column:2;color:var(--text-dim)}
    .student-guided-instruction-box{display:grid;gap:3px;padding:9px 11px;border:1px solid var(--border);border-radius:6px}
    .student-guided-instruction-box>strong,.student-guided-context>strong{color:var(--text)}
    .student-day-schedule-notice[hidden]{display:none}
    .student-day-schedule-notice{display:grid;gap:4px;margin:0 0 12px;padding:9px 12px;border:1px solid var(--border-l);border-inline-start:3px solid var(--accent);border-radius:7px;background:var(--surface);font:500 calc(.875rem * var(--font-scale,1))/1.35 'Barlow',system-ui,sans-serif;color:var(--text-dim);overflow-wrap:anywhere}
    .student-day-schedule-notice strong{color:var(--text)}
    @media(max-width:340px){.student-guided-metrics>div{padding-inline:8px}.student-guided-metrics dd{font-size:calc(1.5rem * var(--font-scale,1))}}
    .student-guided-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
    .student-guided-card .student-guided-actions.guided-rest-presets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .student-guided-card [data-guide-clock]{align-self:center;font:700 1.3rem/1.2 monospace;font-variant-numeric:tabular-nums}
    .student-guided-actions button{flex:1 1 155px;margin:0;min-height:44px}
    #student-workout-completion .student-workout-start{display:grid;gap:8px;min-width:0;padding-top:12px;margin-top:12px;border-top:1px solid var(--border-l)}
    #student-workout-completion .student-workout-start>button{min-height:44px;margin:0}
    #student-workout-completion .student-workout-start>.student-guided-card{margin:0}
    #screen-day .weekly-plan-shell:has(#tb-student-day-week-sheet)~#exercise-list:not(:empty){display:none}
    .student-no-overview #student-overview-toggle,.student-no-overview #student-workout-overview,.student-no-overview [data-day-week-compare]{display:none!important}
    .muscle-choice-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:7px}
    .muscle-choice{display:flex;align-items:center;gap:5px;min-height:32px;padding:5px 7px;border:1px solid var(--border);border-radius:7px;background:var(--surface);font-size:10px;color:var(--text-dim)}
    .muscle-choice input{accent-color:var(--accent);margin:0}.day-guidance-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.protocol-summary-guidance{display:flex;flex-wrap:wrap;gap:5px 12px;margin-top:8px;color:var(--text-dim);font:500 10px/1.4 'DM Mono',monospace}
    .workout-completion-card{margin:12px 0;padding:13px;border:1px solid rgba(184,47,52,.32);border-radius:10px;background:linear-gradient(135deg,rgba(151,31,35,.12),rgba(255,255,255,.015))}.workout-completion-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.workout-completion-head>div{display:flex;flex-direction:column;gap:4px}.workout-completion-head>div>span{font:700 8px/1 'DM Mono',monospace;letter-spacing:1px;color:var(--text-muted)}.workout-completion-head strong{font:800 17px/1 'Barlow Condensed','Arial Narrow',sans-serif;color:var(--text)}.workout-completion-count{font:700 11px 'DM Mono',monospace;color:var(--text-dim)}.workout-completion-track{height:4px;margin:10px 0;background:var(--border);border-radius:5px;overflow:hidden}.workout-completion-track span{display:block;height:100%;background:var(--accent);transition:width .2s}.workout-completion-status{display:block;margin-top:7px;color:var(--text-muted);font:500 9px/1.4 'DM Mono',monospace}.workout-completion-status.pending{color:#d9ac62}.workout-completion-retry{margin-top:6px;border:0;background:transparent;color:var(--text-dim);font:700 9px 'DM Mono',monospace;text-decoration:underline}
    .calendar-legend{display:flex;justify-content:center;gap:18px;margin:10px 0;color:var(--text-muted);font:600 9px 'DM Mono',monospace}.calendar-legend span{display:flex;align-items:center;gap:6px}.calendar-legend-dot{width:7px;height:7px;border-radius:50%;background:#b73035}.calendar-legend-dot.food{background:#68b997}.cal-event-dots{display:flex;gap:3px;justify-content:center;margin-top:3px}.cal-event-dots i{width:5px;height:5px;border-radius:50%;background:#b73035}.cal-event-dots i.food{background:#68b997}.cal-event-dots i.completion{background:#d7a34e}.cal-day-entry.food-event{border-color:rgba(104,185,151,.5)}.cal-day-entry.completion-event{border-color:rgba(215,163,78,.5)}
    .home-daily-summary{margin:0 18px 14px;padding:13px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}.home-daily-summary-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.home-daily-summary-head strong{font:800 16px 'Barlow Condensed','Arial Narrow',sans-serif;text-transform:uppercase}.home-daily-summary-head span{font:600 8px 'DM Mono',monospace;color:var(--text-muted)}.home-daily-summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.home-daily-summary-item{padding:9px;border-radius:7px;background:var(--card)}.home-daily-summary-item strong{display:block;font:800 18px 'Barlow Condensed','Arial Narrow',sans-serif}.home-daily-summary-item span{font:600 8px/1.3 'DM Mono',monospace;color:var(--text-muted);text-transform:uppercase}.home-daily-summary-foot{margin-top:8px;font:500 8px 'DM Mono',monospace;color:var(--text-muted)}
    @media(max-width:430px){.muscle-choice-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.day-guidance-grid{grid-template-columns:1fr}}
  `;document.head.appendChild(style);

  const originalRenderDay=typeof renderDay==='function'?renderDay:null;
  if(originalRenderDay)renderDay=function(){const result=originalRenderDay.apply(this,arguments);renderStudentDay();return result;};
  const originalRenderTsDay=typeof renderTsDay==='function'?renderTsDay:null;
  if(originalRenderTsDay)renderTsDay=function(){const result=originalRenderTsDay.apply(this,arguments);document.getElementById('student-workout-completion')?.replaceChildren();return result;};

  function monthKey(year,month){return String(year)+'-'+String(month+1).padStart(2,'0');}
  const calendarCacheKey=(year,month)=>JSON.stringify([mode(),sessionRevision(),currentUser()?.uid||'',currentUser()?.role||'',calendarUid(),monthKey(year,month)]);
  function canReadCalendar(){
    const user=currentUser();
    if(mode()==='local')return user?.role!=='trainer';
    return mode()==='cloud'&&!!calendarUid()&&!!user?.uid&&typeof auth!=='undefined'&&auth?.currentUser?.uid===user.uid;
  }
  function cacheCalendarMonth(key,events,status='complete'){
    monthCache.set(key,{events,status});
    if(monthCache.size>6)monthCache.delete(monthCache.keys().next().value);
  }
  function monthBounds(year,month){const start=monthKey(year,month)+'-01',last=new Date(year,month+1,0).getDate();return{start,end:monthKey(year,month)+'-'+String(last).padStart(2,'0'),prefix:monthKey(year,month)};}
  function calendarWorkouts(){try{if(currentUser()?.role==='trainer')return VIEW_STUDENT?.workouts||[];return getWorkouts()||[];}catch(error){return[];}}
  function calendarTrainingEvents(year,month){
    const {prefix}=monthBounds(year,month),days={};
    for(const workout of calendarWorkouts())for(const exercise of(workout.exercises||[]))for(const session of(exercise.sessions||[])){
      const date=String(session.date||'');if(!date.startsWith(prefix))continue;
      (days[date]||(days[date]=[])).push({kind:'training',workoutId:workout.id,exerciseId:exercise.id,sessionId:session.id,dayName:exercise.dayName||'Treino geral',exerciseName:exercise.name,workoutName:workout.name,workoutColor:workout.color,sets:Array.isArray(session.sets)?session.sets:[]});
    }
    return days;
  }
  function localCalendarFoodEvents(uid,year,month){
    if(currentUser()?.role==='trainer'||uid!==ownerUid())return {};
    const {prefix}=monthBounds(year,month),events={},meals=[];
    if(mode()==='local'||CURRENT_USER?.uid===uid){
      const diet=LOCAL_DB?.mealPlan;
      meals.push(...(diet?.meals||[]),...(diet?.plans||[]).flatMap(plan=>plan.variants?.length?plan.variants.flatMap(variant=>variant.meals||[]):plan.meals||[]));
    }
    for(const meal of meals)for(const date of(Array.isArray(meal.doneDates)?meal.doneDates:[]))if(String(date).startsWith(prefix))pushUniqueEvent(events,date,{kind:'food',label:'Refeição concluída',detail:String(meal.name||'Refeição'),mealId:meal.id});
    try{for(const log of(LOCAL_DB?.freeMealLogs||[])){const date=String(log.date||'');if((!log.userId||log.userId===uid)&&date.startsWith(prefix))(events[date]||(events[date]=[])).push({kind:'food',label:'Refeição livre',detail:String(log.mealName||'Refeição livre')});}}catch(error){}
    for(const record of Object.values(readLocal(uid).completions)){const date=String(record.completedDate||'');if(date.startsWith(prefix))(events[date]||(events[date]=[])).push({kind:'completion',label:'Treino concluído',detail:`${String(record.dayName||'Dia de treino')} · semana ${Number(record.week)||1}`});}
    return events;
  }
  function pushUniqueEvent(events,date,event){const list=events[date]||(events[date]=[]),key=[event.kind,event.label,event.detail,event.sessionId,event.mealId].join('|');if(!list.some(item=>[item.kind,item.label,item.detail,item.sessionId,item.mealId].join('|')===key))list.push(event);}
  function mealNameMap(documentData){
    const names=new Map(),add=meal=>{if(meal&&meal.id)names.set(String(meal.id),String(meal.name||meal.label||'Refeição'));};
    (documentData?.meals||[]).forEach(add);for(const plan of(documentData?.plans||[])){(plan.meals||[]).forEach(add);for(const variant of(plan.variants||[]))(variant.meals||[]).forEach(add);}
    return names;
  }
  async function queryMonth(collection,ownerField,uid,start,end,label,dateField='date'){
    const revision=sessionRevision(),service=db,owner=service.collection(collection).where(ownerField,'==',uid);
    const current=()=>canReadCalendar()&&calendarUid()===uid&&revision===sessionRevision()&&service===db;
    let snapshot;
    try{snapshot=await cloudGet(owner.where(dateField,'>=',start).where(dateField,'<=',end),label);}
    catch(error){
      if(!current()||String(error?.code||'').split('/').pop()!=='failed-precondition')throw error;
      snapshot=await cloudGet(owner,label);
    }
    const docs=snapshot?.docs;
    if(!current()||!confirmedProgress(snapshot)||!Array.isArray(docs)||!docs.every(confirmedProgress))throw Error('Mês não confirmado');
    if(docs.some(doc=>doc.data()?.[ownerField]!==uid))throw Object.assign(Error('Aluno divergente'),{code:'permission-denied'});
    return docs;
  }
  async function readCalendarDiet(uid){
    // A leitura usual da dieta pode voltar à cópia local sem informar a falha.
    const doc=await cloudGet(db.collection('mealPlans').doc(uid),'dieta do calendário');
    if(!confirmedProgress(doc)||doc.id!==uid)throw Error('Dieta não confirmada');
    return normalizeDietDocument(doc.exists?doc.data():{});
  }
  async function loadCalendarMonth(){
    if(typeof CAL_YEAR==='undefined'||typeof CAL_MONTH==='undefined')return;
    const seq=++calendarLoadSeq,year=CAL_YEAR,month=CAL_MONTH,uid=calendarUid(),key=calendarCacheKey(year,month),{start,end,prefix}=monthBounds(year,month);
    const current=()=>activeScreenId()==='screen-calendar'&&seq===calendarLoadSeq&&year===CAL_YEAR&&month===CAL_MONTH&&key===calendarCacheKey(year,month);
    if(!uid){if(currentUser()?.role==='trainer')showToast('Abra o arquivo de um aluno para ver o calendário.',true);return;}
    if(!canReadCalendar()){monthCache.clear();if(current())renderCalendar();return;}
    if(monthCache.get(key)?.status==='complete'){renderCalendar();return;}
    if(currentUser()?.role!=='trainer')await ensureProgress(uid);
    if(!current()||!canReadCalendar())return;
    const events=localCalendarFoodEvents(uid,year,month);
    if(mode()!=='cloud'||!currentUser()?.uid){
      const plan=await loadDietDocument().catch(()=>null);
      if(!current())return;
      addDietCalendarEvents(events,plan,start,end);
      cacheCalendarMonth(key,events);renderCalendar();return;
    }
    let partial=false;
    const denied=error=>/(?:permission-denied|unauthenticated)$/.test(String(error?.code||''));
    const recover=error=>{if(denied(error))throw error;partial=true;return [];};
    const read=(...args)=>queryMonth(...args).catch(recover);
    try{
      const [mealDocs,freeDocs,completionDocs,workoutDocs,dietDocument]=await Promise.all([
        read('mealCompletions','studentUid',uid,start,end,'refeições do calendário'),
        read('freeMealLogs','userId',uid,start,end,'refeições livres do calendário'),
        read('workoutCompletions','studentUid',uid,start,end,'treinos concluídos do calendário','completedDate'),
        read('sessions','userId',uid,start,end,'sessões do calendário'),
        readCalendarDiet(uid).catch(error=>{recover(error);return null;})
      ]);
      if(!current()||!canReadCalendar())return;
      addDietCalendarEvents(events,dietDocument,start,end);
      const mealNames=mealNameMap(dietDocument);
      for(const doc of mealDocs){const item=doc.data(),date=String(item.date||'');if(!date.startsWith(prefix)||item.recordType==='food_choice')continue;pushUniqueEvent(events,date,{kind:'food',label:'Refeição concluída',detail:mealNames.get(String(item.mealId||''))||'Refeição',mealId:item.mealId});}
      for(const doc of freeDocs){const item=doc.data(),date=String(item.date||'');if(!date.startsWith(prefix))continue;pushUniqueEvent(events,date,{kind:'food',label:'Refeição livre',detail:String(item.mealName||'Refeição livre')});}
      for(const doc of completionDocs){const item=doc.data(),date=String(item.completedDate||'');if(!date.startsWith(prefix))continue;pushUniqueEvent(events,date,{kind:'completion',label:'Treino concluído',detail:`${String(item.dayName||'Dia de treino')} · semana ${Number(item.week)||1}`});}
      const localSessions=new Set(Object.values(calendarTrainingEvents(year,month)).flat().map(entry=>entry.sessionId));
      const workouts=new Map(calendarWorkouts().map(workout=>[String(workout.id),workout]));
      for(const doc of workoutDocs){const item=doc.data(),date=String(item.date||'');if(!date.startsWith(prefix)||localSessions.has(doc.id))continue;const workout=workouts.get(String(item.workoutId));const exercise=workout?.exercises?.find(value=>String(value.id)===String(item.exerciseId));if(!exercise)continue;pushUniqueEvent(events,date,{kind:'training',workoutId:workout.id,exerciseId:exercise.id,sessionId:doc.id,dayName:item.dayName||exercise.dayName||'Treino geral',exerciseName:item.exerciseName||exercise.name,workoutName:workout.name,workoutColor:workout.color,sets:Array.isArray(item.sets)?item.sets:[]});}
      cacheCalendarMonth(key,events,partial?'partial':'complete');renderCalendar();
    }catch(error){
      if(!current())return;
      if(denied(error))monthCache.clear();
      cacheCalendarMonth(key,{},denied(error)?'denied':'partial');renderCalendar();
    }
  }
  function getCalendarMonthDataWithFood(year,month){
    const cached=monthCache.get(calendarCacheKey(year,month));
    if(!canReadCalendar()||cached?.status==='denied'||(currentUser()?.role==='trainer'&&!cached))return {};
    const data=calendarTrainingEvents(year,month),events=cached?.events||{};
    for(const [date,items] of Object.entries(events))data[date]=[...(data[date]||[]),...items];return data;
  }
  function renderCalendarMarkers(){
    const data=getCalendarMonthDataWithFood(CAL_YEAR,CAL_MONTH),grid=document.getElementById('cal-grid');if(!grid)return;
    const cells=[...grid.querySelectorAll('.cal-cell:not(.empty)')];cells.forEach(cell=>{
      const day=Number(cell.querySelector('.cal-daynum')?.textContent),date=String(CAL_YEAR)+'-'+String(CAL_MONTH+1).padStart(2,'0')+'-'+String(day).padStart(2,'0'),events=data[date]||[];cell.dataset.calendarDate=date;cell.classList.toggle('trained',events.some(item=>item.kind==='training'||item.kind==='completion'));cell.classList.toggle('has-food',events.some(item=>item.kind==='food'));
      cell.querySelector('.cal-dot')?.remove();let dots=cell.querySelector('.cal-event-dots');if(!dots){dots=document.createElement('span');dots.className='cal-event-dots';cell.appendChild(dots);}const types=[];if(events.some(item=>item.kind==='training'))types.push('training');if(events.some(item=>item.kind==='completion'))types.push('completion');if(events.some(item=>item.kind==='food'))types.push('food');dots.innerHTML=types.map(type=>`<i class="${type==='food'?'food':type==='completion'?'completion':''}" aria-label="${type==='food'?'Alimentação':type==='completion'?'Treino concluído':'Treino'}"></i>`).join('');
      if(events.length){
        cell.tabIndex=0;cell.setAttribute('role','button');cell.setAttribute('aria-label','Ver detalhes de '+fmt(date));
        cell.style.cursor='pointer';cell.onclick=()=>openCalDay(date);
        cell.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openCalDay(date);}};
      }
    });
    const dates=Object.entries(data),training=dates.filter(([,items])=>items.some(item=>item.kind==='training'||item.kind==='completion')).length,food=dates.filter(([,items])=>items.some(item=>item.kind==='food')).length,summary=document.getElementById('cal-summary');
    const month=monthCache.get(calendarCacheKey(CAL_YEAR,CAL_MONTH));
    if(summary&&(!canReadCalendar()||month?.status==='denied')){summary.textContent='Acesso não confirmado. Reabra o calendário.';return;}
    if(summary&&month?.status==='partial'){summary.textContent='Calendário incompleto. Confira a conexão e reabra o mês.';return;}
    if(summary&&mode()==='cloud'&&!month){summary.textContent='Conferindo o mês…';return;}
    if(summary)summary.textContent=training||food?[`${training} ${training===1?'dia com treino':'dias com treino'}`,`${food} ${food===1?'dia com alimentação':'dias com alimentação'}`].filter((_,index)=>index===0?training>0:food>0).join(' · '):'Nenhum registro de treino ou alimentação neste mês';
  }
  const baseRenderCalendar=typeof renderCalendar==='function'?renderCalendar:null;
  if(baseRenderCalendar)renderCalendar=function(){const result=baseRenderCalendar.apply(this,arguments);renderCalendarMarkers();return result;};
  getCalendarMonthData=function(year,month){return getCalendarMonthDataWithFood(year,month);};
  openCalDay=function(date){
    const entries=(getCalendarMonthData(CAL_YEAR,CAL_MONTH)[date]||[]),body=document.getElementById('cal-day-modal-body');document.getElementById('cal-day-modal-title').textContent=fmt(date);
    body.innerHTML=entries.map(entry=>{
      if(entry.kind==='food'||entry.kind==='diet-status')return`<div class="cal-day-entry${entry.kind==='food'?' food-event':''}"><div class="cal-day-entry-top"><span class="cal-day-entry-ex">🍽 ${escapeHtml(entry.label||'Alimentação')}</span></div><div class="cal-day-entry-meta">${escapeHtml(entry.detail||'Registro de alimentação')}</div>${entry.reason?`<div class="cal-day-entry-meta">${escapeHtml(entry.reason)}</div>`:''}</div>`;
      if(entry.kind==='completion')return`<div class="cal-day-entry completion-event"><div class="cal-day-entry-top"><span class="cal-day-entry-ex">✓ ${escapeHtml(entry.label||'Treino concluído')}</span></div><div class="cal-day-entry-meta">${escapeHtml(entry.detail||'Confirmação do aluno')}</div></div>`;
      const volume=(entry.sets||[]).reduce((sum,set)=>sum+(Number(set.weight)||0)*(Number(set.reps)||0),0),setCount=(entry.sets||[]).length;
      return`<button class="cal-day-entry cal-day-entry-link" style="--wcard-color:${escapeHtml(entry.workoutColor||'var(--accent)')}" onclick="openExerciseFromCalendar(${jsArg(entry.workoutId)},${jsArg(entry.exerciseId)},${jsArg(entry.dayName)},${jsArg(date)})"><div class="cal-day-entry-top"><span class="cal-day-entry-ex">${escapeHtml(entry.exerciseName)}</span><span class="cal-day-entry-w">${escapeHtml(entry.workoutName)}</span></div><div class="cal-day-entry-meta">${setCount} séries · Vol: ${volume.toLocaleString('pt-BR')} kg · abrir exercício ›</div></button>`;
    }).join('');openModal('modal-cal-day');
  };
  const baseOpenExerciseFromCalendar=typeof openExerciseFromCalendar==='function'?openExerciseFromCalendar:null;
  openExerciseFromCalendar=function(workoutId,exerciseId,dayName,date){
    if(currentUser()?.role!=='trainer'){if(baseOpenExerciseFromCalendar)return baseOpenExerciseFromCalendar.apply(this,arguments);return;}
    const workout=calendarWorkouts().find(item=>String(item.id)===String(workoutId)),exercise=workout?.exercises?.find(item=>String(item.id)===String(exerciseId));
    if(!workout||!exercise||typeof openTsExercise!=='function')return;
    closeModal('modal-cal-day');trainerCalendarExerciseReturn={year:CAL_YEAR,month:CAL_MONTH,date};
    VIEW_STUDENT_WORKOUT=workout;VIEW_STUDENT_DAY=String(dayName||exercise.dayName||'');VIEW_STUDENT_EXERCISE=exercise;
    openTsExercise(exercise.id);
  };
  const baseGoTsDay=typeof goTsDay==='function'?goTsDay:null;
  if(baseGoTsDay)goTsDay=function(){
    if(trainerCalendarExerciseReturn){const location=trainerCalendarExerciseReturn;trainerCalendarExerciseReturn=null;CAL_YEAR=location.year;CAL_MONTH=location.month;renderCalendar();showScreen('screen-calendar');return;}
    return baseGoTsDay.apply(this,arguments);
  };
  const baseOpenCalendar=typeof openCalendar==='function'?openCalendar:null;
  openCalendar=function(){
    const user=currentUser();if(user?.role==='trainer'&&!trainerTargetUid()){showToast('Abra o arquivo de um aluno para ver o calendário.',true);return;}
    calendarReturn=user?.role==='trainer'?'trainer-student':'home';const currentDate=new Date();monthCache.delete(calendarCacheKey(currentDate.getFullYear(),currentDate.getMonth()));
    if(baseOpenCalendar)baseOpenCalendar.apply(this,arguments);loadCalendarMonth();
    const title=document.querySelector('#screen-calendar .header-title');if(title)title.textContent=user?.role==='trainer'?'CALENDÁRIO · '+String(VIEW_STUDENT?.name||'ALUNO'):'CALENDÁRIO';
  };
  const baseShiftMonth=typeof calShiftMonth==='function'?calShiftMonth:null;
  if(baseShiftMonth)calShiftMonth=function(delta){const result=baseShiftMonth.apply(this,arguments);loadCalendarMonth();return result;};
  window.goBackFromCalendar=function(){if(calendarReturn==='trainer-student'&&trainerTargetUid()){goTrainerStudent();return;}if(currentUser()?.role==='trainer'){goTrainer();return;}goHome();};

  function dietForDate(dietDocument,date){
    const plans=dietDocument?.plans||[],plan=plans.find(item=>item?.isActive===true)||plans[0];
    if(!plan||plan.startDate&&date<plan.startDate)return null;
    const variants=plan.variants||[];
    const uniqueReason='Esta é a única divisão do protocolo e vale para todos os dias.';
    if(!variants.length)return{variant:{name:plan.name,meals:plan.meals||[]},reason:uniqueReason};
    const days=['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
    const weekday=new Date(date+'T12:00:00').getDay(),name=days[weekday];
    const hasDay=(values=[])=>values.some(day=>Number(day)===weekday);
    const variant=dietVariantForDate(plan,date);
    if(!variant){
      const conflicting=variants.filter(item=>hasDay(item.weekdays)||hasDay(item.restWeekdays));
      const reason=conflicting.length>1
        ?'Há mais de uma divisão programada para '+name+'. Confirme com o treinador qual seguir.'
        :'O treinador não definiu uma divisão fixa para '+name+'.';
      return{variant:null,reason};
    }
    if(hasDay(variant.restWeekdays))return{variant,reason:'O treinador programou esta divisão para o descanso de '+name+'.'};
    if(hasDay(variant.weekdays))return{variant,reason:'O treinador programou esta divisão para '+name+'.'};
    return{variant,reason:uniqueReason};
  }
  function addDietCalendarEvents(events,dietDocument,start,end){
    for(let date=start;date<=end;date=addDaysIso(date,1)){
      const decision=dietForDate(dietDocument,date);
      if(!decision)continue;
      const {variant,reason}=decision;
      if(variant?.meals?.length)pushUniqueEvent(events,date,{kind:'diet-status',label:'Dieta programada',detail:variant.name,reason});
      else if(variant)pushUniqueEvent(events,date,{kind:'diet-status',label:'Dieta sem refeições',detail:variant.name,reason});
      else pushUniqueEvent(events,date,{kind:'diet-status',label:'Dieta sem programação',detail:reason});
    }
  }
  function refreshHomeSummary(){
    const screen=document.getElementById('screen-home'),host=document.getElementById('home-daily-summary');
    const student=currentUser()?.role==='student',uid=ownerUid();
    if(!host||!screen)return;
    screen.classList.toggle('student-battle-home',student);
    host.hidden=!uid||!student&&mode()!=='local';
    if(host.hidden||activeScreenId()!=='screen-home')return;
    if(!snapshots.has(uid)){
      renderBattleContent(host,'<div class="home-daily-summary-head"><strong>Batalha do dia</strong></div><p role="status">Carregando progresso do treino…</p>');
      void ensureProgress(uid).then(()=>{if(ownerUid()===uid)refreshHomeSummary();});
      return;
    }
    const guide=readGuide(uid),workout=homeWorkout(),date=today();
    const plan=guide?null:homeTraining(workout,uid,date);
    const available=plan&&(plan.status==='ready'||plan.status==='rest');
    const messages={
      empty:'Nenhum dia de treino disponível.',
      future:'Seu protocolo de treino ainda não começou.',
      'today-complete':'Treino de hoje concluído.',
      'week-complete':'Treinos desta semana concluídos.',
      'cycle-complete':'Ciclo do protocolo concluído.'
    };
    const details=available?`<strong>${escapeHtml(plan.day.name)}</strong><span>Semana ${plan.week}${plan.status==='rest'?' · Descanso recomendado':''}</span>`:messages[plan?.status];
    const start=available&&studentCanComplete(uid)
      ?guideButton(plan.status==='rest'?'Iniciar mesmo assim':'Iniciar treino',`startGuidedFromHome(${plan.status==='rest'})`,true):'';
    const content=`<div class="home-daily-summary-head"><strong>Batalha do dia</strong><span>${escapeHtml(fmt(date))}</span></div>
      ${guide?guidedPanel(guide):`<div class="home-daily-summary-foot">${details||''}</div>${start}`}
      <button class="btn-ghost student-battle-calendar" type="button" onclick="openCalendar()">Calendário de treino e dieta</button>`;
    renderBattleContent(host,content);
    if(workout&&mode()==='cloud'&&navigator.onLine!==false){
      const key=cycleReadKey(uid,workout);
      if(!cycleLoads.has(key)&&Date.now()-(cycleLoadedAt.get(key)||0)>=60000)void loadCycleData(workout,uid).then(loaded=>{
        if(loaded&&ownerUid()===uid&&activeScreenId()==='screen-home')refreshHomeSummary();
      });
    }
  }
  const battleContent=new WeakMap();
  function renderBattleContent(host,content){
    if(battleContent.get(host)===content)return;
    host.innerHTML=content;battleContent.set(host,content);
  }
  function markDayFolders(){
    const workout=getW(CUR_WORKOUT),guide=readGuide();
    const day=workoutDays(workout).find(day=>sameDay(guide,workout,day));
    document.querySelectorAll('#day-folder-list [data-reorder-day]').forEach(card=>{
      const selected=day?.name===card.dataset.reorderDay;
      if(selected)card.dataset.battleState=guide.status;
      else delete card.dataset.battleState;
      card.querySelector('.student-guided-day-label')?.remove();
      if(selected){
        const status=document.createElement('span');status.className='student-guided-day-label';
        status.textContent=guide.status==='paused'?'Treino pausado':'Treino em andamento';
        card.querySelector('.day-folder-info')?.append(status);
      }
    });
  }
  function renderLibraryGuide(){
    const target=document.getElementById('tb-student-workout-list');if(!target)return;
    let host=document.getElementById('student-battle-library');
    if(!host){host=document.createElement('div');host.id='student-battle-library';host.className='student-guided-card';target.before(host);}
    const context=guideContext();
    host.hidden=!context;
    renderBattleContent(host,context?`<p class="student-guided-state">${context.guide.status==='paused'?'Treino pausado':'Treino em andamento'} · ${escapeHtml(context.day.name)}</p>${guideButton('Abrir treino iniciado','showFullDay()')}`:'');
  }
  function refreshBattleScreens(){
    switch(activeScreenId()){
      case 'screen-home':refreshHomeSummary();break;
      case 'screen-day':{
        const workout=getW(CUR_WORKOUT),day=workoutDays(workout).find(item=>normalizedDay(item.name)===normalizedDay(CUR_DAY));
        if(day)setCompletionPanel(workout,day,ownerUid());
        break;
      }
      case 'screen-workout':markDayFolders();break;
      case 'screen-workout-library':renderLibraryGuide();break;
    }
  }
  window.addEventListener('team-bulls-meal-completion-changed',()=>{
    monthCache.clear();
    if(activeScreenId()==='screen-calendar')void loadCalendarMonth();
  });
  const baseRenderHome=typeof renderHome==='function'?renderHome:null;
  if(baseRenderHome)renderHome=function(){const result=baseRenderHome.apply(this,arguments);refreshHomeSummary();return result;};
  const baseShowScreen=typeof showScreen==='function'?showScreen:null;
  if(baseShowScreen)showScreen=function(id){const result=baseShowScreen.apply(this,arguments);if(result!==false){
    document.body.classList.toggle('student-no-overview',currentUser()?.role==='student');
    for(const [screen,hostId] of [['screen-home','home-daily-summary'],['screen-day','student-workout-completion']]){
      if(screen===id)continue;
      const host=document.getElementById(hostId),player=host?.querySelector('.student-guided-video iframe');
      if(player){player.remove();battleContent.delete(host);}
    }
    if(id==='screen-workout'){markDayFolders();if(!snapshots.has(ownerUid()))refreshFromStorage(ownerUid());}
    if(id==='screen-workout-library'){renderLibraryGuide();if(!snapshots.has(ownerUid()))refreshFromStorage(ownerUid());}
    if(id==='screen-auth'){
      monthCache.clear();
      calendarLoadSeq++;
      const home=document.getElementById('home-daily-summary');
      if(home){home.replaceChildren();battleContent.delete(home);}
      renderStudentScheduleNotice(null,null,'');
      document.getElementById('battle-history-list')?.replaceChildren();
    }
  }if(result!==false&&id==='screen-home')setTimeout(refreshHomeSummary,0);if(result!==false&&id==='screen-day')setTimeout(()=>{if(activeScreenId()==='screen-day')renderStudentDay();},0);return result;};
  window.addEventListener('online',()=>{const uid=ownerUid(),year=Number.isInteger(CAL_YEAR)?CAL_YEAR:new Date().getFullYear(),month=Number.isInteger(CAL_MONTH)?CAL_MONTH:new Date().getMonth();for(const key of cycleLoadedAt.keys())if(key.startsWith(uid+'|'))cycleLoadedAt.delete(key);monthCache.delete(calendarCacheKey(year,month));syncPending(uid).then(()=>{if(activeScreenId()==='screen-day')renderStudentDay();refreshHomeSummary();if(activeScreenId()==='screen-calendar')loadCalendarMonth();});});
  window.addEventListener('team-bulls-runtime-ready',()=>syncPending(ownerUid()).catch(()=>{}));

  window.addEventListener('storage',event=>{
    const uid=ownerUid();
    if(uid&&event.key===fallbackKey(uid))refreshFromStorage(uid);
  });
  function refreshFromStorage(uid){
    if(!uid||ownerUid()!==uid)return;
    const revision=sessionRevision();
    void ensureProgress(uid).then(()=>{
      if(ownerUid()!==uid||revision!==sessionRevision())return;
      monthCache.clear();
      refreshBattleScreens();
      if(activeScreenId()==='screen-calendar')void loadCalendarMonth();
    });
  }
  if(progressChannel)progressChannel.onmessage=event=>refreshFromStorage(event.data);
  function resumeProgress(){
    const uid=ownerUid(),revision=sessionRevision();
    if(document.visibilityState==='hidden')return;
    if(!uid){
      if(activeScreenId()==='screen-calendar'&&trainerTargetUid()){
        monthCache.delete(calendarCacheKey(CAL_YEAR,CAL_MONTH));
        void loadCalendarMonth();
      }
      return;
    }
    // Ler o aparelho imediatamente. Uma volta do segundo plano pode não gerar "online".
    refreshFromStorage(uid);
    if(!ownProgress(uid)||mode()!=='cloud'||navigator.onLine===false||!shouldSync(uid))return;
    void ready(uid).then(async available=>{
      if(!available||!diagnostics().pending)return;
      await syncPending(uid);
      if(ownProgress(uid)&&revision===sessionRevision())refreshBattleScreens();
    }).catch(()=>{});
  }
  window.addEventListener('pageshow',resumeProgress);
  window.TeamBullsWorkoutCompletion=Object.freeze({
    syncItems:()=>{
      const owner=ownerUid();
      if(!ownProgress(owner))return [];
      const data=readLocal(owner);
      return [...Object.entries(data.states),...Object.entries(data.completions)].map(([id,entry])=>({id,type:'workout',label:entry.dayName||'Progresso do protocolo',date:entry.completedDate,status:entry.pendingSync?(entry.syncError?'failed':'pending'):'confirmed'}));
    },
    retry:async id=>{const owner=ownerUid(),data=readLocal(owner);if(!owner||!(data.states[id]||data.completions[id]))return false;return syncPending(owner);},
    currentWeek,renderStudentDay,retrySync,syncPending,ready,diagnostics,dietForDate,
    startGuidedWorkout,startGuidedFromHome,resumeGuided,pauseGuided,cancelGuided,finishGuided,
    guidedRestKey,startGuidedRest,displayRest,registerGuided,finishExercise,postponeExercise,resumeWaitingExercise,guidedVideo,selectGuidedVariant,showGuidedHistory,showFullDay,dayState,
    updateGuidedWeekForWorkout,selectGuidedWeek,sessionWeekOverride,setSessionWeek,awaitSessionWeek
  });
  if(document.getElementById('screen-day')?.classList.contains('active'))renderStudentDay();
  if(document.getElementById('screen-home')?.classList.contains('active'))refreshHomeSummary();
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState!=='visible')return;
    if(ownerUid())resumeProgress();
    else if(activeScreenId()==='screen-calendar')void loadCalendarMonth();
  });
})();
