/* Team Bulls v10.10.58 — integridade do ciclo semanal sem reescrever histórico. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_WEEKLY_REPORT_INTEGRITY_1010587__)return;
  window.__TEAM_BULLS_WEEKLY_REPORT_INTEGRITY_1010587__=true;

  const VERSION='10.10.58-weeklyintegrity17';
  const READ_TIMEOUT=10000;
  const READ_RETRIES=2;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const retryableServerRead=error=>{
    const code=String(error?.code||'').toLowerCase();
    const message=String(error?.message||error||'').toLowerCase();
    if(['permission-denied','unauthenticated','not-found','invalid-argument','failed-precondition'].some(value=>code.includes(value)))return false;
    return navigator.onLine!==false&&(
      ['unavailable','deadline-exceeded','internal','aborted','unknown','weekly-integrity-timeout'].some(value=>code.includes(value))||
      /network|offline|timeout|timed out|internal assertion|unexpected state|temporarily unavailable/.test(message)
    );
  };
  let fetchInstalled=false;
  let formRequest=null,submissionRequest=null,opening=false;
  let submitInstalled=false;
  let suppressedDuplicates=0;
  let suppressedLegacyDuplicates=0;
  let recoveredDates=0;
  let recoveredRequestKeys=0;

  const student=()=>{try{return CURRENT_USER?.role==='student'&&MODE==='cloud'&&!!db&&!!auth?.currentUser;}catch(error){return false;}};
  const scheduleToday=()=>typeof reportToday==='function'?reportToday():today();
  const stampMs=value=>{try{if(value?.toMillis)return value.toMillis();if(value?.toDate)return value.toDate().getTime();if(value?.seconds)return Number(value.seconds)*1000;return 0;}catch(error){return 0;}};
  const isoDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?String(value):'';
  // A abertura parcial também deve usar o dia da agenda, independentemente do fuso do aparelho.
  let scheduleDay;
  const scheduleStampDate=value=>{try{
    if(typeof reportDateFromTimestamp==='function')return reportDateFromTimestamp(value);
    const ms=stampMs(value);
    if(!Number.isFinite(ms)||ms<=0)return'';
    scheduleDay??=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
    const parts=Object.fromEntries(scheduleDay.formatToParts(ms).map(part=>[part.type,part.value]));
    return parts.year+'-'+parts.month+'-'+parts.day;
  }catch(error){return'';}};
  const timeout=(task,ms=READ_TIMEOUT,label='confirmar relatório semanal')=>new Promise((resolve,reject)=>{
    let settled=false;
    const timer=setTimeout(()=>{if(settled)return;settled=true;const error=new Error('Tempo esgotado: '+label);error.code='team-bulls/weekly-integrity-timeout';reject(error);},Math.max(500,Number(ms)||READ_TIMEOUT));
    Promise.resolve(task).then(value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);},error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error);});
  });
  const notify=(message,isError=false)=>{try{if(typeof showToast==='function')showToast(message,!!isError);else console[isError?'warn':'info']('[Team Bulls]',message);}catch(error){}};

  function effectiveSubmittedDate(row){
    // createdAt é timestamp do servidor e representa quando o documento realmente
    // entrou no Firestore. Ele corrige históricos em que submittedDate ficou preso
    // no período anterior (ex.: envio feito dia 20 ainda exibido como dia 14).
    return typeof reportDeliveryDate==='function'?reportDeliveryDate(row,'weekly'):
      scheduleStampDate(row?.createdAt)||isoDate(row?.submittedDate);
  }
  function normalizeWeeklyRow(row){
    if(!row||typeof row!=='object')return row;
    const stored=isoDate(row.submittedDate),effective=effectiveSubmittedDate(row);
    if(!effective||effective===stored)return row;
    recoveredDates++;
    return{...row,_storedSubmittedDate:stored,_weeklyDateRecovered:true,submittedDate:effective};
  }
  function logicalKey(row){
    const requestKey=String(row?.requestKey||'').trim();
    if(!requestKey)return'';
    return String(row?.studentId||'')+'\u0000'+requestKey;
  }
  function legacyFingerprint(row){

    const photos=Array.isArray(row?.photoIds)?row.photoIds.map(value=>String(value||'')):[];
    if(photos.length!==6||photos.some(value=>!value))return'';
    const date=effectiveSubmittedDate(row);if(!date)return'';
    const answers=JSON.stringify([row?.requestKey||'',row?.requestKind||'scheduled',row?.questions||[],row?.sectionAt||{},row?.answers||[]]);
    return[String(row?.studentId||''),date,isoDate(row?.dueDate),String(Number(row?.weight)||0),photos.join('\u0001'),answers].join('\u0000');
  }
  function prefer(candidate,current){
    const candidateCreated=stampMs(candidate?.createdAt),currentCreated=stampMs(current?.createdAt);
    if(candidateCreated!==currentCreated)return candidateCreated>currentCreated;
    const candidateSubmitted=String(candidate?.submittedDate||''),currentSubmitted=String(current?.submittedDate||'');
    if(candidateSubmitted!==currentSubmitted)return candidateSubmitted>currentSubmitted;
    return String(candidate?.id||'')>String(current?.id||'');
  }
  function dedupeWeeklyCheckins(rows){
    const source=(Array.isArray(rows)?rows:[]).map(normalizeWeeklyRow),result=[],positions=new Map(),legacyPositions=new Map();
    let suppressed=0,legacySuppressed=0;
    for(const row of source){
      const key=logicalKey(row)&&legacyFingerprint(row)?logicalKey(row)+'\u0000'+legacyFingerprint(row):'';
      if(key){
        const position=positions.get(key);
        if(position===undefined){positions.set(key,result.length);result.push(row);continue;}
        suppressed++;
        if(prefer(row,result[position]))result[position]=row;
        continue;
      }
      // Sem requestKey não inferimos identidade apenas por data/peso. Só ocultamos
      // duplicata legada quando os seis photoIds e o restante do fingerprint batem.
      const legacyKey=legacyFingerprint(row);
      if(!legacyKey){result.push(row);continue;}
      const position=legacyPositions.get(legacyKey);
      if(position===undefined){legacyPositions.set(legacyKey,result.length);result.push(row);continue;}
      legacySuppressed++;
      if(prefer(row,result[position]))result[position]=row;
    }
    suppressedDuplicates=suppressed;
    suppressedLegacyDuplicates=legacySuppressed;
    return result.sort((a,b)=>String(b?.submittedDate||'').localeCompare(String(a?.submittedDate||''))||stampMs(b?.createdAt)-stampMs(a?.createdAt)||String(b?.id||'').localeCompare(String(a?.id||'')));
  }
  function historyForRequestCalculation(rows){
    let recovered=0;
    const prepared=(Array.isArray(rows)?rows:[]).map(row=>{
      if(String(row?.requestKey||'').trim())return row;
      if(String(row?.requestKind||'scheduled')==='manual')return row;
      const due=isoDate(row?.dueDate);if(!due)return row;
      recovered++;
      return{...row,requestKey:'scheduled:'+due,_weeklyRequestKeyRecovered:true};
    });
    recoveredRequestKeys=recovered;
    return prepared;
  }

  const prioritize=(request,schedule,date,sources)=>window.TeamBullsMonthlyReports?.prioritizeWeekly?.(request,schedule,date,sources)||request;
  function dueWindow(firstDue,interval,now=scheduleToday()){
    if(!isoDate(firstDue)||!isoDate(now)||!Number.isInteger(interval)||interval<1)return null;
    const elapsedDays=(Date.parse(now)-Date.parse(firstDue))/86400000;
    if(!Number.isFinite(elapsedDays))return null;
    return{
      dueDate:elapsedDays<0?firstDue:addDaysIso(firstDue,Math.floor(elapsedDays/interval)*interval),
      overdueCount:Math.max(0,Math.ceil(elapsedDays/interval))
    };
  }
  function canonicalRequest(schedule,rows,sources){
    if(!schedule||schedule.enabled===false||!isoDate(schedule.nextDueDate))return null;
    const date=isoDate(sources?.date)||scheduleToday();
    const history=historyForRequestCalculation((rows||[]).map(normalizeWeeklyRow));
    const completed=new Set(history.map(row=>String(row.requestKey||'')));
    const manualKey='manual:'+String(schedule.extraRequestId||'');
    if(schedule.extraRequestId&&!completed.has(manualKey))return prioritize({kind:'manual',requestId:String(schedule.extraRequestId),dueDate:String(schedule.extraRequestedAt||date),requestKey:manualKey,pending:true},schedule,date,sources);
    const scheduled=history.filter(row=>row.requestKind!=='manual'&&isoDate(row.submittedDate)).sort((a,b)=>b.submittedDate.localeCompare(a.submittedDate));
    const last=scheduled[0],interval=Math.max(1,Math.min(31,Math.trunc(Number(schedule.intervalDays)||7)));
    let due=String(schedule.nextDueDate);
    if(last){
      // A saved, unfulfilled future date is an explicit trainer reschedule.
      // Otherwise count from the actual submission, never from an early duplicate's dueDate.
      if(!(due>last.submittedDate&&!completed.has('scheduled:'+due)))due=addDaysIso(last.submittedDate,interval);
    }
    const aligned=prioritize({kind:'scheduled',requestId:'',dueDate:due,requestKey:'scheduled:'+due,pending:due<=date},schedule,date,{...sources,scheduledHistory:scheduled});
    if(aligned.suppressedByMonthly)return aligned;
    const period=dueWindow(aligned.dueDate,interval,date);
    due=period?.dueDate||aligned.dueDate;
    const requestKey='scheduled:'+due;
    const occupied=history.filter(row=>row.requestKey===requestKey);
    const recovery=occupied.length>0&&occupied.every(row=>isoDate(row.submittedDate)&&row.submittedDate<due);
    if(occupied.length&&!recovery)return null;
    return{kind:'scheduled',requestId:'',dueDate:due,requestKey,pending:due<=date,overdueCount:period?.overdueCount||0,
      ...(aligned.monthlyAnchor?{monthlyAnchor:aligned.monthlyAnchor}:{}),...(recovery?{documentKey:requestKey+':recovery:v1',recovery:true}:{})};
  }
  function installRequestGuard(){
    if(typeof computeCheckinRequest!=='function')return;
    computeCheckinRequest=canonicalRequest;
  }
  const identity=request=>request?[request.kind,request.requestKey,request.dueDate,request.documentKey||request.requestKey].join('|'):'';
  const checkinIdFor=(uid,request)=>typeof weeklyCheckinDocId==='function'
    ?weeklyCheckinDocId(uid,request.documentKey||request.requestKey):'';
  function hasOpenGuard(fn){
    for(let depth=0;depth<20&&typeof fn==='function';depth++,fn=fn.__tbBase){if(fn.__tbWeeklyForm4)return true;}
    return false;
  }
  function installOpenGuard(){
    if(typeof openWeeklyCheckinModal!=='function'||hasOpenGuard(openWeeklyCheckinModal))return;
    const base=openWeeklyCheckinModal;
    const wrapped=async function(){
      if(!student()){notify('Sua sessão ainda não está pronta. Entre novamente e tente abrir o relatório.',true);return false;}
      if(opening){notify('O relatório já está abrindo. Aguarde um instante.');return false;}
      if(submissionRequest){notify('O envio anterior ainda está sendo confirmado. Aguarde.');return false;}
      if(formRequest&&document.getElementById('modal-weekly-checkin')?.classList.contains('open'))return false;
      opening=true;formRequest=null;
      try{
        const uid=String(CURRENT_USER.uid);
        const request=await refreshCanonicalRequest(uid);
        if(!student()||CURRENT_USER.uid!==uid)return false;
        if(!request.pending){notify(request.suppressedByMonthly?'A atualização mensal tem prioridade. Abra a aba Relatórios para responder ao mensal.':'O próximo relatório estará disponível em '+request.dueDate+'. Para um envio adicional, peça um relatório extra ao treinador.');return false;}
        const id=checkinIdFor(uid,request);
        const pending=id?await window.TeamBullsStudentReportSubmitReconciliation?.reconcileWeeklyPending?.({id,openingForm:true}):null;
        if(pending===true||pending===false)return pending;
        if(!student()||CURRENT_USER.uid!==uid)return false;
        formRequest=Object.freeze({...request,studentId:uid});
        return base.apply(this,arguments);
      }catch(error){formRequest=null;notify('Não foi possível confirmar a solicitação no servidor. Tente abrir o relatório novamente.',true);return false;}
      finally{opening=false;}
    };
    wrapped.__tbWeeklyForm4=true;wrapped.__tbBase=base;openWeeklyCheckinModal=wrapped;
  }

  function unwrapFetchGuard(fn){
    let current=fn;
    for(let index=0;index<6&&current?.__tbWeeklyIntegrity101058&&current.__tbBase;index++)current=current.__tbBase;
    return current;
  }
  function installFetchGuard(){
    try{
      if(typeof fetchWeeklyCheckins!=='function')return false;
      if(fetchWeeklyCheckins.__tbWeeklyIntegrity1010587){fetchInstalled=true;return true;}
      const base=unwrapFetchGuard(fetchWeeklyCheckins);
      const wrapped=async function(){return dedupeWeeklyCheckins(await base.apply(this,arguments));};
      wrapped.__tbWeeklyIntegrity101058=true;
      wrapped.__tbWeeklyIntegrity1010587=true;
      wrapped.__tbBase=base;
      fetchWeeklyCheckins=wrapped;
      fetchInstalled=true;
      return true;
    }catch(error){return false;}
  }

  async function strictServerGet(reference,label){
    if(!reference?.get)throw new Error('Consulta semanal indisponível.');
    const uid=String(CURRENT_USER?.uid||'');let lastError,connectionRechecked=false;
    for(let attempt=0;attempt<=READ_RETRIES;attempt++){
      try{
        // Sempre exige resposta do servidor: cache local nunca autoriza o envio.
        return await timeout(reference.get({source:'server'}),READ_TIMEOUT,label);
      }catch(error){
        lastError=error;
        // ca9/b815 means Firestore's shared AsyncQueue is already failed. A
        // second read or enableNetwork() cannot revive that client and only
        // allocates more work; let the caller surface the fatal state once.
        if(typeof isFirestoreClientInternalFailure==='function'&&isFirestoreClientInternalFailure(error))throw error;
        if(attempt>=READ_RETRIES||!retryableServerRead(error))throw error;
        if(!uid||CURRENT_USER?.uid!==uid||auth?.currentUser?.uid!==uid)throw error;
        if(!connectionRechecked){
          connectionRechecked=true;
          const resilience=window.TeamBullsForegroundWriteResilience;
          if(resilience?.awaitReady)await timeout(resilience.awaitReady({force:true}),READ_TIMEOUT,'aguardar a retomada do aplicativo');
          else await delay(180);
          if(CURRENT_USER?.uid!==uid||auth?.currentUser?.uid!==uid)throw error;
        }
        await delay(350*(attempt+1));
      }
    }
    throw lastError||new Error('Não foi possível confirmar o estado semanal no servidor.');
  }
  async function refreshCanonicalRequest(uid){
    if(!uid||typeof computeCheckinRequest!=='function')throw new Error('Não foi possível validar o período atual do relatório.');
    if(typeof ensureReportCycleRuntime==='function')await ensureReportCycleRuntime();
    const readWeeklyPeriod=window.TeamBullsStudentReportSubmitReconciliation?.readWeeklyPeriod;
    let data,rows;
    if(readWeeklyPeriod){
      let fresh;
      try{fresh=await readWeeklyPeriod(uid);}
      catch(error){
        if(!retryableServerRead(error)&&![429,500,502,503,504].includes(error?.status))throw error;
        await delay(350);
        fresh=await readWeeklyPeriod(uid);
      }
      data=fresh.schedule;rows=fresh.history;
      const monthly=window.TeamBullsMonthlyReports;
      if(monthly){
        if(Object.prototype.hasOwnProperty.call(fresh,'protocolSchedule')&&Array.isArray(fresh.monthlyReports)){
          monthly.remember(uid,fresh.protocolSchedule);monthly.rememberReports(uid,fresh.monthlyReports);
        }else await monthly.loadWeeklyContext(uid);
      }
    }else{
      const scheduleDoc=await strictServerGet(db.collection('checkinSchedules').doc(uid),'confirmar programação semanal');
      if(CURRENT_USER?.uid!==uid||auth?.currentUser?.uid!==uid)throw new Error('A sessão do aluno mudou durante a confirmação.');
      const historySnap=await strictServerGet(db.collection('weeklyCheckins').where('studentId','==',uid),'confirmar histórico semanal');
      data=scheduleDoc?.exists?scheduleDoc.data():null;
      rows=(historySnap?.docs||[]).map(doc=>({...doc.data(),id:doc.id}));
      await window.TeamBullsMonthlyReports?.loadWeeklyContext?.(uid);
    }
    if(CURRENT_USER?.uid!==uid||auth?.currentUser?.uid!==uid)throw new Error('A sessão do aluno mudou durante a confirmação.');
    if(!data)throw new Error('A programação semanal não está mais disponível.');
    const schedule={...data,studentId:uid};
    const history=dedupeWeeklyCheckins(rows);
    const requestHistory=historyForRequestCalculation(history);
    const request=computeCheckinRequest(schedule,requestHistory);
    if(!request||!String(request.requestKey||'').trim())throw new Error('Não há uma solicitação semanal válida para enviar agora.');
    WEEKLY_CHECKIN_SCHEDULE=schedule;
    WEEKLY_CHECKINS=history;
    WEEKLY_CHECKIN_REQUEST=request;
    WEEKLY_CHECKIN_STATE_UID=uid;
    return {...request,scheduleVersion:queuedScheduleVersion(schedule)};
  }

  function queuedScheduleVersion(schedule){
    return `${String(schedule?.nextDueDate||'')}|${Number(schedule?.intervalDays)||7}`;
  }
  function civilDate(value){
    const date=isoDate(value),ms=Date.parse(date+'T00:00:00Z');
    return date&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date?date:'';
  }
  const weeklyError=(reason,message)=>Object.assign(new Error(message),{code:'team-bulls/weekly-'+reason});
  async function assertQueuedSubmission(opened){
    const uid=String(CURRENT_USER?.uid||''),user=auth?.currentUser;
    const revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:null;
    const current=()=>student()&&CURRENT_USER?.uid===uid&&auth?.currentUser===user&&user?.uid===uid&&
      (revision===null||revision===AUTH_STATE_REVISION);
    if(!uid||!current())throw weeklyError('session-changed','A sessão mudou antes de verificar o envio semanal.');
    const due=civilDate(opened?.dueDate),kind=opened?.kind,key=opened?.requestKey,documentKey=opened?.documentKey||key;
    const validKey=kind==='scheduled'?key==='scheduled:'+due&&
      (documentKey===key||opened.recovery===true&&documentKey===key+':recovery:v1')
      :kind==='manual'&&typeof key==='string'&&key.startsWith('manual:')&&key.length>7&&documentKey===key;
    if(opened?.studentId!==uid||opened.pending!==true||!due||due>scheduleToday()||!validKey)
      throw weeklyError('request-invalid','O relatório salvo não tem uma solicitação semanal válida.');

    const read=window.TeamBullsStudentReportSubmitReconciliation?.readWeeklyPeriod;
    if(typeof read!=='function')throw weeklyError('snapshot-unavailable','A consulta semanal ainda está carregando.');
    const fresh=await read(uid,{weeklyOnly:true});
    if(!current())throw weeklyError('session-changed','A sessão mudou durante a consulta semanal.');
    const {schedule,history}=fresh||{},next=civilDate(schedule?.nextDueDate);
    if(!schedule||schedule.studentId!==uid||!next)
      throw weeklyError('schedule-invalid','A programação semanal precisa ser conferida pelo treinador.');
    if(schedule.enabled===false)throw weeklyError('schedule-disabled','Os relatórios semanais estão desativados nesta conta.');
    if(!Array.isArray(history))throw weeklyError('snapshot-unavailable','O servidor não confirmou o histórico semanal.');

    // O prazo do relatório guardado fica fixo durante a retomada. A chegada de
    // uma semana nova ou de um aviso mensal não muda a solicitação já preenchida.
    const manualMatches=typeof schedule.extraRequestId==='string'&&!!schedule.extraRequestId&&
      key==='manual:'+schedule.extraRequestId&&due===civilDate(schedule.extraRequestedAt);
    const anchor=civilDate(opened.monthlyAnchor);
    const restarted=anchor&&due>=addDaysIso(anchor,Math.max(1,Math.min(31,Math.trunc(Number(schedule.intervalDays)||7))));
    const scheduledMatches=!opened.scheduleVersion||(due>=next||restarted)&&opened.scheduleVersion===queuedScheduleVersion(schedule);
    if(!(kind==='manual'?manualMatches:scheduledMatches))
      throw weeklyError('schedule-changed','A solicitação deste relatório salvo mudou. O original foi mantido neste aparelho.');

    const delivered=history.some(row=>{
      if(row?.studentId!==uid)return false;
      if(kind==='manual')return row.requestKey===key;
      if(row.requestKind==='manual')return false;
      const samePeriod=row.requestKey===key||!row.requestKey&&civilDate(row.dueDate)===due;
      return samePeriod&&effectiveSubmittedDate(row)>=due;
    });
    if(delivered)throw weeklyError('already-delivered','O servidor já tem um relatório deste período. Confira o histórico.');
    return true;
  }

  function unwrapSubmit(fn){
    let current=fn;
    for(let index=0;index<8;index++){
      if(current?.__tbActivityBridge101047&&current.__tbBase){current=current.__tbBase;continue;}
      if(current?.__tbWeeklyIntegrity101058&&!current?.__tbWeeklyIntegrity1010587&&current.__tbBase){current=current.__tbBase;continue;}
      break;
    }
    return current;
  }
  function installSubmitGuard(){
    try{
      if(!student()||typeof submitWeeklyCheckin!=='function')return false;
      let current=submitWeeklyCheckin;
      if(current?.__tbActivityBridge101047&&current.__tbBase?.__tbWeeklyIntegrity1010587){submitInstalled=true;return true;}
      if(current?.__tbWeeklyIntegrity1010587){submitInstalled=true;return true;}
      const base=unwrapSubmit(current);
      // Só envolvemos o submit canônico corrigido. Assim um runtime antigo não
      // recebe um selo falso de compatibilidade nem volta a escrever pelo fluxo legado.
      if(typeof base!=='function'||base.__tbRestCanonical101057!==true)return false;
      const wrapped=async function(){
        const uid=String(CURRENT_USER?.uid||'');
        if(!student()||!uid)return base.apply(this,arguments);
        if(window.TeamBullsReportOutbox)return base.apply(this,arguments);
        const status=(message,stage,error)=>{
          const reportStatus=window.TeamBullsStudentReportSubmitReconciliation?.reportStatus;
          if(reportStatus)reportStatus('w',message,stage,error);else if(error)notify(message,true);
        };
        if(navigator.onLine===false){status('Sem internet. Suas respostas e fotos continuam no formulário.','report-period',{code:'team-bulls/offline'});return false;}
        if(wrapped.busy)return false;
        wrapped.busy=true;
        try{
        const opened=formRequest;
        if(!opened||opened.studentId!==uid){status('Abra o relatório novamente antes de enviar.','report-period',new Error('Período indisponível'));return false;}
        const id=checkinIdFor(uid,opened);
        const pending=id?await window.TeamBullsStudentReportSubmitReconciliation?.reconcileWeeklyPending?.({id}):null;
        if(pending===true||pending===false)return pending;
        const modal=document.getElementById('modal-weekly-checkin');
        try{
          status('Confirmando o período do relatório…');
          const fresh=await refreshCanonicalRequest(uid);
          if(formRequest!==opened||(modal&&!modal.classList.contains('open')))return false;
          if(!fresh.pending||identity(opened)!==identity(fresh)){formRequest=null;status('Esta solicitação mudou ou já foi atendida. Abra a lista de relatórios para conferir o período atual.','report-period',new Error('Conflito de período'));return false;}
          submissionRequest=Object.freeze({...fresh,studentId:uid});
        }catch(error){
          console.warn('[Team Bulls] envio semanal bloqueado por estado não confirmado',error?.code||error?.message||error);
          if(CURRENT_USER?.uid===uid&&formRequest===opened)status('Não foi possível confirmar o período. Suas respostas e fotos continuam neste formulário. Toque em Enviar novamente.','report-period',error);
          return false;
        }
        const result=await base.apply(this,arguments);
        if(result===true)formRequest=null;
        return result;
        }finally{submissionRequest=null;wrapped.busy=false;}
      };
      wrapped.__tbWeeklyIntegrity101058=true;
      wrapped.__tbWeeklyIntegrity1010587=true;
      // O reconciliador reconhece este wrapper como continuação do submit REST,
      // evitando que seus timers o substituam pelo caminho sem o preflight fresco.
      wrapped.__tbRestCanonical101057=true;
      wrapped.__tbWeeklyAttempt6=base.__tbWeeklyAttempt6;
      wrapped.__tbBase=base;
      submitWeeklyCheckin=wrapped;
      submitInstalled=true;
      try{window.TeamBullsStudentTrainerActivityBridge?.install?.();}catch(error){}
      return true;
    }catch(error){return false;}
  }

  function install(){
    installRequestGuard();
    installFetchGuard();
    installOpenGuard();
    if(student())installSubmitGuard();
    return fetchInstalled&&(!student()||submitInstalled);
  }

  install();
  [120,500,1400].forEach(delay=>setTimeout(install,delay));
  window.addEventListener('team-bulls-runtime-ready',install);
  window.addEventListener('team-bulls-runtime-state',install);
  window.addEventListener('team-bulls-student-runtime-ready',install);
  window.addEventListener('team-bulls-intelligence-ready',install);
  window.addEventListener('pageshow',install,{passive:true});

  window.TeamBullsWeeklyReportIntegrity=Object.freeze({
    version:VERSION,
    install,
    dedupe:dedupeWeeklyCheckins,
    effectiveSubmittedDate,
    fingerprint:legacyFingerprint,
    canOpenForm:()=>!!formRequest&&student()&&formRequest.studentId===CURRENT_USER.uid,
    submissionRequest:()=>submissionRequest,
    openedRequest:()=>formRequest,
    assertQueuedSubmission,
    assertSubmissionCurrent:async opened=>{
      const fresh=await refreshCanonicalRequest(String(opened?.studentId||''));
      if(!fresh.pending||identity(opened)!==identity(fresh))throw new Error('A programação mudou. A atualização mensal tem prioridade quando estiver disponível. Suas respostas continuam neste formulário.');
      return true;
    },
    state:()=>({fetchInstalled,submitInstalled,suppressedDuplicates,suppressedLegacyDuplicates,recoveredDates,recoveredRequestKeys})
  });
})();
