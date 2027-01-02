/* Fila local de relatórios já autorizados pelo aluno. */
'use strict';
(()=>{
  if(window.TeamBullsReportOutbox)return;
  const version='10.10.76-reportoutbox8';
  const source='report-outbox',syncTag='team-bulls-report-outbox';
  const weeklyRetryPolicy=2;
  const storage=()=>window.TeamBullsWorkflowStorage;
  const owner=()=>CURRENT_USER?.role==='student'?String(CURRENT_USER.uid||''):'';
  const online=()=>navigator.onLine!==false;
  const offlineAccount=()=>typeof ACCESS_MODE!=='undefined'&&ACCESS_MODE==='offline-registered'&&!!owner();
  const scope=(uid,id)=>({owner:uid,subject:uid,kind:'delivery',id});
  const jobs=new Map(),flights=new Map();
  let transport=null,timer=0,attempts=0,retryOwner='';
  // A verificação vale para o app. Não regrave seis anexos só para exibir uma espera temporária.
  let verification=null;
  const verificationReason=reason=>reason==='app-check-denied'||reason==='app-check-unavailable';
  const canSend=row=>row.status==='report-queued'||
    (row.reportKind==='w'&&row.status==='report-blocked'&&Number(row.retryPolicy||0)<weeklyRetryPolicy);
  const failureText=reason=>({
    schedule:'A programação semanal precisa ser conferida pelo treinador. O relatório continua salvo neste aparelho.',
    period:'A solicitação original mudou. O relatório continua salvo neste aparelho.',
    duplicate:'Já existe uma entrega diferente para este período. Esta cópia continua salva neste aparelho.',
    permission:'O servidor recusou o envio. O relatório continua salvo neste aparelho.',
    'app-check-denied':'A verificação de segurança foi recusada. O relatório está salvo no aparelho. O app tentará novamente. Se persistir, envie o diagnóstico ao suporte.',
    'app-check-unavailable':'A verificação de segurança está indisponível. O relatório está salvo no aparelho. O app tentará novamente.',
    files:'O aparelho não encontrou a cópia completa das fotos. As respostas salvas foram mantidas.'
  }[reason]||'O envio precisa de conferência. O relatório continua salvo neste aparelho.');

  async function snapshot(uid){
    const store=storage();
    if(!uid||!store)return{available:!uid,rows:[]};
    const result=store.listWithStatus?await store.listWithStatus('delivery'):{available:true,rows:await store.list('delivery')};
    if(owner()!==uid)return{available:false,rows:[]};
    const rows=result.rows.filter(row=>row.source===source&&row.owner===uid);
    if(verification?.uid===uid){
      const index=rows.findIndex(item=>item.id===verification.id&&item.deliveryRevision===verification.revision&&
        item.updatedAt===verification.updatedAt&&canSend(item));
      if(index>=0)rows[index]={...rows[index],reason:verification.reason};
    }
    return{available:result.available,rows};
  }

  async function list(uid=owner()){
    const {available,rows}=await snapshot(uid);
    if(!available&&owner()===uid&&!rows.length)throw Object.assign(new Error('Não foi possível conferir a fila de relatórios.'),{code:'team-bulls/storage-unavailable'});
    return rows;
  }

  let paintId=0,shownUid='';
  function attemptLabel(value){
    if(!Number.isSafeInteger(value)||value<=0||value>Date.now())return '';
    const day=typeof reportDateFromTimestamp==='function'?reportDateFromTimestamp(value):'';
    const time=typeof reportDeliveryTime==='function'?reportDeliveryTime(value):'';
    if(!time)return '';
    return 'Primeira tentativa neste aparelho em '+[day.split('-').reverse().join('/'),time].filter(Boolean).join(' ')+'.';
  }

  function render(uid,{available,rows}){
    if(owner()!==uid)return;
    const host=document.getElementById('student-report-outbox');
    const label=host?.querySelector('p');
    if(!label)return;
    shownUid=uid;
    const pending=rows.filter(canSend).length;
    const waiting=rows.find(row=>canSend(row)&&verificationReason(row.reason))?.reason;
    const blocked=rows.length-pending;
    const reason=rows.find(row=>row.status==='report-blocked'&&!canSend(row))?.reason||
      (rows.some(row=>row.status==='report-incomplete')?'files':'');
    const hidden=available&&!rows.length&&!offlineAccount();
    const message=[
      pending&&(!waiting||pending>1)?`${pending} ${pending===1?'relatório salvo e aguardando envio':'relatórios salvos e aguardando envio'}.`:'',
      waiting?failureText(waiting):'',
      blocked?(reason&&blocked===1?failureText(reason):`${blocked} ${blocked===1?'relatório precisa':'relatórios precisam'} de conferência.`):'',
      rows.length===1?attemptLabel(rows[0].payload?.firstAttemptAtMs??rows[0].payload?.startedAt):'',
      !available?'Ainda não foi possível conferir toda a fila deste aparelho.':'',
      available&&!rows.length&&offlineAccount()?'Sem pendências de envio neste aparelho.':'',
      offlineAccount()?'O histórico volta a aparecer quando a conexão for retomada.':''
    ].filter(Boolean).join(' ');
    // A Central de Saúde observa mudanças neste texto. Preserve o DOM se nada mudou.
    if(label.textContent!==message)label.textContent=message;
    if(host.hidden!==hidden)host.hidden=hidden;
  }

  async function paint(){
    if(!document.getElementById('student-report-outbox'))return;
    const uid=owner(),current=++paintId;
    const result=await snapshot(uid).catch(()=>({available:false,rows:[]}));
    if(current===paintId)render(uid,result);
  }

  function wake(){
    const uid=owner();
    if(verification&&verification.uid!==uid)verification=null;
    if(shownUid&&shownUid!==uid){
      const host=document.getElementById('student-report-outbox');
      if(host){host.hidden=true;const label=host.querySelector('p');if(label)label.textContent='';}
      shownUid='';
    }
    // Reconexão, retorno da aba e carregamento dos módulos podem ocorrer juntos.
    // O mesmo agendamento agrupa a leitura do aviso e da fila, inclusive offline.
    ++paintId;
    clearTimeout(timer);
    if(retryOwner!==uid){attempts=0;retryOwner=uid;}
    const flight=flights.get(uid);
    if(flight)flight.rerun=true;
    timer=setTimeout(()=>{
      timer=0;
      if(online()&&owner()&&!flights.has(owner())&&transport?.active()&&storage())void drain();
      else void paint().catch(()=>{});
    },0);
  }

  function schedule(uid){
    if(owner()!==uid||!online()||!transport?.active())return;
    if(retryOwner!==uid){attempts=0;retryOwner=uid;}
    const delay=Math.min(120000,3000*2**Math.min(attempts++,6));
    clearTimeout(timer);timer=setTimeout(()=>{if(owner()===uid)void drain();},delay);
  }

  function requestBackground(){
    navigator.serviceWorker?.getRegistration?.().then(registration=>registration?.sync?.register(syncTag)).catch(()=>{});
  }

  async function drain(){
    const uid=owner();
    if(!uid||!online()||!transport?.active()||!storage())return false;
    // Uma conexão suspensa da conta anterior não pode prender a fila de outro aluno.
    if(flights.has(uid))return flights.get(uid).promise;
    const flight={rerun:false,promise:null};
    clearTimeout(timer);timer=0;
    let refresh=true;
    const run=async()=>{
      if(owner()!==uid||!transport?.active()||!online())return false;
      const current=++paintId;
      const result=await snapshot(uid);
      if(owner()!==uid)return false;
      // A ausência ou falha do aviso não pode impedir o envio.
      if(current===paintId)try{render(uid,result);}catch{}
      const {available,rows:records}=result;
      const rows=records.filter(canSend).reverse();
      // O resumo serve para exibição. Cada envio ainda exige ler a revisão completa.
      refresh=rows.length>0;
      // Uma consulta de metadados interrompida não significa fila vazia.
      // Envie o que for possível e retome a leitura com intervalo crescente.
      let retry=!available,delivered=false;
      for(const row of rows){
        if(owner()!==uid||!transport.active()||!online())break;
        const target=scope(uid,row.id);
        // Após uma suspensão, o banco principal pode falhar e a reserva conter
        // uma versão mais antiga. Retome apenas este item na próxima tentativa.
        let job;
        try{job=await storage().get(target,{requireRead:true});}
        catch{retry=true;continue;}
        if(owner()!==uid||!transport.active()||!online())break;
        // A lista já viu o trabalho. Uma leitura local interrompida não remove a pendência.
        if(!job||job.owner!==uid||job.id!==row.id||job.source!==source){retry=true;continue;}
        if(!canSend(job))continue;
        try{
          const result=await transport.send(job);
          if(owner()!==uid)break;
          if(result?.state==='retry'&&verificationReason(result.reason)){
            verification={uid,id:job.id,revision:job.deliveryRevision,updatedAt:job.updatedAt,reason:result.reason};
            // A mesma verificação seria exigida em toda a fila. Aguarde o intervalo normal.
            retry=true;
            break;
          }
          verification=null;
          if(result==='confirmed'){
            const removed=await storage().remove(target,{expectedDelivery:job});
            delivered=removed||delivered;
            retry=!removed||retry;
          }else if(result?.state==='blocked'){
            const saved=await storage().put(target,{...job,status:'report-blocked',reason:result.reason,retryPolicy:weeklyRetryPolicy},{expectedDelivery:job});
            if(!saved?.ok||!saved.media)retry=true;
          }else retry=true;
        }catch{retry=true;}
      }
      if(owner()===uid){
        if(retry)schedule(uid);
        else attempts=0;
      }
      return delivered;
    };
    flight.promise=Promise.resolve().then(()=>navigator.locks?.request
      ?navigator.locks.request(source+'-'+uid,{ifAvailable:true},lock=>{if(lock)return run();schedule(uid);return false;})
      :run()).catch(()=>{schedule(uid);return false;}).finally(()=>{
        if(flights.get(uid)!==flight)return;
        flights.delete(uid);
        if(owner()!==uid)return;
        if(flight.rerun)wake();else if(refresh)void paint().catch(()=>{});
      });
    flights.set(uid,flight);
    return flight.promise;
  }

  async function enqueue(uid,kind,reportId,payload,files){
    if(!uid||uid!==owner()||!storage())return 'unavailable';
    const id=kind+':'+reportId,target=scope(uid,id),key=uid+'|'+id;
    if(jobs.has(key))return jobs.get(key);
    const save=async()=>{
      const previous=await storage().get(target,{requireRead:true});
      if(uid!==owner())return 'unavailable';
      if(previous&&canSend(previous))return 'already-queued';
      if(previous?.status==='report-blocked')return 'blocked';
      if(previous?.status==='report-incomplete'){
        const first=previous.payload?.firstAttemptAtMs??previous.payload?.startedAt;
        if(Number.isSafeInteger(first)&&first>0&&first<=Date.now())payload={...payload,firstAttemptAtMs:first};
      }
      const result=await storage().put(target,{source,reportKind:kind,reportId,status:'report-queued',payload,
        files:files.map((blob,index)=>({id:String(index),name:blob.name,blob}))});
      // A gravação local já marca uma cópia sem as fotos como incompleta.
      if(result?.ok&&!result.media)void paint().catch(()=>{});
      return result?.ok&&result.media?'queued':'unavailable';
    };
    const task=(navigator.locks?.request?navigator.locks.request(source+'-save-'+key,save):save()).then(status=>{
      if((status==='queued'||status==='already-queued')&&uid===owner()){requestBackground();wake();}
      return status;
    }).finally(()=>jobs.delete(key));
    jobs.set(key,task);
    return task;
  }

  async function retry(id){
    const uid=owner();
    if(!uid||!transport?.active()||!storage())return false;
    const target=scope(uid,id);
    const resume=async()=>{
      let job;
      try{job=await storage().get(target,{requireRead:true});}
      catch{wake();return false;}
      if(owner()!==uid||job?.source!==source||job.status==='report-incomplete')return false;
      if(job.status==='report-blocked'){
        const result=await storage().put(target,{...job,status:'report-queued',reason:''},{expectedDelivery:job});
        if(!result?.ok||!result.media)return false;
      }
      wake();return true;
    };
    return navigator.locks?.request?navigator.locks.request(source+'-save-'+uid+'|'+id,resume):resume();
  }

  function connect(adapter){transport=adapter;wake();}
  if(typeof openMyQuestionnaires==='function'){
    const base=openMyQuestionnaires;
    openMyQuestionnaires=function(){
      if(!offlineAccount())return base.apply(this,arguments);
      for(const id of ['my-weekly-checkin-list','my-quest-list'])document.getElementById(id)?.replaceChildren();
      const empty=document.getElementById('my-quest-empty');
      if(empty)empty.style.display='none';
      showScreen('screen-my-quest');
      wake();
    };
    openMyQuestionnaires.__tbBase=base;
  }
  window.addEventListener('online',()=>{attempts=0;wake();});
  window.addEventListener('pageshow',wake);
  document.addEventListener('visibilitychange',wake);
  navigator.connection?.addEventListener?.('change',wake);
  for(const event of ['team-bulls-student-runtime-ready','team-bulls-intelligence-ready','team-bulls-runtime-state'])window.addEventListener(event,wake);
  navigator.serviceWorker?.addEventListener?.('message',event=>{if(event.data?.type==='TEAM_BULLS_REPORT_OUTBOX_WAKE')wake();});
  window.TeamBullsReportOutbox=Object.freeze({version,connect,enqueue,list,retry,drain,wake,failureText,attemptLabel});
})();
