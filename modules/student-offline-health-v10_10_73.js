/* Indícios de acesso offline e métricas agregadas neste aparelho. */
'use strict';
(()=>{
  if(window.TeamBullsStudentOfflineHealth)return;
  const METRICS_KEY='team-bulls-app-health-v1';
  const MAX_BUILDS=4,MAX_COUNT=10000,MAX_OPENING_MS=120000;
  const failureTypes=new Set(['startup','modules','runtime']);
  const seenFailures=new Set();
  const buildNumber=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):0;
  const natural=(value,max)=>(Number.isFinite(value)&&value>0?Math.min(max,Math.round(value)):0);
  const list=value=>Array.isArray(value)?value:[];
  const currentBuild=buildNumber(window.TeamBullsUpdater?.build)||buildNumber(document.querySelector('meta[name="team-bulls-build"]')?.content);
  function read(key){try{return localStorage.getItem(key);}catch(error){return null;}}
  function parse(raw){try{return JSON.parse(raw);}catch(error){return null;}}

  let metrics=[],sessionOnly=false,openingRecorded=false,cache=null;
  // Apenas totais e contagens por revisão, sem horários, toques, usuários ou conteúdo.
  const timings={login:'Login até a tela inicial',resume:'Retomada visual',action:'Resposta visual da primeira ação'};
  function totals(row={}){
    const result={};
    for(const key of Object.keys(timings)){
      const count=natural(row[key+'Count'],MAX_COUNT);
      result[key+'Count']=count;
      result[key+'Ms']=natural(row[key+'Ms'],count*MAX_OPENING_MS);
    }
    return result;
  }
  function readMetrics(){
    if(sessionOnly)return metrics;
    return list(parse(read(METRICS_KEY)))
      .filter(row=>buildNumber(row?.build)).slice(0,MAX_BUILDS).map(row=>({
        build:buildNumber(row.build),openings:natural(row.openings,MAX_COUNT),totalMs:natural(row.totalMs,MAX_COUNT*MAX_OPENING_MS),
        startup:natural(row.startup,MAX_COUNT),modules:natural(row.modules,MAX_COUNT),runtime:natural(row.runtime,MAX_COUNT),...totals(row)
      }));
  }
  function saveMeasurement(update){
    if(!currentBuild)return;
    const rows=readMetrics();
    const row=rows.find(item=>item.build===currentBuild)||{build:currentBuild,openings:0,totalMs:0,startup:0,modules:0,runtime:0,...totals()};
    update(row);
    metrics=[row,...rows.filter(item=>item.build!==currentBuild)].slice(0,MAX_BUILDS);
    try{localStorage.setItem(METRICS_KEY,JSON.stringify(metrics));sessionOnly=false;}catch(error){sessionOnly=true;}
    if(isActive('screen-settings'))renderMetrics();
  }
  function recordFailure(kind){
    if(!failureTypes.has(kind)||seenFailures.has(kind))return;
    seenFailures.add(kind);
    saveMeasurement(row=>{row[kind]=Math.min(MAX_COUNT,row[kind]+1);});
  }
  function recordOpening(){
    if(openingRecorded||!['screen-auth','screen-home','screen-trainer'].some(isActive))return;
    openingRecorded=true;
    const duration=natural(window.performance?.now(),MAX_OPENING_MS);
    if(!duration)return;
    saveMeasurement(row=>{
      if(row.openings>=MAX_COUNT)return;
      row.openings++;
      row.totalMs+=duration;
    });
  }
  let visibility=0,hidden=document.hidden,loginStart=null,firstAction=true;
  const home=()=>isActive('screen-home')||isActive('screen-trainer');
  const now=()=>window.performance?.now?.();
  function measureFrame(key,start){
    if(hidden||!Number.isFinite(start)||!window.requestAnimationFrame)return;
    const epoch=visibility;
    // Dois quadros aproximam a primeira pintura. Isto não confirma uma gravação na nuvem.
    window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
      if(epoch!==visibility||document.hidden||(key==='login'&&!home()))return;
      const elapsed=Math.round(now()-start);
      if(!(elapsed>0&&elapsed<=MAX_OPENING_MS))return;
      saveMeasurement(row=>{
        if(row[key+'Count']>=MAX_COUNT)return;
        row[key+'Count']++;
        row[key+'Ms']+=elapsed;
      });
    }));
  }
  document.addEventListener('click',event=>{
    if(hidden||!event.isTrusted)return;
    if(isActive('screen-auth')){
      if(event.target?.closest?.('#btn-login'))loginStart=now();
      return;
    }
    if(!firstAction||!home()||!event.target?.closest?.('button:not(:disabled),a[href],[role="button"]'))return;
    firstAction=false;
    measureFrame('action',now());
  },true);
  function metricLines(){
    return readMetrics().map(row=>{
      const open=row.openings?`Aberturas: ${row.openings} · média de ${(row.totalMs/row.openings/1000).toFixed(2).replace('.',',')} s`:'Aberturas ainda sem medição';
      const values=Object.entries(timings).filter(([key])=>row[key+'Count']).map(([key,label])=>
        label+': '+Math.round(row[key+'Ms']/row[key+'Count'])+' ms em média ('+row[key+'Count']+')');
      return [`Revisão ${row.build} · ${open} · Falhas de início: ${row.startup}, de módulos: ${row.modules}, erros inesperados: ${row.runtime}`,...values].join(' · ');
    });
  }
  function renderMetrics(){
    const host=document.getElementById('tb-copy-diagnostics');
    if(!host)return;
    const lines=metricLines();
    let section=document.getElementById('tb-local-app-health');
    if(!lines.length){if(section)section.hidden=true;return;}
    if(!section){
      section=document.createElement('details');section.id='tb-local-app-health';section.className='pdf-note';
      const title=document.createElement('summary');title.textContent='Desempenho neste aparelho';section.append(title,document.createElement('ul'));
      host.before(section);
    }
    const rows=lines.map(line=>{const row=document.createElement('li');row.textContent=line;return row;});
    section.querySelector('ul').replaceChildren(...rows);section.hidden=false;
  }

  function studentUid(){
    if(typeof CURRENT_USER!=='undefined'&&CURRENT_USER?.role==='student')return String(CURRENT_USER.uid||'');
    return typeof ACCESS_MODE!=='undefined'&&ACCESS_MODE==='local-inactive'?String(INACTIVE_UID||''):'';
  }
  function activeTraining(owned){
    const id=activeWorkoutId(owned);
    const workout=owned.find(item=>String(item.id||'')===id);
    return list(workout?.exercises).some(exercise=>typeof exercise?.name==='string'&&!!exercise.name.trim());
  }
  function hasMeals(diet){
    const plans=list(diet?.plans).filter(plan=>plan&&typeof plan==='object');
    const active=plans.find(plan=>plan.isActive===true)||plans[0]||diet;
    const variants=list(active?.variants);
    const meals=variants.length?variants.flatMap(variant=>list(variant?.meals)):list(active?.meals);
    return meals.some(meal=>typeof meal?.items==='string'&&!!meal.items.trim());
  }
  function readReadyStatus(){
    const uid=studentUid();
    if(!uid||typeof localKeyFor!=='function'||typeof activeWorkoutId!=='function'){cache=null;return null;}
    const local=read(localKeyFor(uid)),cloud=read('teamms_cloud_'+uid);
    if(cache?.uid===uid&&cache.local===local&&cache.cloud===cloud)return cache.result;
    const own=item=>item&&typeof item==='object'&&(!item.userId||item.userId===uid);
    const db=parse(local);
    const mirror=list(db?.workouts).filter(own);
    const workouts=mirror.length?mirror:list(parse(cloud)).filter(own);
    const result=Object.freeze({training:activeTraining(workouts),diet:hasMeals(db?.mealPlan)});
    cache={uid,local,cloud,result};
    return result;
  }
  function refreshReadyStatus(){
    if(!isActive('screen-home'))return;
    const anchor=document.getElementById('home-daily-summary'),ready=readReadyStatus();
    let panel=document.getElementById('tb-offline-readiness');
    if(!anchor||!ready){if(panel)panel.hidden=true;return;}
    if(!panel){
      panel=document.createElement('section');panel.id='tb-offline-readiness';panel.className='home-daily-summary';
      panel.setAttribute('aria-label','Acesso offline');
      const heading=document.createElement('strong');heading.textContent='Acesso offline';
      const status=document.createElement('p');status.setAttribute('role','status');
      panel.append(heading,status);anchor.after(panel);
    }
    panel.hidden=false;
    panel.querySelector('strong').textContent=navigator.onLine===false?'Acesso offline · Sem internet':'Acesso offline';
    const description=key=>(ready[key]?'cópia disponível':'sem cópia disponível');
    const status=panel.querySelector('p'),line=`Treino: ${description('training')} · Dieta: ${description('diet')}`;
    if(status.textContent!==line)status.textContent=line;
  }
  function isActive(id){return document.getElementById(id)?.classList.contains('active')===true;}
  function activateScreen(){
    if(loginStart!=null&&home()){measureFrame('login',loginStart);loginStart=null;}
    recordOpening();refreshReadyStatus();if(isActive('screen-settings'))renderMetrics();
  }

  const style=document.createElement('style');
  style.textContent='#tb-offline-readiness{max-width:980px;width:calc(100% - 28px);margin:0 auto 16px;padding:10px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text)}#tb-offline-readiness strong{font-size:1rem}#tb-offline-readiness p{margin:3px 0 0;color:var(--text-dim);font-size:.875rem;line-height:1.45}html[data-theme="light"] #tb-offline-readiness{background:var(--tb-light-panel)}#tb-local-app-health summary{cursor:pointer}#tb-local-app-health ul{margin:8px 0;padding-left:20px}';
  document.head.append(style);
  const observer=new MutationObserver(activateScreen);
  for(const id of ['screen-auth','screen-home','screen-trainer','screen-settings']){
    const screen=document.getElementById(id);
    if(screen)observer.observe(screen,{attributes:true,attributeFilter:['class']});
  }
  window.addEventListener('pageshow',activateScreen);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){visibility++;hidden=true;loginStart=null;return;}
    if(hidden){hidden=false;measureFrame('resume',now());}
    activateScreen();
  });
  window.addEventListener('online',refreshReadyStatus);
  window.addEventListener('offline',refreshReadyStatus);
  window.addEventListener('storage',event=>{
    const uid=studentUid();
    if(uid&&typeof localKeyFor==='function'&&(event.key===null||event.key===localKeyFor(uid)||event.key==='teamms_cloud_'+uid))refreshReadyStatus();
    if(isActive('screen-settings')&&(event.key===null||event.key===METRICS_KEY))renderMetrics();
  });
  window.addEventListener('team-bulls-runtime-state',event=>{if(list(event.detail?.failed).length)recordFailure('modules');});
  window.addEventListener('error',()=>recordFailure('runtime'));
  window.addEventListener('unhandledrejection',()=>recordFailure('runtime'));
  window.TeamBullsStudentOfflineHealth=Object.freeze({readReadyStatus,refreshReadyStatus,recordFailure,metricLines});
  activateScreen();
})();
