/* Team Bulls v10.10.42 — camada de dados compartilhada para inteligência do treinador. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_TRAINER_INTELLIGENCE_DATA_101042__)return;
  window.__TEAM_BULLS_TRAINER_INTELLIGENCE_DATA_101042__=true;

  const VERSION='10.10.66-inteldata10';
  const TTL_MS=120000;
  const CONCURRENCY=5;
  const SCHEDULE_GROUP_SIZE=4;
  let dashboardRead=null,cacheRevision=0;
  let rosterCache={uid:'',at:0,items:[]};
  let globalCache={uid:'',at:0,activity:[],payments:[]};
  const shallowCache=new Map(),shallowReads=new Map();
  const deepCache=new Map(),deepReads=new Map();

  const trainer=()=>{try{return CURRENT_USER?.role==='trainer'&&MODE==='cloud'&&!!db;}catch(error){return false;}};
  const trainerUid=()=>trainer()?String(CURRENT_USER?.uid||''):'';
  const now=()=>Date.now();
  const iso=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?String(value):'';
  const todayIso=()=>{try{if(typeof today==='function')return today();}catch(error){}const d=new Date(),p=n=>String(n).padStart(2,'0');return`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;};
  const addDays=(value,days)=>{try{if(typeof addDaysIso==='function')return addDaysIso(value,days);}catch(error){}const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));if(!m)return todayIso();const d=new Date(+m[1],+m[2]-1,+m[3],12);d.setDate(d.getDate()+Number(days||0));return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const dayDiff=(a,b)=>{const parse=value=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));return m?new Date(+m[1],+m[2]-1,+m[3],12).getTime():0;},x=parse(a),y=parse(b);return x&&y?Math.round((y-x)/86400000):0;};
  const stamp=value=>{try{if(value?.toMillis)return value.toMillis();if(value?.seconds)return Number(value.seconds)*1000;const n=Number(value);return Number.isFinite(n)?n:0;}catch(error){return 0;}};
  const clone=value=>{try{return structuredClone(value);}catch(error){try{return JSON.parse(JSON.stringify(value));}catch(inner){return value;}}};
  const fresh=entry=>{const age=now()-Number(entry?.at);return !!entry?.at&&age>=0&&age<TTL_MS;};
  const trainingSessionKey=session=>{const date=iso(session?.date);if(!date)return'';const workout=String(session?.workoutId||'').trim();return`${date}|${workout||'unknown'}`;};
  const trainingSessionCount=sessions=>new Set((Array.isArray(sessions)?sessions:[]).map(trainingSessionKey).filter(Boolean)).size;
  const weeklyDelivery=report=>reportDeliveryDate(report,'weekly');
  const reportToday=()=>typeof reportDateFromTimestamp==='function'&&reportDateFromTimestamp(new Date())||todayIso();
  const confirmed=snapshot=>!!snapshot&&!snapshot.metadata?.fromCache&&!snapshot.metadata?.hasPendingWrites;
  const confirmedList=snapshot=>confirmed(snapshot)&&Array.isArray(snapshot.docs)&&snapshot.docs.every(confirmed);
  const currentDay=(value,date=reportToday())=>!value.reportCalendar?.date||value.reportCalendar.date===date;
  const byActivityDate=(a,b)=>iso(b.submittedDate).localeCompare(iso(a.submittedDate))||stamp(b.createdAt)-stamp(a.createdAt);

  function withSourceDates(uid,items,checkins=[]){
    const confirmed=window.TeamBullsCanonicalTrainerInbox?.activityDates?.(uid)||new Map();
    for(const item of checkins)confirmed.set('weekly_checkin\u0000'+item.id,weeklyDelivery(item));
    return items.map(item=>{
      const date=confirmed.get(item.type+'\u0000'+item.sourceId);
      return date===undefined?item:{...item,submittedDate:date};
    }).sort(byActivityDate);
  }

  async function mapLimit(items,limit,worker){
    const out=new Array(items.length);let cursor=0;
    const run=async()=>{while(true){const index=cursor++;if(index>=items.length)return;out[index]=await worker(items[index],index);}};
    await Promise.all(Array.from({length:Math.min(Math.max(1,limit),items.length||1)},run));
    return out;
  }
  async function getRef(reference,label){return typeof cloudGet==='function'?cloudGet(reference,label):reference.get();}

  function clear(){
    cacheRevision++;
    dashboardRead=null;
    rosterCache={uid:'',at:0,items:[]};
    globalCache={uid:'',at:0,activity:[],payments:[]};
    shallowCache.clear();shallowReads.clear();
    deepCache.clear();deepReads.clear();
  }

  async function loadRoster(force=false,active=()=>true){
    const uid=trainerUid(),revision=AUTH_STATE_REVISION;if(!uid)return[];
    const generation=cacheRevision,service=db;
    if(auth?.currentUser?.uid!==uid)return[];
    if(!force&&rosterCache.uid===uid&&rosterCache.revision===revision&&fresh(rosterCache))return clone(rosterCache.items);
    const roster=await readTrainerRoster(uid,db.collection('users').where('trainerId','==',uid).where('role','==','student').limit(500),'alunos para central inteligente');
    if(!active()||generation!==cacheRevision||service!==db||trainerUid()!==uid||auth?.currentUser?.uid!==uid||revision!==AUTH_STATE_REVISION)return[];
    const items=roster.map(row=>window.TeamBullsStudentAdministration?.identity(row)||row)
      .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
    rosterCache={uid,revision,at:now(),items};return clone(items);
  }

  async function loadGlobal(force=false,active=()=>true){
    const uid=trainerUid(),revision=AUTH_STATE_REVISION;
    const unavailable={activity:[],payments:[],activityUnavailable:true,paymentsUnavailable:true};
    if(!uid||auth?.currentUser?.uid!==uid)return unavailable;
    const generation=cacheRevision,service=db;
    if(!force&&globalCache.uid===uid&&globalCache.revision===revision&&fresh(globalCache))return clone({...globalCache,activity:withSourceDates(uid,globalCache.activity)});
    const [activitySnap,paymentSnap]=await Promise.all([
      getRef(db.collection('trainerActivity').doc(uid).collection('events').orderBy('createdAt','desc').limit(200),'eventos recentes do treinador').catch(unavailableRead),
      getRef(db.collection('trainerBilling').doc(uid).collection('payments').orderBy('createdAt','desc').limit(500),'pagamentos recentes para radar').catch(unavailableRead)
    ]);
    if(!active()||generation!==cacheRevision||service!==db||trainerUid()!==uid||auth?.currentUser?.uid!==uid||revision!==AUTH_STATE_REVISION)return unavailable;
    const activityUnavailable=!confirmedList(activitySnap),paymentsUnavailable=!confirmedList(paymentSnap);
    const activity=(activityUnavailable?[]:activitySnap.docs).map(doc=>({...doc.data(),id:doc.id}));
    const payments=(paymentsUnavailable?[]:paymentSnap.docs).map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>stamp(b.createdAt)-stamp(a.createdAt));
    globalCache={uid,revision,at:activityUnavailable||paymentsUnavailable?0:now(),activity,payments,activityUnavailable,paymentsUnavailable};
    return clone({...globalCache,activity:withSourceDates(uid,activity)});
  }

  function latestPaymentFor(studentId,payments=[]){return payments.filter(item=>String(item.studentId)===String(studentId)).sort((a,b)=>stamp(b.createdAt)-stamp(a.createdAt)||String(b.validFrom||'').localeCompare(String(a.validFrom||'')))[0]||null;}
  function latestActivityFor(studentId,activity=[],type=''){return activity.filter(item=>String(item.studentId)===String(studentId)&&(!type||item.type===type)).sort(byActivityDate)[0]||null;}

  function weeklyDue(schedule,checkins){
    if(!schedule||schedule.enabled===false||!iso(schedule.nextDueDate))return'';
    const interval=Math.max(1,Math.min(90,Math.trunc(Number(schedule.intervalDays)||7)));
    const completed=iso(schedule.organizerWeeklyCompletedThrough),nowDate=todayIso();
    let due=String(schedule.nextDueDate),guard=0;
    if(completed){while(due<=completed&&guard++<1200)due=addDays(due,interval);return due;}
    if(Array.isArray(checkins)&&typeof computeCheckinRequest==='function')return iso(computeCheckinRequest(schedule,checkins)?.dueDate);
    if(due>nowDate)return due;
    while(guard++<1200){const next=addDays(due,interval);if(next>nowDate)break;due=next;}
    return due;
  }

  function protocolState(schedule,date=todayIso()){
    if(!schedule||schedule._exists===false||!iso(schedule.startDate))return null;
    try{if(typeof v109ProtocolState==='function')return v109ProtocolState({...schedule,_exists:true},date);}catch(error){}
    const intervalWeeks=Math.max(1,Math.min(52,Math.trunc(Number(schedule.intervalWeeks)||4))),intervalDays=intervalWeeks*7;
    const rawDays=dayDiff(schedule.startDate,date),days=Math.max(0,rawDays),elapsedCycle=rawDays<0?0:Math.floor(days/intervalDays);
    const lastCompletedCycle=Math.max(0,Math.trunc(Number(schedule.lastCompletedCycle)||0));
    const pendingCycle=elapsedCycle>lastCompletedCycle?elapsedCycle:0,nextCycle=pendingCycle||Math.max(lastCompletedCycle+1,elapsedCycle+1);
    const nextDueDate=addDays(schedule.startDate,nextCycle*intervalDays),daysUntil=dayDiff(date,nextDueDate),weekNumber=rawDays<0?0:Math.floor(days/7)+1;
    return{intervalWeeks,intervalDays,elapsedCycle,lastCompletedCycle,pendingCycle,pending:pendingCycle>0,nextCycle,nextDueDate,daysUntil,weekNumber};
  }

  const denied=error=>['permission-denied','unauthenticated'].includes(String(error?.code||'').split('/').pop());
  function unavailableRead(error){
    if(denied(error))throw error;
    return null;
  }
  function revokeDashboard(){
    clear();
    if(typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('team-bulls-trainer-access-unavailable'));
  }
  function missingHistory(studentId,accessUnavailable=false){
    return {studentId,historyUnavailable:true,accessUnavailable,checkinsLoaded:false,
      sessions:[],checkins:[],feedbacks:[],activity:[],payments:[],reportCalendar:{unavailable:true}};
  }
  // Um grupo é criado para até quatro alunos da carteira. Registre apenas
  // as fichas que não vieram do cache ou de uma consulta já em andamento.
  function groupReader(field,current){
    const ids=[];
    let task;
    async function source(name,label){
      if(!current())return null;
      try{
        const ref=db.collection(name);
        const single=ids.length===1;
        const snap=await getRef(single?ref.doc(ids[0]):ref.where(field,'in',ids),label);
        if(!current()||!confirmed(snap))return null;
        if(single)return new Map([[ids[0],snap]]);
        if(!Array.isArray(snap.docs))return null;
        const byId=new Map();
        for(const doc of snap.docs){
          if(!ids.includes(doc.id)||byId.has(doc.id))return null;
          byId.set(doc.id,doc);
        }
        return byId;
      }catch(error){
        if(denied(error))throw error;
        return null;
      }
    }
    return key=>{
      ids.push(key);
      // A próxima microtarefa recebe todos os IDs registrados pelo grupo.
      if(!task)task=Promise.resolve().then(()=>Promise.all([
        source('checkinSchedules','agendas semanais do painel'),
        source('protocolReviewSchedules','agendas mensais do painel')
      ]));
      return task.then(sources=>sources.map(rows=>rows?(rows.get(key)??{exists:false}):null));
    };
  }

  async function loadShallow(studentId,force=false,weeklyRows,readGroup){
    const uid=trainerUid(),key=String(studentId||'');if(!uid||!key)return null;
    const revision=AUTH_STATE_REVISION,generation=cacheRevision,service=db;
    const current=()=>trainerUid()===uid&&auth?.currentUser?.uid===uid&&AUTH_STATE_REVISION===revision&&generation===cacheRevision&&db===service;
    if(!current())return null;
    const cached=shallowCache.get(key);
    if(!force&&!Array.isArray(weeklyRows)&&cached?.trainerUid===uid&&cached.revision===revision&&fresh(cached)&&currentDay(cached.value))return clone(cached.value);
    // Compartilhe somente a consulta em curso do mesmo aluno e da mesma sessão.
    // O histórico já carregado pela ficha individual tem precedência.
    const existing=shallowReads.get(key);
    if(!Array.isArray(weeklyRows)&&existing?.uid===uid&&existing.revision===revision&&existing.service===service){
      const result=await existing.task;
      return current()?clone(result):null;
    }
    const entry={uid,revision,service};
    shallowReads.set(key,entry);
    try{
      entry.task=readShallow(uid,key,weeklyRows,()=>current()&&shallowReads.get(key)===entry,readGroup);
      return await entry.task;
    }finally{if(shallowReads.get(key)===entry)shallowReads.delete(key);}
  }
  async function readShallow(uid,key,weeklyRows,current,readGroup){
    const [checkinDoc,protocolDoc]=readGroup?await readGroup(key):await Promise.all([
      getRef(db.collection('checkinSchedules').doc(key),'agenda semanal para radar').catch(unavailableRead),
      getRef(db.collection('protocolReviewSchedules').doc(key),'agenda mensal para radar').catch(unavailableRead)
    ]);
    if(!current())return null;
    function schedule(doc){
      if(!confirmed(doc))return undefined;
      if(!doc.exists)return null;
      const row=doc.data();
      if((row.trainerId&&row.trainerId!==uid)||(row.studentId&&row.studentId!==key))return undefined;
      return {...row,studentId:key,trainerId:uid};
    }
    const value={studentId:key,checkinSchedule:schedule(checkinDoc),protocolSchedule:schedule(protocolDoc)};
    const reports=window.TeamBullsMonthlyReports;
    if(value.checkinSchedule===undefined||value.protocolSchedule===undefined)value.reportCalendar={unavailable:true};
    else if(reports?.trainerCalendar)value.reportCalendar=await reports.trainerCalendar(key,value.checkinSchedule,value.protocolSchedule,weeklyRows).catch(error=>{
      if(denied(error))throw error;
      return {unavailable:true};
    });
    if(!current())return null;
    if(value.reportCalendar?.unavailable)shallowCache.delete(key);
    else shallowCache.set(key,{trainerUid:uid,revision:AUTH_STATE_REVISION,at:now(),value});
    return clone(value);
  }

  async function loadDashboard(force=false){
    const uid=trainerUid(),revision=AUTH_STATE_REVISION;
    const empty={students:[],active:[],activity:[],payments:[],rows:[],activityUnavailable:true,paymentsUnavailable:true,calendarUnavailable:true};
    if(!uid||auth?.currentUser?.uid!==uid)return empty;
    const service=db,date=reportToday(),generation=cacheRevision;
    const current=()=>trainerUid()===uid&&auth?.currentUser?.uid===uid&&AUTH_STATE_REVISION===revision&&db===service&&generation===cacheRevision;
    const activeRead=dashboardRead;
    if(activeRead?.current()&&activeRead.date===date&&(!force||activeRead.force)){
      const shared=await activeRead.task;
      return (current()&&date===reportToday())||shared?.accessUnavailable?clone(shared):empty;
    }
    const entry={force,current,date,replacement:null};
    // A fila e o radar podem estar abertos na mesma sessão. Se o treinador
    // atualizar, a consulta anterior deve aguardar o resultado mais recente.
    if(activeRead?.current()&&activeRead.date===date)activeRead.replacement=entry;
    const active=()=>current()&&!entry.replacement;
    dashboardRead=entry;
    try{
      entry.task=readDashboard(force,active,empty).catch(error=>{
        if(entry.replacement)return empty;
        if(!denied(error))throw error;
        // Um vínculo pode ter sido revogado durante a consulta. Retirar
        // também os cartões já exibidos e exigir uma nova leitura da carteira.
        if(!current()||dashboardRead!==entry)return empty;
        revokeDashboard();
        return {...empty,accessUnavailable:true};
      }).then(async result=>{
        if(!entry.replacement)return result;
        const latest=await entry.replacement.task;
        return current()&&date===reportToday()?clone(latest):empty;
      });
      return await entry.task;
    }finally{if(dashboardRead===entry)dashboardRead=null;}
  }

  async function readDashboard(force,current,empty){
    if(!current())return empty;
    const [students,global]=await Promise.all([loadRoster(force,current),loadGlobal(force,current)]),active=students.filter(item=>item.status!=='inactive');
    if(!current())return empty;
    const field=typeof firebase!=='undefined'?firebase?.firestore?.FieldPath?.documentId?.():null;
    const size=field?SCHEDULE_GROUP_SIZE:1,groups=[];
    for(let i=0;i<active.length;i+=size)groups.push(active.slice(i,i+size));
    const pages=await mapLimit(groups,field?2:CONCURRENCY,async group=>{
      if(!current())return [];
      const reader=groupReader(field,current);
      return Promise.all(group.map(async student=>{
        const details=await loadShallow(student.uid,force,undefined,reader);
        return {student,...(details||{reportCalendar:{unavailable:true}})};
      }));
    });
    if(!current())return empty;
    const rows=pages.flat();
    const date=reportToday();
    for(const row of rows)if(!currentDay(row,date))row.reportCalendar={unavailable:true};
    return {students,active,activity:global.activity,payments:global.payments,activityUnavailable:global.activityUnavailable,paymentsUnavailable:global.paymentsUnavailable,rows};
  }

  async function loadDeepStudent(studentId,force=false){
    const uid=trainerUid(),key=String(studentId||'');if(!uid||!key)return null;
    const revision=AUTH_STATE_REVISION,generation=cacheRevision,service=db;
    const current=()=>trainerUid()===uid&&auth?.currentUser?.uid===uid&&AUTH_STATE_REVISION===revision&&generation===cacheRevision&&db===service;
    if(!current())return null;
    const previous=deepReads.get(key);
    if(previous?.current()&&(!force||previous.force)){
      const shared=await previous.task;
      return current()||shared?.accessUnavailable?clone(shared):null;
    }
    const cached=deepCache.get(key);
    if(!force&&cached?.trainerUid===uid&&cached.revision===revision&&fresh(cached)&&currentDay(cached.value))return clone(cached.value);
    deepCache.delete(key);
    const entry={current,force};
    deepReads.set(key,entry);
    try{
      const active=()=>current()&&deepReads.get(key)===entry;
      entry.task=readDeepStudent(uid,key,revision,force,active).catch(error=>{
        if(!denied(error))throw error;
        if(!active())return null;
        revokeDashboard();
        return missingHistory(key,true);
      });
      return await entry.task;
    }finally{if(deepReads.get(key)===entry)deepReads.delete(key);}
  }

  async function readDeepStudent(uid,key,revision,force,current){
    const [sessionsSnap,checkinsSnap,feedbackSnap,activitySnap,paymentSnap]=await Promise.all([
      getRef(db.collection('sessions').where('userId','==',key),'histórico de treino para análise').catch(unavailableRead),
      getRef(db.collection('weeklyCheckins').where('studentId','==',key),'relatórios para análise').catch(unavailableRead),
      getRef(db.collection('feedback').where('studentId','==',key),'feedbacks para análise').catch(unavailableRead),
      getRef(db.collection('trainerActivity').doc(uid).collection('events').where('studentId','==',key),'atividade do aluno para análise').catch(unavailableRead),
      getRef(db.collection('trainerBilling').doc(uid).collection('payments').where('studentId','==',key),'pagamentos do aluno para análise').catch(unavailableRead)
    ]);
    if(!current())return null;
    // Uma falha de leitura não significa que o aluno deixou de treinar ou entregar.
    if(![sessionsSnap,checkinsSnap,feedbackSnap,activitySnap,paymentSnap].every(confirmedList))return missingHistory(key);
    const sessions=sessionsSnap.docs.map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.id).localeCompare(String(a.id)));
    const checkins=(checkinsSnap?.docs||[]).map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>weeklyDelivery(b).localeCompare(weeklyDelivery(a))||stamp(b.createdAt)-stamp(a.createdAt));
    const shallow=await loadShallow(key,force,checkins);
    if(!current()||!shallow)return null;
    const feedbacks=(feedbackSnap?.docs||[]).map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>stamp(b.createdAt)-stamp(a.createdAt));
    const activity=withSourceDates(uid,(activitySnap?.docs||[]).map(doc=>({...doc.data(),id:doc.id})),checkins);
    const payments=(paymentSnap?.docs||[]).map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>stamp(b.createdAt)-stamp(a.createdAt)||String(b.validFrom||'').localeCompare(String(a.validFrom||'')));
    const value={studentId:key,...shallow,historyUnavailable:false,activity,payments,sessions,checkins,checkinsLoaded:true,feedbacks};
    if(value.reportCalendar?.unavailable)deepCache.delete(key);
    else deepCache.set(key,{trainerUid:uid,revision,at:now(),value});
    return clone(value);
  }

  function paymentState(record){
    if(!record||!iso(record.nextDueDate))return{kind:'none',days:null};
    const days=dayDiff(todayIso(),record.nextDueDate);
    if(days<0)return{kind:'late',days};
    if(days===0)return{kind:'today',days};
    if(days<=7)return{kind:'soon',days};
    return{kind:'ok',days};
  }

  // The calendar already knows how many distinct periods were missed. A new
  // request due today can coexist with overdue periods of the same schedule.
  function pendingReport(calendar){
    if(!calendar||calendar.unavailable)return null;
    const {monthly,weekly}=calendar;
    const item=monthly?.pending?monthly:weekly?.pending&&!weekly.suppressedByMonthly?weekly:null;
    if(!item||!iso(item.dueDate))return null;
    const overdue=Number.isSafeInteger(item.overdueCount)&&item.overdueCount>=0
      ?item.overdueCount:Number(item.dueDate<(calendar.date||reportToday()));
    return {kind:item===monthly?'monthly':'weekly',date:item.dueDate,overdue};
  }
  function analyze(row,global={activity:[],payments:[]},deep=null){
    const student=row?.student||{},sid=String(student.uid||row?.studentId||''),todayDate=todayIso();
    const calendar=deep?.reportCalendar||row?.reportCalendar;
    const weeklyDate=iso(calendar?.weekly?.resumeDate||calendar?.weekly?.dueDate);
    const hideWeekly=calendar?.unavailable||calendar?.monthly?.pending||(calendar?.monthly?.dueDate&&weeklyDate>=calendar.monthly.dueDate);
    const weekly=calendar?(hideWeekly?'':weeklyDate):weeklyDue(row?.checkinSchedule,deep?.checkinsLoaded?deep.checkins:undefined);
    const monthly=calendar?(calendar.monthly?{...calendar.monthly,nextDueDate:calendar.monthly.dueDate}:null):protocolState(row?.protocolSchedule);
    const sourceActivity=deep?.activity||global.activity||[],sourcePayments=deep?.payments||global.payments||[];
    const lastActivity=latestActivityFor(sid,sourceActivity,'weekly_checkin'),payment=latestPaymentFor(sid,sourcePayments),pay=paymentState(payment),signals=[];
    const latestWeekly=deep?.checkins?.find(item=>weeklyDelivery(item));
    const lastReport=[latestWeekly?weeklyDelivery(latestWeekly):iso(lastActivity?.submittedDate),calendar?.monthly?.delivered||''].sort().at(-1);
    const reportDate=calendar?.date||todayDate;
    const weeklyDays=weekly?dayDiff(weekly,reportDate):null,monthlyDays=monthly?.nextDueDate?dayDiff(monthly.nextDueDate,reportDate):null,reportAge=lastReport?dayDiff(lastReport,reportToday()):null;
    const pending=pendingReport(calendar);
    const weeklyOverdue=calendar?(pending?.kind==='weekly'?pending.overdue:0):Number(weeklyDays>0);
    const monthlyOverdue=calendar?(pending?.kind==='monthly'?pending.overdue:0):Number(!!monthly?.pending&&monthlyDays>0);
    if(calendar?.unavailable){
      signals.push({key:'calendar_unavailable',points:0,label:'Agenda não confirmada',action:'Atualizar o radar para conferir a agenda'});
    }else{
      if(!row?.checkinSchedule)signals.push({key:'weekly_missing',points:12,label:'Sem programação semanal',action:'Configurar a agenda semanal'});
      else if(weeklyOverdue)signals.push({key:'weekly_overdue',points:35,label:weeklyOverdue===1?'1 atualização semanal em atraso':weeklyOverdue+' atualizações semanais em atraso',action:'Revisar atualização semanal'});
      else if(weeklyDays!==null&&weeklyDays>=-2&&weeklyDays<=0)signals.push({key:'weekly_soon',points:8,label:weeklyDays===0?'Atualização semanal hoje':'Atualização semanal próxima',action:'Preparar revisão semanal'});
      if(!row?.protocolSchedule)signals.push({key:'monthly_missing',points:12,label:'Sem ciclo mensal configurado',action:'Configurar atualização completa'});
      else if(monthlyOverdue)signals.push({key:'monthly_overdue',points:40,label:monthlyOverdue===1?'1 atualização mensal em atraso':monthlyOverdue+' atualizações mensais em atraso',action:'Executar atualização completa'});
      else if(monthly?.pending)signals.push({key:'monthly_pending',points:8,label:monthlyDays===0?'Atualização mensal hoje':'Atualização mensal liberada',action:'Acompanhar o envio do mensal'});
      else if(monthlyDays!==null&&monthlyDays>=-3)signals.push({key:'monthly_soon',points:8,label:'Atualização completa próxima',action:'Preparar atualização completa'});
    }
    const incomplete=!deep&&(global.activityUnavailable||global.paymentsUnavailable);
    if(incomplete)signals.push({key:'data_unavailable',points:0,label:'Consulta parcial',action:'Atualizar o radar para conferir as pendências'});
    if(pay.kind==='late')signals.push({key:'payment_late',points:20,label:`Pagamento atrasado ${Math.abs(pay.days)}d`,action:'Verificar pagamento'});
    else if(pay.kind==='today'||pay.kind==='soon')signals.push({key:'payment_soon',points:5,label:pay.kind==='today'?'Pagamento vence hoje':`Pagamento vence em ${pay.days}d`,action:'Acompanhar pagamento'});
    if(reportAge!==null&&reportAge>10)signals.push({key:'report_gap',points:15,label:`Último relatório há ${reportAge}d`,action:'Verificar adesão e contato'});
    const newReport=sourceActivity.some(item=>String(item.studentId)===sid&&['weekly_checkin','questionnaire'].includes(String(item.type||''))&&item.read!==true);
    if(newReport)signals.push({key:'new_report',points:6,label:'Novo relatório aguardando leitura',action:'Ler relatório recebido'});
    if(deep){
      const lastSession=deep.sessions?.[0]?.date&&iso(deep.sessions[0].date)?deep.sessions[0].date:'',sessionAge=lastSession?dayDiff(lastSession,todayDate):null,unread=deep.feedbacks?.filter(item=>item.read!==true).length||0;
      if(sessionAge===null)signals.push({key:'no_training',points:20,label:'Sem sessões registradas',action:'Checar início do treinamento'});
      else if(sessionAge>9)signals.push({key:'training_gap',points:25,label:`Sem treino registrado há ${sessionAge}d`,action:'Investigar ausência de treino'});
      else if(sessionAge>6)signals.push({key:'training_gap',points:12,label:`Último treino há ${sessionAge}d`,action:'Checar frequência de treino'});
      if(unread>0)signals.push({key:'feedback_unread',points:Math.min(12,4+unread*2),label:`${unread} feedback${unread===1?'':'s'} ainda não lido${unread===1?'':'s'}`,action:'Avaliar necessidade de contato'});
    }
    const score=Math.min(100,signals.reduce((sum,item)=>sum+item.points,0)),urgent=signals.some(item=>['weekly_overdue','monthly_overdue'].includes(item.key));
    let light='green';if(urgent||score>=50)light='red';else if(newReport&&score<35)light='blue';else if(score>=20||incomplete||calendar?.unavailable||pending||monthly?.pending)light='yellow';
    const sorted=signals.slice().sort((a,b)=>b.points-a.points),nextAction=sorted[0]?.action||'Manter acompanhamento normal';
    return{studentId:sid,student,score,light,signals:sorted,nextAction,weeklyDue:weekly,monthlyState:monthly,weeklyOverdue,monthlyOverdue,payment,paymentState:pay,lastReportDate:lastReport,newReport};
  }

  function weekWindow(offset=0){const end=addDays(reportToday(),-offset*7),start=addDays(end,-6);return{start,end};}
  function inWindow(date,window){return iso(date)&&date>=window.start&&date<=window.end;}
  function summary(rows,global){
    const analyses=rows.map(row=>analyze(row,global)),thisWeek=weekWindow(0),previous=weekWindow(1),weeklyEvents=(global.activity||[]).filter(item=>item.type==='weekly_checkin');
    const reportsNow=weeklyEvents.filter(item=>inWindow(item.submittedDate,thisWeek)).length,reportsPrev=weeklyEvents.filter(item=>inWindow(item.submittedDate,previous)).length;
    return{active:rows.length,reportsNow,reportsPrev,reportsDelta:reportsNow-reportsPrev,red:analyses.filter(item=>item.light==='red').length,yellow:analyses.filter(item=>item.light==='yellow').length,blue:analyses.filter(item=>item.light==='blue').length,
      calendarUnavailable:!!global.calendarUnavailable||rows.some(row=>row.reportCalendar?.unavailable),
      weeklyOverdue:analyses.reduce((sum,item)=>sum+item.weeklyOverdue,0),
      monthlyOverdue:analyses.reduce((sum,item)=>sum+item.monthlyOverdue,0),
      paymentsLate:analyses.filter(item=>item.paymentState.kind==='late').length,analyses};
  }

  function currentCycleBounds(schedule){
    const state=protocolState(schedule);if(!state)return null;
    const intervalDays=state.intervalDays||state.intervalWeeks*7,cycle=Math.max(1,Number(state.nextCycle)||Number(state.pendingCycle)||Number(state.lastCompletedCycle)+1||1);
    const start=addDays(schedule.startDate,(cycle-1)*intervalDays),end=addDays(start,intervalDays-1);
    return{cycle,start,end,state,key:`${schedule.startDate}:${cycle}`};
  }

  function invalidateStudent(studentId){const key=String(studentId||'');if(key){dashboardRead=null;shallowCache.delete(key);shallowReads.delete(key);deepCache.delete(key);deepReads.delete(key);}}

  function installLogout(){
    if(typeof confirmLogout!=='function'||confirmLogout.__tbIntelligenceData)return;
    const base=confirmLogout;
    const wrapped=function(){clear();return base.apply(this,arguments);};
    wrapped.__tbIntelligenceData=true;wrapped.__tbBase=base;confirmLogout=wrapped;
  }
  installLogout();window.addEventListener('team-bulls-runtime-ready',installLogout);

  window.TeamBullsTrainerIntelligenceData=Object.freeze({version:VERSION,loadRoster,loadGlobal,loadShallow,loadDashboard,loadDeepStudent,analyze,summary,pendingReport,weeklyDue,protocolState,currentCycleBounds,latestPaymentFor,latestActivityFor,trainingSessionKey,trainingSessionCount,dayDiff,addDays,todayIso,reportToday,invalidateStudent,clear});
})();
