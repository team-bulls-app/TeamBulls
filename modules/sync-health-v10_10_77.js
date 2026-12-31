/* O aparelho publica apenas contadores. O painel lê dados recentes dos alunos do treinador. */
(()=>{
  'use strict';
  if(window.TeamBullsSyncHealth)return;
  const version='10.10.77-health4',screenId='screen-trainer-sync-health',entryId='trainer-sync-health-entry';
  const day=86400000,retention=30*day,deviceLimit=12;
  const queues=[
    ['reports','Relatórios'],['drafts','Backup de rascunhos'],['sets','Séries'],
    ['workouts','Conclusões de treino'],['foods','Escolhas de alimentos'],['meals','Refeições livres']
  ];
  const devices=uid=>db.collection('users').doc(uid).collection('syncHealth');
  const count=value=>Number.isSafeInteger(value)&&value>=0?Math.min(99999,value):-1;
  const millis=value=>value?.toMillis?.()||0;
  function session(role){
    try{
      if(MODE!=='cloud'||!db||!CURRENT_USER?.uid||CURRENT_USER.role!==role||
        auth?.currentUser?.uid!==CURRENT_USER.uid||CURRENT_USER.status&&CURRENT_USER.status!=='active')return null;
      const uid=CURRENT_USER.uid,revision=typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0;
      return {uid,key:role+':'+uid+':'+revision};
    }catch{return null;}
  }
  function bounded(task,ms){
    let timer;
    return Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),ms);})])
      .finally(()=>clearTimeout(timer));
  }
  function deviceId(uid){
    const key='tb_health_device_v1_'+uid;
    let id=localStorage.getItem(key);
    if(!/^[0-9a-f]{32}$/.test(id||'')){
      id=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
      localStorage.setItem(key,id);
    }
    return id;
  }
  async function reportStats(uid){
    const storage=window.TeamBullsWorkflowStorage;
    if(storage?.owner?.()!==uid)return;
    const {available,rows}=await storage.listWithStatus();
    if(storage.owner()!==uid||!available||!Array.isArray(rows))return;
    // O recibo e a fila de envio podem descrever a mesma entrega. A fila é o estado mais atual.
    const items=new Map();
    for(const row of rows){
      if(row.owner!==uid||row.source!=='report'||row.kind!=='receipt'||row.status==='confirmed')continue;
      items.set(row.id.replace(/^report:/,''),row.status==='retry-available');
    }
    for(const row of rows){
      if(row.owner!==uid||row.source!=='report-outbox'||row.kind!=='delivery'||row.status==='confirmed')continue;
      items.set(row.id,row.status==='report-blocked'||row.status==='report-incomplete');
    }
    return {pending:items.size,failed:[...items.values()].filter(Boolean).length};
  }
  async function missingMealPhotos(scope,keys){
    const database=await openMediaDb();
    if(!database||session('student')?.key!==scope.key)return null;
    // getKey verifica a existência do anexo sem carregar a foto.
    return new Promise(resolve=>{
      const tx=database.transaction(MEDIA_STORE,'readonly'),store=tx.objectStore(MEDIA_STORE);
      let missing=0;
      tx.onabort=tx.onerror=()=>resolve(null);
      tx.oncomplete=()=>resolve(missing);
      for(const key of keys){
        const request=store.getKey(key);
        request.onsuccess=()=>{if(request.result===undefined)missing++;};
      }
    });
  }
  async function freeMealStats(scope){
    if(typeof localFreeMealDbFor!=='function')return;
    const logs=localFreeMealDbFor(scope.uid)?.freeMealLogs||[];
    const pending=logs.filter(item=>item?.pendingSync===true&&item.userId===scope.uid);
    const keys=[];
    let failed=0;
    for(const item of pending){
      if(typeof safePhotoDataUrl==='function'?safePhotoDataUrl(item.dataUrl):item.dataUrl)continue;
      if(item.id&&item.photoKey==='freeMeal/'+scope.uid+'/'+item.id)keys.push(item.photoKey);
      else failed++;
    }
    const missing=keys.length?await bounded(()=>missingMealPhotos(scope,keys),5500).catch(()=>null):0;
    return {available:true,pending:pending.length,failed:missing===null?-1:failed+missing};
  }
  async function collect(scope){
    const [reports,drafts,setsReady,workoutsReady,meals]=await Promise.all([
      bounded(()=>reportStats(scope.uid),5500).catch(()=>null),
      bounded(()=>window.TeamBullsCloudDrafts?.summary?.(),5500).catch(()=>null),
      bounded(async()=>await window.TeamBullsSessionPerformance?.ready?.(scope.uid)!==false,5500).catch(()=>false),
      bounded(async()=>await window.TeamBullsWorkoutCompletion?.ready?.(scope.uid)!==false,5500).catch(()=>false),
      freeMealStats(scope).catch(()=>null)
    ]);
    if(session('student')?.key!==scope.key)return null;
    const stats=window.TeamBullsSupportDiagnostics?.syncStats?.()||{};
    const groups={reports,drafts,sets:setsReady&&stats.sessions,workouts:workoutsReady&&stats.workouts,foods:stats.foods,
      meals:meals===undefined?stats.freeMeals:meals};
    const counters={};
    for(const [name] of queues){
      const group=groups[name];
      const available=group?.available??(name==='reports'||name==='drafts');
      const data=available?group:null;
      counters[name+'Pending']=count(data?.pending);
      counters[name+'Failed']=count(data?.failed);
    }
    return counters;
  }
  async function prune(scope,id){
    const key='tb_health_cleaned_v1_'+scope.uid,now=Date.now(),cutoff=now-retention;
    if(now-Number(localStorage.getItem(key))<day||typeof db.runTransaction!=='function')return;
    const old=await devices(scope.uid).where('updatedAt','<',new Date(cutoff)).limit(8).get({source:'server'});
    for(const item of old.docs){
      if(session('student')?.key!==scope.key)return;
      if(item.id===id)continue;
      await db.runTransaction(async tx=>{
        const current=await tx.get(item.ref),at=millis(current.data()?.updatedAt);
        if(at&&at<cutoff&&session('student')?.key===scope.key)tx.delete(item.ref);
      });
    }
    localStorage.setItem(key,String(now));
  }
  let timer=0,followUp=0,flight=null,recheck=false,lastRead=0;
  function schedule(delay=1600){
    if(!session('student')||navigator.onLine===false)return;
    clearTimeout(timer);
    timer=setTimeout(publish,Math.max(delay,lastRead+5000-Date.now()));
  }
  async function publish(){
    const scope=session('student');
    if(!scope||navigator.onLine===false)return false;
    if(flight?.key===scope.key){recheck=true;return flight.task;}
    lastRead=Date.now();
    const task=(async()=>{
      const id=deviceId(scope.uid),key='tb_health_ack_v1_'+id;
      const data=await collect(scope);
      if(!data||session('student')?.key!==scope.key||navigator.onLine===false)return false;
      // Só memoriza um envio após a confirmação do servidor. Não grava conteúdos de filas no registro.
      const signature=Object.values(data).join(',');
      const [when,previous]=String(localStorage.getItem(key)||'').split('|');
      const age=Date.now()-Number(when);
      if(signature!==previous||age<0||age>=day/4){
        await devices(scope.uid).doc(id).set({...data,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
        if(session('student')?.key!==scope.key)return false;
        localStorage.setItem(key,Date.now()+'|'+signature);
        void prune(scope,id).catch(()=>{});
      }
      // Retoma a leitura depois de uma tentativa de envio feita pelos módulos do aluno.
      if(Object.values(data).some(value=>value>0))schedule(60000);
      return true;
    })().catch(()=>{if(session('student')?.key===scope.key)schedule(120000);return false;});
    flight={key:scope.key,task};
    try{return await task;}finally{
      if(flight?.task===task){
        flight=null;
        if(recheck){recheck=false;schedule();}
      }
    }
  }

  // Leitura do treinador. Nunca usa o cache local como confirmação recente do servidor.
  const heading=['Com falha','Pendentes','Sem leitura recente','Dados parciais','Em dia'];
  const dateFormat=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const node=(tag,cls,text)=>{
    const element=document.createElement(tag);
    if(cls)element.className=cls;
    if(text!==undefined)element.textContent=text;
    return element;
  };
  let screen,owner='',generation=0,rows=[],filter=-1,checkedAt=0;
  const find=selector=>screen.querySelector(selector);
  const current=token=>token===generation&&screen?.classList.contains('active')&&session('trainer')?.key===owner;
  function clear(){
    generation++;owner='';rows=[];filter=-1;checkedAt=0;
    if(!screen)return;
    find('.sh-refresh').disabled=false;
    find('input').value='';
    find('.sh-area').value='';
    for(const selector of ['.sh-stats','.sh-list','.sh-status'])find(selector).replaceChildren();
  }
  function parseDevice(doc,now){
    const data=doc.data(),at=millis(data.updatedAt);
    if(!at||at<now-retention)return null;
    const values=queues.map(([key,label])=>({key,label,pending:count(data[key+'Pending']),failed:count(data[key+'Failed'])}));
    const stale=now-at>day||at>now+300000;
    return {at,values,stale};
  }
  function result(student,list,failedRead=false){
    const now=Date.now(),devices=list.slice(0,deviceLimit).map(doc=>parseDevice(doc,now)).filter(Boolean);
    const fresh=devices.filter(device=>!device.stale),values=fresh.flatMap(device=>device.values);
    const limited=list.length>deviceLimit;
    const total=key=>values.reduce((sum,value)=>sum+Math.max(0,value[key]),0);
    const failed=total('failed'),pending=total('pending');
    const partial=limited||devices.length!==fresh.length||values.some(value=>value.pending<0||value.failed<0);
    const state=failed?0:pending?1:!fresh.length?2:partial?3:4;
    const areas=queues.filter(([key])=>values.some(value=>value.key===key&&(value.failed>0||value.pending>0)));
    return {...student,devices,state,failed,pending,partial,failedRead,limited,areas,search:normalize(student.name)};
  }
  function detail(device,index){
    const section=node('section','sh-device');
    section.append(node('h3','',`Aparelho ${index+1} · ${dateFormat.format(device.at)}${device.stale?' · leitura antiga':''}`));
    const table=node('table'),head=table.createTHead().insertRow(),body=table.createTBody();
    for(const label of ['Fila','Pendentes','Falhas'])head.append(node('th','',label));
    for(const value of device.values){
      const tr=body.insertRow();
      tr.append(node('th','',value.label));
      for(const number of [value.pending,value.failed])tr.append(node('td',number>0?'sh-alert':'',number<0?'—':String(number)));
    }
    section.append(table);
    return section;
  }
  function studentCard(row){
    const card=node('details','sh-student'),summary=node('summary'),identity=node('div','sh-identity');
    const latest=row.devices[0]?.at;
    const stamp=row.failedRead?'Consulta indisponível':!latest?'Sem registro nos últimos 30 dias':
      dateFormat.format(latest)+' · '+row.devices.length+(row.devices.length===1?' aparelho':' aparelhos');
    identity.append(node('strong','',row.name),node('small','',stamp));
    const label=row.failedRead?'Erro de leitura':!latest?'Sem dados':row.state===2?'Desatualizado':heading[row.state];
    summary.append(identity,node('span','sh-badge sh-state-'+row.state,label));
    const totals=[];
    if(row.pending)totals.push('Pendentes '+row.pending);
    if(row.failed)totals.push('Falhas '+row.failed);
    if(row.partial&&row.state<2)totals.push('Leitura parcial');
    if(totals.length)identity.append(node('small','sh-alert',totals.join(' · ')));
    if(row.areas.length)identity.append(node('small','',row.areas.map(([,label])=>label).join(' · ')));
    card.append(summary);
    card.addEventListener('toggle',()=>{
      if(!card.open||card.childElementCount>1||!current(generation))return;
      if(!latest)card.append(node('p','',row.failedRead?'Tente atualizar a central novamente.':'Aguardando o aluno abrir o app atualizado com conexão.'));
      if(row.limited)card.append(node('p','','Exibindo os 12 registros de aparelho mais recentes.'));
      row.devices.forEach((device,i)=>card.append(detail(device,i)));
    });
    return card;
  }
  function render(){
    if(!current(generation))return;
    const search=normalize(find('input').value),stats=find('.sh-stats'),list=find('.sh-list');
    const area=find('.sh-area').value,token=generation;
    const subset=area?rows.filter(row=>row.areas.some(([key])=>area===key)):rows;
    stats.replaceChildren();
    ['Todos',...heading].forEach((label,index)=>{
      const key=index-1,amount=key<0?subset.length:subset.filter(item=>item.state===key).length;
      const button=node('button','sh-state-'+key);
      button.type='button';button.setAttribute('aria-pressed',String(key===filter));
      button.append(node('b','',String(amount)),node('span','',label));
      button.addEventListener('click',()=>{filter=key;render();stats.children[index].focus();});
      stats.append(button);
    });
    const matches=subset.filter(row=>(filter===-1||row.state===filter)&&row.search.includes(search));
    list.replaceChildren();
    let shown=0;
    const more=node('button','btn-ghost sh-more');
    more.type='button';
    function appendPage(){
      if(!current(token))return;
      const cards=matches.slice(shown,shown+40).map(studentCard);
      shown+=cards.length;
      more.remove();
      list.append(...cards);
      if(shown<matches.length){
        more.textContent='Mostrar mais · '+shown+' de '+matches.length;
        list.append(more);
      }
      if(shown>40)cards[0]?.querySelector('summary')?.focus({preventScroll:true});
    }
    more.addEventListener('click',appendPage);
    appendPage();
    if(!matches.length)list.append(node('p','sh-empty',rows.length?'Nenhum aluno neste filtro.':'Nenhum aluno ativo encontrado.'));
  }
  async function refresh(){
    const scope=session('trainer');
    if(!scope||!screen?.classList.contains('active'))return false;
    if(owner!==scope.key)clear();
    owner=scope.key;
    const token=++generation,status=find('.sh-status'),button=find('.sh-refresh');
    button.disabled=true;
    rows=[];find('.sh-list').replaceChildren();find('.sh-stats').replaceChildren();
    status.textContent='Consultando alunos ativos…';
    const read=async query=>{
      const data=await bounded(()=>query.get({source:'server'}),10000);
      const unconfirmed=snap=>snap?.metadata?.fromCache||snap?.metadata?.hasPendingWrites;
      if(!Array.isArray(data?.docs)||unconfirmed(data)||data.docs.some(unconfirmed))throw new Error('Consulta não confirmada.');
      return data;
    };
    try{
      if(navigator.onLine===false)throw new Error('offline');
      const users=await read(db.collection('users').where('trainerId','==',scope.uid).where('role','==','student'));
      if(!current(token))return false;
      const students=[];
      for(const doc of users.docs){
        const data=doc.data();
        if(data.trainerId===scope.uid&&data.role==='student'&&data.status==='active'){
          students.push({uid:doc.id,name:String(data.name||data.registeredName||'Aluno')});
        }
      }
      let index=0;
      async function worker(){
        while(current(token)&&index<students.length){
          const student=students[index++];
          let row;
          try{
            const snapshot=await read(devices(student.uid).orderBy('updatedAt','desc').limit(deviceLimit+1));
            row=result(student,snapshot.docs);
          }catch(error){
            if(['permission-denied','unauthenticated'].includes(error?.code))throw error;
            row=result(student,[],true);
          }
          if(!current(token))return;
          rows.push(row);
          status.textContent=`Consultando alunos · ${rows.length} de ${students.length}`;
        }
      }
      await Promise.all(Array.from({length:Math.min(students.length,5)},worker));
      if(!current(token))return false;
      rows.sort((a,b)=>a.state-b.state||a.name.localeCompare(b.name,'pt-BR'));
      const errors=rows.filter(row=>row.failedRead).length;
      checkedAt=Date.now();
      status.textContent='Consulta em '+dateFormat.format(new Date())+' · Brasília'+(errors?' · Consultas indisponíveis '+errors:'');
      render();
      return true;
    }catch(error){
      if(current(token)){
        const denied=['permission-denied','unauthenticated'].includes(error?.code);
        clear();button.disabled=false;
        status.textContent=denied?'Acesso alterado. Atualize para conferir a carteira.':'Não foi possível consultar a nuvem. Verifique sua conexão e tente atualizar.';
      }
      return false;
    }finally{
      if(current(token))button.disabled=false;
      else if(token===generation&&owner!==session('trainer')?.key)clear();
    }
  }
  function open(){
    if(!session('trainer')||typeof showScreen!=='function')return false;
    if(!screen){
      screen=node('div','screen');screen.id=screenId;
      screen.innerHTML=`
        <div class="header"><button type="button" class="btn-icon" aria-label="Voltar para alunos">←</button>
          <div class="header-title">SAÚDE DO APP</div><button type="button" class="btn-ghost sh-refresh">Atualizar</button></div>
        <main class="content"><div class="sh-body">
          <h1>Sincronização dos alunos</h1>
          <p>O aparelho informa as filas ao abrir o app ou recuperar a conexão. Leituras com mais de 24 horas ficam fora das contagens.</p>
          <div class="sh-status" role="status"></div><div class="sh-stats" aria-label="Filtrar alunos por situação"></div>
          <input type="search" maxlength="100" autocomplete="off" aria-label="Buscar aluno" placeholder="Buscar aluno">
          <select class="sh-area form-input" aria-label="Pendências e falhas por área"><option value="">Todas as áreas</option></select>
          <p>Abra um aluno para ver as filas por aparelho. Uma falha também pode contar como pendência. O traço indica dado indisponível.</p>
          <div class="sh-list"></div>
        </div></main>`;
      document.getElementById('app').append(screen);
      const area=find('.sh-area');
      for(const [key,label] of queues)area.append(new Option(label+' com pendência ou falha',key));
      area.addEventListener('change',()=>{filter=-1;if(!find('.sh-refresh').disabled)render();});
      find('.btn-icon').addEventListener('click',()=>{if(session('trainer'))goTrainer();});
      find('.sh-refresh').addEventListener('click',refresh);
      find('input').addEventListener('input',()=>{if(!find('.sh-refresh').disabled)render();});
      new MutationObserver(()=>{if(!screen.classList.contains('active'))clear();}).observe(screen,{attributes:true,attributeFilter:['class']});
    }
    if(showScreen(screenId)===false)return false;
    return refresh();
  }
  function install(){
    const trainer=session('trainer');
    if(owner&&trainer?.key!==owner)clear();
    const tabs=document.getElementById('tb-trainer-home-tabs'),entry=document.getElementById(entryId);
    if(!trainer){entry?.remove();tabs?.classList.remove('tb-sync-tabs');return;}
    if(!tabs||entry)return;
    if(!document.getElementById('tb-sync-style')){
      const style=node('style');style.id='tb-sync-style';
      style.textContent=`
        .trainer-central-content #tb-trainer-home-tabs.tb-hub-tabs.tb-sync-tabs{grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))}
        @media(max-width:920px){.trainer-central-content #tb-trainer-home-tabs.tb-hub-tabs.tb-sync-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(max-width:560px){.trainer-central-content #tb-trainer-home-tabs.tb-hub-tabs.tb-sync-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}}
        .sh-body{max-width:990px;margin:auto;padding:16px 0 100px;color:var(--text);overflow-wrap:anywhere}
        .sh-body h1{font:800 27px/1.1 'Barlow Condensed',sans-serif;margin:0 0 8px}
        .sh-body p,.sh-status,.sh-body small{display:block;color:var(--text-dim,#adaba9);font:400 14px/1.45 'Barlow',sans-serif;margin:6px 0}
        .sh-status{font-size:13px}.sh-refresh{margin-left:auto;min-height:40px}
        .sh-body input,.sh-area,.sh-more{box-sizing:border-box;width:100%;min-width:0;max-width:100%;font-size:16px;min-height:44px}
        .sh-area,.sh-more{margin-top:10px}
        .sh-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;margin:16px 0}
        .sh-stats button,.sh-student{background:var(--card,#171413);border:1px solid var(--border-l,#3d3232);border-radius:10px;color:var(--text,#f2eeee)}
        .sh-stats button{cursor:pointer;text-align:left;padding:10px;font:600 14px/1.15 'Barlow',sans-serif}
        .sh-stats button[aria-pressed=true]{border-color:var(--accent,#ec1741);box-shadow:inset 0 -2px var(--accent,#ec1741)}
        .sh-stats b{display:block;font:800 26px/1 'Barlow Condensed',sans-serif;margin-bottom:6px;color:var(--sh-color,inherit)}
        .sh-state-0{--sh-color:#ff697b}.sh-state-1{--sh-color:#ffc37e}.sh-state-4{--sh-color:#6fdfae}
        .sh-student{margin-top:9px;padding:0 14px}
        .sh-student summary{display:flex;gap:12px;align-items:center;cursor:pointer;padding:14px 0;list-style:none}
        .sh-student summary::-webkit-details-marker{display:none}.sh-student summary:after{content:'+';font-size:20px}
        .sh-student[open] summary:after{content:'−'}.sh-identity{flex:1;min-width:0}.sh-identity strong{font-size:17px}
        .sh-badge{font:700 14px/1.1 'Barlow',sans-serif;color:var(--sh-color,inherit);max-width:34%;text-align:right}
        .sh-body .sh-alert{color:#ffc37e;font-weight:700}.sh-identity small{margin:3px 0 0}
        .sh-device{border-top:1px solid var(--border-l,#3d3232);padding:12px 0 16px}
        .sh-device h3{font-size:15px;margin:0 0 8px}.sh-device table{border-collapse:collapse;width:100%;font-size:14px}
        .sh-device td,.sh-device th{padding:5px 3px;text-align:right;font-variant-numeric:tabular-nums}
        .sh-device th:first-child{text-align:left}.sh-device tbody th{font-weight:400}.sh-device tr:nth-child(even){background:#80808012}
        @media(max-width:720px){.sh-stats{grid-template-columns:repeat(3,minmax(0,1fr))}.sh-stats button{padding:9px 6px}.sh-student{padding:0 10px}.sh-device table{font-size:13px}}
        html[data-theme="light"] .sh-body{--card:#fff;--text:#261e1c;--text-dim:#5d5350}
        html[data-theme="light"] .sh-state-0{--sh-color:#af1733}html[data-theme="light"] .sh-state-1{--sh-color:#935009}
        html[data-theme="light"] .sh-state-4{--sh-color:#116844}html[data-theme="light"] .sh-body .sh-alert{color:#935009}
      `;
      document.head.append(style);
    }
    const button=node('button','tb-hub-tab','Saúde do app');
    button.id=entryId;button.type='button';button.addEventListener('click',open);
    tabs.classList.add('tb-sync-tabs');tabs.append(button);
  }
  function wake(event){
    install();
    // A aba pode ter ficado suspensa por horas, inclusive após a retirada
    // de um vínculo. Não consulte a carteira fora desta tela ou em paralelo.
    if(session('trainer')&&screen?.classList.contains('active')&&!document.hidden&&
      ['online','pageshow','visibilitychange'].includes(event?.type)){
      const age=Date.now()-checkedAt;
      if(!find('.sh-refresh').disabled&&(event.type==='online'||!checkedAt||age<0||age>=60000))void refresh();
    }
    if(!session('student'))return;
    schedule();
    clearTimeout(followUp);followUp=setTimeout(()=>schedule(0),12000);
  }
  window.TeamBullsSyncHealth=Object.freeze({version,open,refresh,publish});
  for(const event of ['team-bulls-runtime-state','team-bulls-runtime-ready','team-bulls-student-runtime-ready',
    'team-bulls-draft-sync','team-bulls-meal-completion-changed','online','pageshow'])window.addEventListener(event,wake);
  document.addEventListener('visibilitychange',event=>{if(!document.hidden)wake(event);});
  document.addEventListener('change',()=>schedule(),true);
  document.addEventListener('click',event=>{if(event.target?.closest?.('button,[role="button"]'))schedule();},true);
  function start(){
    const home=document.getElementById('screen-trainer');
    if(home)new MutationObserver(install).observe(home,{attributes:true,attributeFilter:['class']});
    const report=document.getElementById('student-report-outbox');
    if(report)new MutationObserver(()=>schedule()).observe(report,{childList:true,subtree:true});
    wake();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
