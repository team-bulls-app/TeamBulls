/* Fila local de relatórios já autorizados pelo aluno. */
'use strict';
(()=>{
  if(window.TeamBullsReportOutbox)return;
  const version='10.10.76-reportoutbox3';
  const source='report-outbox',syncTag='team-bulls-report-outbox';
  const weeklyRetryPolicy=2;
  const storage=()=>window.TeamBullsWorkflowStorage;
  const owner=()=>CURRENT_USER?.role==='student'?String(CURRENT_USER.uid||''):'';
  const online=()=>navigator.onLine!==false;
  const offlineAccount=()=>typeof ACCESS_MODE!=='undefined'&&ACCESS_MODE==='offline-registered'&&!!owner();
  const scope=(uid,id)=>({owner:uid,subject:uid,kind:'delivery',id});
  const jobs=new Map();
  let transport=null,timer=0,flight=null,attempts=0,rerun=false;
  const canSend=row=>row.status==='report-queued'||
    (row.reportKind==='w'&&row.status==='report-blocked'&&Number(row.retryPolicy||0)<weeklyRetryPolicy);
  const failureText=reason=>({
    schedule:'A programação semanal precisa ser conferida pelo treinador. O relatório continua salvo neste aparelho.',
    period:'A solicitação original mudou. O relatório continua salvo neste aparelho.',
    duplicate:'Já existe uma entrega diferente para este período. Esta cópia continua salva neste aparelho.',
    permission:'O servidor recusou o envio. O relatório continua salvo neste aparelho.',
    files:'O aparelho não encontrou a cópia completa das fotos. As respostas salvas foram mantidas.'
  }[reason]||'O envio precisa de conferência. O relatório continua salvo neste aparelho.');

  async function list(uid=owner()){
    if(!uid)return[];
    const records=await storage()?.list('delivery')||[];
    return owner()===uid?records.filter(row=>row.source===source&&row.owner===uid):[];
  }

  async function paint(){
    const host=document.getElementById('student-report-outbox');
    if(!host)return;
    const uid=owner(),rows=await list(uid);
    if(owner()!==uid)return;
    const pending=rows.filter(canSend).length;
    const blocked=rows.length-pending;
    const reason=rows.find(row=>row.status==='report-blocked'&&!canSend(row))?.reason;
    host.hidden=!rows.length&&!offlineAccount();
    host.querySelector('p').textContent=[
      pending?`${pending} ${pending===1?'relatório salvo e aguardando envio':'relatórios salvos e aguardando envio'}.`:'',
      blocked?(reason&&blocked===1?failureText(reason):`${blocked} ${blocked===1?'relatório precisa':'relatórios precisam'} de conferência.`):'',
      !rows.length&&offlineAccount()?'Sem pendências de envio neste aparelho.':'',
      offlineAccount()?'O histórico volta a aparecer quando a conexão for retomada.':''
    ].filter(Boolean).join(' ');
  }

  function wake(){
    clearTimeout(timer);timer=0;
    if(online()&&owner()&&transport?.active()){
      if(flight)rerun=true;
      else timer=setTimeout(()=>void drain(),0);
    }
    void paint().catch(()=>{});
  }

  function schedule(){
    if(!online()||!transport?.active())return;
    const delay=Math.min(120000,3000*2**Math.min(attempts++,6));
    clearTimeout(timer);timer=setTimeout(()=>void drain(),delay);
  }

  function requestBackground(){
    navigator.serviceWorker?.getRegistration?.().then(registration=>registration?.sync?.register(syncTag)).catch(()=>{});
  }

  async function drain(){
    const uid=owner();
    if(!uid||!online()||!transport?.active()||!storage())return false;
    if(flight)return flight;
    const run=async()=>{
      const rows=(await list(uid)).filter(canSend).reverse();
      if(!rows.length){attempts=0;return false;}
      let retry=false,delivered=false;
      for(const row of rows){
        if(owner()!==uid||!transport.active()||!online())break;
        const target=scope(uid,row.id);
        const job=await storage().get(target);
        if(owner()!==uid||!transport.active()||!online())break;
        // A lista já viu o trabalho. Uma leitura local interrompida não remove a pendência.
        if(!job){retry=true;continue;}
        if(!canSend(job))continue;
        try{
          const result=await transport.send(job);
          if(owner()!==uid)break;
          if(result==='confirmed'){
            const removed=await storage().remove(target);
            delivered=removed||delivered;
            retry=!removed||retry;
          }else if(result?.state==='blocked'){
            const saved=await storage().put(target,{...job,status:'report-blocked',reason:result.reason,retryPolicy:weeklyRetryPolicy});
            if(!saved?.ok||!saved.media)retry=true;
          }else retry=true;
        }catch{retry=true;}
      }
      if(retry&&owner()===uid)schedule();
      else attempts=0;
      return delivered;
    };
    const task=(navigator.locks?.request
      ?navigator.locks.request(source+'-'+uid,{ifAvailable:true},lock=>{if(lock)return run();schedule();return false;})
      :run()).catch(()=>{if(owner()===uid)schedule();return false;}).finally(()=>{
        if(flight===task)flight=null;
        const repeat=rerun||owner()&&owner()!==uid;
        rerun=false;
        if(repeat)wake();else void paint().catch(()=>{});
      });
    flight=task;
    return task;
  }

  async function enqueue(uid,kind,reportId,payload,files){
    if(!uid||uid!==owner()||!storage())return 'unavailable';
    const id=kind+':'+reportId,target=scope(uid,id),key=uid+'|'+id;
    if(jobs.has(key))return jobs.get(key);
    const save=async()=>{
      const previous=await storage().get(target);
      if(uid!==owner())return 'unavailable';
      if(previous&&canSend(previous))return 'already-queued';
      if(previous?.status==='report-blocked')return 'blocked';
      const result=await storage().put(target,{source,reportKind:kind,reportId,status:'report-queued',payload,
        files:files.map((blob,index)=>({id:String(index),name:blob.name,blob}))});
      if(result?.ok&&!result.media){
        // O fallback textual não autoriza um envio automático sem as fotos.
        const partial=await storage().get(target);
        if(partial)await storage().put(target,{...partial,status:'report-incomplete'});
      }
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
      const job=await storage().get(target);
      if(owner()!==uid||job?.source!==source||job.status==='report-incomplete')return false;
      if(job.status==='report-blocked'){
        const result=await storage().put(target,{...job,status:'report-queued',reason:''});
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
  window.TeamBullsReportOutbox=Object.freeze({version,connect,enqueue,list,retry,drain,wake,failureText});
})();
