/* Relatórios completos do ciclo: o treinador prepara o pedido; a data libera a resposta. */
'use strict';
(()=>{
  if(window.TeamBullsMonthlyReports)return;
  const VERSION='10.10.59-monthly7';
  const schedules=new Map();
  let syncing=null,synced=null,syncedAt=0;
  const iso=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
  const monthly=report=>report?.reportType==='monthly';
  const scheduleToday=()=>typeof reportToday==='function'?reportToday():today();
  const trainer=()=>CURRENT_USER?.role==='trainer'&&MODE==='cloud'&&!!db&&auth?.currentUser?.uid===CURRENT_USER.uid;
  const student=uid=>CURRENT_USER?.role==='student'&&CURRENT_USER.uid===uid&&auth?.currentUser?.uid===uid&&MODE==='cloud';
  const revision=()=>typeof AUTH_STATE_REVISION==='undefined'?null:AUTH_STATE_REVISION;
  function session(){
    const uid=CURRENT_USER.uid,role=CURRENT_USER.role,owner=CURRENT_USER.trainerId,service=db,serial=revision();
    return ()=>db===service&&revision()===serial&&CURRENT_USER?.uid===uid&&CURRENT_USER.role===role&&
      (role==='trainer'?trainer():student(uid)&&CURRENT_USER.trainerId===owner);
  }
  function check(current){
    if(!current())throw new Error('A sessão mudou durante a consulta.');
  }
  async function read(ref,label){
    const snapshot=await withTimeout(ref.get({source:'server'}),10000,label);
    const unconfirmed=item=>item.metadata?.fromCache||item.metadata?.hasPendingWrites;
    if(!snapshot||unconfirmed(snapshot)||snapshot.docs?.some(unconfirmed))
      throw new Error('Aguarde a confirmação da agenda e tente novamente.');
    return snapshot;
  }
  const message=(text,error=false)=>{if(typeof showToast==='function')showToast(text,error);};

  const reportHistory=new Map();
  const rowsFor=(schedule,rows)=> (Array.isArray(rows)?rows:reportHistory.get(schedule?.studentId)||[])
    .filter(row=>monthly(row)&&row.studentId===schedule.studentId&&row.trainerId===schedule.trainerId);
  function rememberReports(uid,rows){
    // O calendário não precisa reter respostas, medidas ou referências das fotos.
    reportHistory.set(String(uid),(Array.isArray(rows)?rows:[]).filter(row=>monthly(row)&&row.studentId===uid)
      .map(({id,studentId,trainerId,reportType,monthlyCycleKey,dueDate,answered,answeredAt,submittedDate,cancelledAt,earlyReleaseAt})=>
        ({id,studentId,trainerId,reportType,monthlyCycleKey,dueDate,answered,answeredAt,submittedDate,cancelledAt,earlyReleaseAt})));
  }
  function requestIdentity(schedule,weeks,anchor,dueDate){
    const key=JSON.stringify([schedule.trainerId,schedule.studentId,schedule.startDate,weeks,anchor,dueDate]);
    return{key,dueDate,id:stableEntityId('monthly-report',key)};
  }
  // A duração do treino continua em semanas. A nova contagem só entra na
  // virada de um ciclo padrão, sem reescrever o prazo de um pedido preparado.
  const calendarStart='2026-12-26';
  function calendarWindow(schedule,state,delivered,rows){
    const base=delivered||schedule.startDate;
    const legacyDays=state.intervalDays;
    const legacyFirst=addDaysIso(base,(delivered?1:state.lastCompletedCycle+1)*legacyDays);
    const old={firstDue:legacyFirst,days:legacyDays};
    if(state.intervalWeeks!==4||base<calendarStart)return old;
    // Uma instalação anterior pode já ter apresentado a data de 4 semanas.
    // Manter inclusive o cancelamento, sem reabrir a obrigação por mais dois dias.
    if(rows.some(row=>!row.answered&&row.dueDate===addDaysIso(base,legacyDays)&&row.id)){
      return {firstDue:addDaysIso(base,legacyDays),days:legacyDays};
    }
    const day=new Date(base+'T00:00:00Z').getUTCDay();
    const weekend=day===0||day===6;
    // 30 dias depois de sábado é segunda. Use o domingo imediatamente anterior.
    // Depois de domingo, a terça volta dois dias para o mesmo fim de semana.
    return {firstDue:addDaysIso(base,weekend?(day===6?29:28):30),days:weekend?28:30};
  }
  function cycle(schedule,date=scheduleToday(),history){
    if(!schedule||!iso(schedule.startDate)||!schedule.studentId||!schedule.trainerId)return null;
    const state=v109ProtocolState(schedule,date);
    if(!state)return null;
    const {intervalWeeks:weeks}=state,rows=rowsFor(schedule,history);
    const latest=rows.filter(row=>row.answered===true&&!row.cancelledAt).map(row=>({row,day:answeredDate(row)}))
      .filter(item=>iso(item.day)&&item.day<=date).sort((a,b)=>a.day.localeCompare(b.day)).at(-1)||null;
    const delivered=latest?.day||'';
    // A revisão administrativa pode ser concluída antes ou depois da resposta.
    // Somente o recebimento do mensal reinicia a contagem dos relatórios.
    const reset=!!delivered;
    // O extra completo antecipado usa o mesmo pedido. Preserva a data planejada
    // do próximo mensal sem alterar o recebimento nem a retomada do semanal.
    const planned=latest?.row.earlyReleaseAt&&iso(latest.row.dueDate)&&latest.row.dueDate>delivered
      &&latest.row.dueDate<=addDaysIso(delivered,3)?latest.row.dueDate:delivered;
    const {firstDue,days}=calendarWindow(schedule,state,planned,rows);
    const elapsed=(Date.parse(date)-Date.parse(firstDue))/86400000;
    const target=addDaysIso(firstDue,Math.max(0,Math.floor(elapsed/days))*days);
    const anchor=reset?delivered:iso(schedule.lastCompletedDate)&&addDaysIso(schedule.lastCompletedDate,days)===target?schedule.lastCompletedDate:schedule.startDate;
    const aligned=day=>day>=firstDue&&(Date.parse(day)-Date.parse(firstDue))%(days*86400000)===0;
    const closed=new Set(rows.filter(row=>(row.answered||row.cancelledAt)&&iso(row.dueDate)&&aligned(row.dueDate)).map(row=>row.dueDate));
    const cancelledThrough=rows.filter(row=>row.cancelledAt&&iso(row.dueDate)&&row.dueDate<=date).map(row=>row.dueDate).sort().at(-1)||'';
    const edited=typeof reportDateFromTimestamp==='function'?reportDateFromTimestamp(schedule.updatedAt):'';
    // Se um treino mudou ou virou o mês, um formulário já liberado continua
    // respondível com o mesmo ID. Não trocar um rascunho pelo pedido futuro.
    const released=rows.filter(row=>{
      if(row.answered||row.cancelledAt||!row.id||!iso(row.dueDate)||
        row.dueDate<=delivered||row.dueDate<=cancelledThrough||closed.has(row.dueDate))return false;
      // A liberação explícita já permitiu iniciar a ficha, mesmo antes do
      // vencimento. Trocar a duração do treino não pode invalidar esse envio.
      if(row.earlyReleaseAt){
        const opened=typeof reportDateFromTimestamp==='function'?reportDateFromTimestamp(row.earlyReleaseAt):'';
        return !opened||!delivered||opened>delivered;
      }
      if(row.dueDate>date)return false;
      if(reset)return aligned(row.dueDate);
      // Um intervalo reprogramado antes da liberação substitui o prazo
      // futuro anterior. Alterações de treino não invalidam pedidos vencidos.
      if(!edited||edited<row.dueDate){
        try{
          const key=JSON.parse(row.monthlyCycleKey);
          if(Array.isArray(key)&&key[2]===schedule.startDate&&Number(key[3])!==weeks)return false;
        }catch{}
      }
      return true;
    }).sort((a,b)=>b.dueDate.localeCompare(a.dueDate)||String(a.id).localeCompare(String(b.id)))[0];
    let dueDate=target;
    while(closed.has(dueDate)||dueDate<=cancelledThrough)dueDate=addDaysIso(dueDate,days);
    const active=released||rows.find(row=>row.dueDate===dueDate&&!row.answered&&!row.cancelledAt&&row.id&&row.dueDate>cancelledThrough);
    const identity=active?{id:active.id,key:active.monthlyCycleKey,dueDate:active.dueDate}:requestIdentity(schedule,weeks,anchor,dueDate);
    const overdue=Math.max(0,Math.ceil(elapsed/days)-[...closed].filter(day=>day<date).length);
    const pending=identity.dueDate<=date||!!active?.earlyReleaseAt;
    return{...identity,delivered,pending,prepared:!!active,overdueCount:pending?Math.max(Number(identity.dueDate<date),overdue):0};
  }
  function remember(uid,schedule){
    schedules.set(uid,schedule);
    if(schedule===undefined)reportHistory.set(uid,undefined);
  }
  function studentCycle(uid){
    const schedule=schedules.get(uid);
    return student(uid)&&schedule?.trainerId===CURRENT_USER.trainerId&&Array.isArray(reportHistory.get(uid))?cycle(schedule):null;
  }
  function status(report,schedule=schedules.get(report?.studentId),date=scheduleToday()){
    if(report?.answered===true)return'answered';
    if(report?.cancelledAt)return'cancelled';
    if(!monthly(report))return'pending';
    if(schedule===undefined)return trainer()&&iso(report.dueDate)?(report.earlyReleaseAt||report.dueDate<=date?'pending':'scheduled'):'loading';
    const current=cycle(schedule,date);
    if(!current||report.studentId!==schedule.studentId||report.trainerId!==schedule.trainerId||report.monthlyCycleKey!==current.key||report.dueDate!==current.dueDate||report.id!==current.id)return'superseded';
    return current.pending?'pending':'scheduled';
  }
  async function loadSchedule(uid,save=true){
    if(!student(uid)&&!trainer())throw new Error('A sessão mudou. Entre novamente.');
    const current=session();
    const doc=await read(db.collection('protocolReviewSchedules').doc(uid),'confirmar ciclo mensal');
    check(current);
    const row=doc.exists?doc.data():null;
    const owner=trainer()?CURRENT_USER.uid:CURRENT_USER.trainerId;
    if(row&&((row.studentId&&row.studentId!==uid)||row.trainerId!==owner))throw new Error('Agenda fora da carteira atual.');
    const schedule=row?{...row,studentId:uid}:null;
    if(save)remember(uid,schedule);
    return schedule;
  }

  function answeredDate(report){
    if(typeof reportDeliveryDate==='function')return reportDeliveryDate(report,'questionnaire');
    const stamp=report?.answeredAt;
    const date=stamp?.toDate?.()||(stamp?.seconds?new Date(stamp.seconds*1000):typeof stamp==='string'?new Date(stamp):null);
    if(date instanceof Date&&!Number.isNaN(date.getTime()))return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
    return iso(report?.submittedDate)?String(report.submittedDate):'';
  }
  function prioritizeWeekly(request,weeklySchedule={},date=scheduleToday(),sources){
    if(!request)return request;
    const uid=String(weeklySchedule.studentId||(CURRENT_USER?.role==='student'?CURRENT_USER.uid:'')||'');
    if(!uid)return request;
    const supplied=sources?.monthlySchedule!==undefined&&Array.isArray(sources.monthlyReports);
    if(!supplied&&(schedules.get(uid)===undefined||!Array.isArray(reportHistory.get(uid)))){
      return CURRENT_USER?.role==='student'?{...request,pending:false,suppressedByMonthly:true,monthlyContextLoading:true}:request;
    }
    const schedule=supplied?sources.monthlySchedule:schedules.get(uid);
    const current=schedule?.studentId===uid?cycle(schedule,date,supplied?sources.monthlyReports:undefined):null;
    const completed=current?.delivered;
    const interval=Math.max(1,Math.min(31,Math.trunc(Number(weeklySchedule.intervalDays)||7)));
    const resumeDate=completed?addDaysIso(completed,interval):'';
    if(current?.pending){
      return{...request,pending:false,suppressedByMonthly:true,monthlyDueDate:current.dueDate,monthlyReportId:current.id};
    }
    if(request.kind==='manual')return resumeDate&&date<resumeDate?{...request,pending:false,suppressedByMonthly:true,resumeDate}:request;
    let due=request.dueDate;
    if(resumeDate&&Array.isArray(sources?.scheduledHistory)){
      // Uma entrega antiga retomada pela fila após o mensal continua no
      // histórico, mas não pode empurrar a primeira semana do novo ciclo.
      const last=sources.scheduledHistory.find(row=>row.submittedDate>=resumeDate&&(!iso(row.dueDate)||row.dueDate>=resumeDate));
      const changed=typeof reportDateFromTimestamp==='function'?reportDateFromTimestamp(weeklySchedule.updatedAt):'';
      const explicit=changed>completed&&weeklySchedule.nextDueDate>=resumeDate&&(!last||weeklySchedule.nextDueDate>last.submittedDate);
      due=explicit?weeklySchedule.nextDueDate:last?addDaysIso(last.submittedDate,interval):resumeDate;
    }
    if(resumeDate&&due<resumeDate)due=resumeDate;
    if(resumeDate&&date<resumeDate)return{...request,pending:false,suppressedByMonthly:true,resumeDate:due,dueDate:due,requestKey:'scheduled:'+due};
    if(current&&current.dueDate>date&&due>=current.dueDate&&due<addDaysIso(current.dueDate,interval))due=addDaysIso(current.dueDate,interval);
    if(due===request.dueDate&&!completed)return request;
    const {documentKey,recovery,...rest}=request;
    return{...rest,dueDate:due,requestKey:'scheduled:'+due,pending:due<=date,...(completed?{monthlyAnchor:completed}:{})};
  }
  const historyReads=new Map();
  function readHistory(uid){
    // O painel e a preparação automática costumam abrir juntos. Compartilhar
    // apenas a leitura em andamento, por conta e aluno, sem cache de respostas.
    const key=JSON.stringify([CURRENT_USER.uid,uid]),previous=historyReads.get(key);
    if(previous?.current())return previous.task;
    const current=session();
    const task=read(db.collection('questionnaires').where('studentId','==',uid).where('reportType','==','monthly'),'confirmar histórico mensal')
      .then(snapshot=>{check(current);return snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));})
      .finally(()=>{if(historyReads.get(key)?.task===task)historyReads.delete(key);});
    historyReads.set(key,{current,task});
    return task;
  }
  async function readContext(uid){
    if(!student(uid)&&!trainer())throw new Error('A sessão mudou. Entre novamente.');
    const current=session();
    const [schedule,history]=await Promise.all([
      loadSchedule(uid,false),
      readHistory(uid)
    ]);
    check(current);
    remember(uid,schedule);
    rememberReports(uid,history);
    return {schedule,history};
  }
  async function loadWeeklyContext(uid){
    return (await readContext(uid)).schedule;
  }
  async function trainerCalendar(uid,weeklySchedule,monthlySchedule,knownWeekly){
    if(!trainer()||!uid||monthlySchedule&&monthlySchedule.trainerId!==CURRENT_USER.uid)throw new Error('Agenda fora da carteira deste treinador.');
    const current=session();
    const history=monthlySchedule?await readHistory(uid):[];
    check(current);
    const date=scheduleToday(),monthlyRequest=cycle(monthlySchedule,date,history);
    remember(uid,monthlySchedule);rememberReports(uid,history);
    let weeklyRequest=null;
    if(!monthlyRequest?.pending&&weeklySchedule?.enabled!==false&&weeklySchedule?.studentId===uid){
      const rows=Array.isArray(knownWeekly)?knownWeekly:(await read(db.collection('weeklyCheckins').where('studentId','==',uid),'confirmar histórico semanal')).docs.map(doc=>doc.data());
      check(current);
      weeklyRequest=computeCheckinRequest(weeklySchedule,rows.filter(row=>row.studentId===uid),{date,monthlySchedule,monthlyReports:history});
      if(weeklyRequest?.suppressedByMonthly&&!weeklyRequest.resumeDate)weeklyRequest=null;
    }
    return{monthly:monthlyRequest,weekly:weeklyRequest,date};
  }

  async function pending(rows,uid){
    if(rows.some(monthly)){await loadSchedule(uid);rememberReports(uid,rows);}
    return rows.filter(report=>report.answered!==true&&status(report)==='pending');
  }
  async function refreshVisibleReports(uid){
    if(!student(uid))return;
    const valid=session(),visible=()=>valid()&&document.querySelector('.screen.active')?.id==='screen-my-quest';
    if(!visible())return;
    try{
      const snap=await read(db.collection('questionnaires').where('studentId','==',uid),'atualizar relatórios');
      if(!visible())return;
      MY_QUEST_CACHE=snap.docs.map(doc=>({...doc.data(),id:doc.id})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
      rememberReports(uid,MY_QUEST_CACHE);
      renderQuestList(MY_QUEST_CACHE,'my-quest-list','my-quest-empty',false);
    }catch(error){if(visible())message('Não foi possível atualizar a lista de relatórios. Abra a aba novamente.',true);}
  }
  async function assertAvailable(report){
    if(!monthly(report))return true;
    const uid=String(report.studentId||'');
    if(!student(uid)||report.trainerId!==CURRENT_USER.trainerId)throw new Error('Este relatório não pertence à sua sessão atual.');
    const valid=session(),{schedule,history}=await readContext(uid);
    check(valid);
    const fresh=history.find(row=>row.id===report.id);
    const state=fresh&&fresh.dueDate===report.dueDate&&fresh.monthlyCycleKey===report.monthlyCycleKey?status(fresh,schedule):'superseded';
    if(state==='scheduled')throw new Error('O relatório mensal será liberado em '+fmt(report.dueDate)+'.');
    if(state!=='pending')throw new Error('Este ciclo foi atualizado ou o relatório já foi enviado. Abra novamente a lista de relatórios.');
    return true;
  }

  async function findRequest(uid,id){
    // Consultar a coleção evita GET de documento inexistente, negado pelas Rules 28.
    return (await readHistory(uid)).find(row=>row.id===id)||null;
  }
  function sameCycle(report,current,uid,trainerUid){
    return monthly(report)&&report.id===current.id&&report.studentId===uid&&report.trainerId===trainerUid&&report.monthlyCycleKey===current.key&&report.dueDate===current.dueDate;
  }
  async function readPreparation(uid,valid){
    const schedule=await loadSchedule(uid,false);
    check(valid);
    // Um aluno sem cronograma não tem pedido automático a preparar.
    const history=schedule?await readHistory(uid):[];
    check(valid);
    return {schedule,history};
  }
  async function prepare(uid,initial){
    if(!trainer())throw new Error('A preparação do relatório exige a sessão do treinador.');
    const trainerUid=CURRENT_USER.uid,valid=session();
    const {schedule,history}=initial||await readPreparation(uid,valid);
    check(valid);
    remember(uid,schedule);
    rememberReports(uid,history);
    if(!schedule)return null;
    if(typeof VIEW_STUDENT!=='undefined'&&VIEW_STUDENT?.uid===uid)window.TeamBullsTrainerOverdueReportStatus?.sync?.(schedule);
    const current=cycle(schedule,scheduleToday(),history);if(!current)return null;
    const existing=history.find(report=>report.id===current.id);
    if(existing){
      if(!sameCycle(existing,current,uid,trainerUid))throw new Error('Identidade do relatório mensal divergente.');
      return existing;
    }
    const {questions,sectionAt}=buildWeeklyCheckinQuestions();
    if(!questions.length||questions.length>60)throw new Error('Perguntas do relatório completo indisponíveis.');
    const {schedule:fresh,history:confirmedHistory}=await readContext(uid);
    check(valid);
    if(!trainer()||CURRENT_USER.uid!==trainerUid||cycle(fresh,scheduleToday(),confirmedHistory)?.id!==current.id)throw new Error('O ciclo mudou durante a preparação. Tente sincronizar novamente.');
    // Outra aba pode ter criado o pedido desde a primeira consulta.
    const found=confirmedHistory.find(report=>report.id===current.id);
    if(found){
      if(!sameCycle(found,current,uid,trainerUid))throw new Error('Identidade do relatório mensal divergente.');
      return found;
    }
    const payload={studentId:uid,trainerId:trainerUid,title:'Relatório mensal completo',reportType:'monthly',requestMode:'full',
      monthlyCycleKey:current.key,dueDate:current.dueDate,questions,sectionAt,answers:null,answered:false,
      requiresPhotos:true,requiredPhotoCount:6,allQuestionsRequired:true,createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    try{
      // Rules 28 permitem ao treinador criar, mas NÃO atualizar questionários.
      // Mesmo duas abas concorrentes não conseguem sobrescrever respostas/histórico.
      await cloudWrite(db.collection('questionnaires').doc(current.id).set(payload),'preparar relatório mensal');
    }catch(error){
      check(valid);
      const confirmed=await findRequest(uid,current.id).catch(()=>null);
      check(valid);
      if(!sameCycle(confirmed,current,uid,trainerUid))throw error;
      return confirmed;
    }
    const created={...payload,id:current.id};
    check(valid);
    rememberReports(uid,[...confirmedHistory,created]);
    return created;
  }
  function ensureForStudent(uid){
    // Cada chamada relê o ciclo. Uma gravação de nova agenda não pode herdar
    // a Promise de preparação do ciclo anterior. A identidade/Rules deduplicam.
    return prepare(uid);
  }
  async function releaseForFullExtra(uid,mode,reportType){
    if(mode!=='full'||reportType!=='standard-extra')return null;
    if(!trainer())throw new Error('Entre como treinador para solicitar o relatório.');
    const actor=CURRENT_USER.uid,valid=session();
    const same=()=>valid()&&(typeof VIEW_STUDENT==='undefined'||!VIEW_STUDENT||VIEW_STUDENT.uid===uid);
    const schedule=await loadSchedule(uid);
    if(!same())throw new Error('A sessão mudou durante a consulta.');
    if(!schedule||schedule.trainerId!==actor)return null;
    const history=await readHistory(uid),date=scheduleToday();
    if(!same())throw new Error('A sessão mudou durante a consulta.');
    const current=cycle(schedule,date,history);
    if(!current||current.dueDate<date||current.dueDate>addDaysIso(date,3))return null;
    const report=history.find(row=>row.id===current.id)||await ensureForStudent(uid);
    if(!same()||!sameCycle(report||{},current,uid,actor)||report.requestMode!=='full'||!report.questions?.length||
       report.requiredPhotoCount!==6||report.requiresPhotos!==true)throw new Error('Confira o relatório mensal antes de solicitar o extra.');
    // Um pedido já liberado pode ter um rascunho local. Nunca recriá-lo.
    if(current.pending)return current.id;
    const ref=db.collection('questionnaires').doc(current.id),plan=db.collection('protocolReviewSchedules').doc(uid);
    await cloudWrite(db.runTransaction(async transaction=>{
      const [fresh,active]=await Promise.all([transaction.get(ref),transaction.get(plan)]);
      const row=fresh.exists?{...fresh.data(),id:fresh.id}:null;
      if(!same()||!row||!active.exists||!sameCycle(row,current,uid,actor)||row.answered||row.cancelledAt||
        cycle(active.data(),scheduleToday(),[...history.filter(item=>item.id!==row.id),row])?.id!==current.id)
        throw new Error('O pedido mensal mudou. Atualize a lista antes de continuar.');
      if(!row.earlyReleaseAt)transaction.update(ref,{earlyReleaseAt:firebase.firestore.FieldValue.serverTimestamp()});
    }),'antecipar relatório mensal');
    return current.id;
  }
  async function sync(){
    if(!trainer())return false;
    if(syncing?.current())return syncing.task;
    const trainerUid=CURRENT_USER.uid,current=session(),entry={current};
    syncing=entry;
    entry.task=(async()=>{
      // Rules 28 comprovam a carteira por role + trainerId em users. Os
      // cronogramas são lidos pelo UID de cada aluno, sem listagem global.
      const snap=await read(db.collection('users').where('trainerId','==',trainerUid).where('role','==','student'),'alunos dos ciclos mensais');
      if(!current())return false;
      const active=snap.docs.filter(doc=>{
        const row=doc.data();
        return row.status==='active'&&row.trainerId===trainerUid&&row.role==='student';
      });
      let failures=0;
      // Mantém o limite de seis consultas simultâneas, sem ler o histórico
      // antes da agenda. No máximo três pedidos em preparação por vez.
      for(let offset=0;offset<active.length;offset+=6){
        if(!current())return false;
        const batch=active.slice(offset,offset+6);
        const results=await Promise.allSettled(batch.map(doc=>readPreparation(doc.id,current)));
        for(let start=0;start<batch.length;start+=3){
          if(!current())return false;
          await Promise.all(results.slice(start,start+3).map(async (result,index)=>{
            try{
              if(result.status==='rejected')throw result.reason;
              await prepare(batch[start+index].id,result.value);
            }catch(error){
              if(!current())return;
              failures++;
              console.warn('[Team Bulls] pedido mensal não preparado',error?.code||error?.message);
            }
          }));
        }
      }
      if(!current())return false;
      if(failures){message('Não foi possível preparar '+failures+' relatório(s) mensal(is). Reabra o app conectado para tentar novamente.',true);return false;}
      synced=current;syncedAt=Date.now();return true;
    })().catch(error=>{
      if(!current())return false;
      console.warn('[Team Bulls] sincronização dos ciclos mensais',error?.code||error?.message);
      message('Não foi possível preparar os relatórios mensais. Reabra o app conectado para tentar novamente.',true);
      return false;
    }).finally(()=>{if(syncing===entry)syncing=null;});
    return entry.task;
  }
  function resume(){
    if(trainer()&&(!synced?.()||Date.now()-syncedAt>60000))sync();
    else if(CURRENT_USER?.role==='student')window.TeamBullsStudentRequestRealtime?.recompute?.('monthly-ready');
  }
  window.TeamBullsMonthlyReports=Object.freeze({version:VERSION,cycle,studentCycle,status,remember,rememberReports,prioritizeWeekly,loadWeeklyContext,trainerCalendar,pending,loadSchedule,assertAvailable,ensureForStudent,releaseForFullExtra,sync,refreshVisibleReports});
  window.addEventListener('team-bulls-runtime-ready',resume);
  window.addEventListener('team-bulls-runtime-state',resume);
  window.addEventListener('team-bulls-intelligence-ready',resume);
  window.addEventListener('pageshow',resume,{passive:true});
  window.addEventListener('online',resume,{passive:true});
  resume();
})();
