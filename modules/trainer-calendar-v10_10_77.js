/* Calendário privado do treinador. A agenda consulta as fontes, sem criar ou alterar pedidos. */
'use strict';
(()=>{
  if(window.TeamBullsTrainerCalendar)return;
  const VERSION='10.10.77-calendar4',SCREEN='screen-trainer-calendar';
  const kinds={report:'Relatórios',due:'Vencimentos',payment:'Pagamentos',protocol:'Protocolos'};
  const monthName=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
  const compare=new Intl.Collator('pt-BR').compare;
  const html=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const valid=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  const fmt=value=>value.split('-').reverse().join('/');
  const stamp=value=>value?.toMillis?.()??(Number(value?.seconds)||0)*1000;
  let screen,entry,state;
  const node=selector=>screen.querySelector(selector);
  function actor(){
    try{return MODE==='cloud'&&CURRENT_USER?.role==='trainer'&&CURRENT_USER.uid===auth?.currentUser?.uid&&db?String(CURRENT_USER.uid):'';}
    catch{return '';}
  }
  const authRevision=()=>typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0;
  const active=view=>!!view&&state===view&&actor()===view.uid&&view.revision===authRevision()&&view.service===db&&screen.classList.contains('active');
  async function read(ref){
    const snapshot=await withTimeout(ref.get({source:'server'}),10000,'carregar calendário');
    if(snapshot.metadata?.fromCache||snapshot.metadata?.hasPendingWrites)throw new Error('Calendário aguardando confirmação.');
    return snapshot;
  }
  const denied=error=>['permission-denied','unauthenticated'].includes(error?.code);

  function paymentEvents(students,docs,uid,add){
    const latest=new Map();
    for(const doc of docs){
      const row=doc.data(),id=row.studentId;
      if(row.trainerId!==uid||!students.has(id)||!valid(row.validFrom))continue;
      add(id,row.validFrom,'payment','Pagamento · início da vigência');
      const prev=latest.get(id);
      if(!prev||row.validFrom>prev.validFrom||(row.validFrom===prev.validFrom&&stamp(row.createdAt)>stamp(prev.createdAt)))latest.set(id,row);
    }
    for(const [id,row] of latest)add(id,row.nextDueDate,'due','Vencimento do plano',true);
  }

  // As regras verificam cada vínculo. Só agrupar IDs da carteira recém-confirmada.
  // Sem lista global, recorte de histórico ou armazenamento das respostas na agenda.
  async function readGroup(ids,documentKey,current){
    async function source(name,byId){
      const ref=db.collection(name),single=ids.length===1;
      const query=single?(byId?ref.doc(ids[0]):ref.where('studentId','==',ids[0])):
        ref.where(byId?documentKey:'studentId','in',ids);
      const snapshot=await read(query);
      if(!current())return;
      const rows=new Map(ids.map(id=>[id,[]]));
      const docs=single&&byId?(snapshot.exists?[snapshot]:[]):snapshot.docs;
      for(const doc of docs){
        const data=doc.data(),id=byId?(single?ids[0]:doc.id):data.studentId;
        rows.get(id)?.push({...data,id:doc.id});
      }
      return rows;
    }
    const results=await Promise.allSettled([
      source('protocolReviewSchedules',true),source('checkinSchedules',true),
      source('questionnaires',false),source('weeklyCheckins',false)
    ]);
    // Uma revogação invalida o retrato da carteira. Exigir nova conferência
    // antes de combinar os dados com pagamentos ou exibir a agenda.
    const blocked=results.find(result=>denied(result.reason));
    if(blocked)throw blocked.reason;
    return results.map(result=>result.value);
  }

  function studentEvents(id,uid,date,add,errors,protocol,weekly,forms,checkins){
    function schedule(rows){
      if(!rows)return undefined;
      if(!rows.length)return null;
      const data=rows[0];
      if((data.trainerId&&data.trainerId!==uid)||(data.studentId&&data.studentId!==id))return undefined;
      return {...data,studentId:id,trainerId:uid};
    }
    const monthlySchedule=schedule(protocol),weeklySchedule=schedule(weekly);
    if(monthlySchedule===undefined)errors.add('protocolos');
    if(monthlySchedule){
      const review=v109ProtocolState(monthlySchedule,date);
      add(id,monthlySchedule.startDate,'protocol','Início do protocolo');
      add(id,monthlySchedule.lastCompletedDate,'protocol','Protocolo atualizado');
      add(id,review?.nextDueDate,'protocol','Revisão do protocolo',true);
    }
    const monthlyReports=[];
    for(const row of forms||[]){
      if(row.studentId!==id||row.trainerId!==uid)continue;
      const monthly=row.reportType==='monthly';
      if(monthly)monthlyReports.push(row);
      if(row.cancelledAt)continue;
      if(row.answered===true)add(id,reportDeliveryDate(row,'questionnaire'),'report',monthly?'Mensal entregue':'Relatório extra entregue');
      else if(!monthly)add(id,reportTimelineDate(row,'questionnaire'),'report','Relatório extra solicitado',valid(row.dueDate));
    }
    const rows=(checkins||[]).filter(row=>row.studentId===id&&(!row.trainerId||row.trainerId===uid));
    for(const row of window.TeamBullsWeeklyReportIntegrity?.dedupe?.(rows)||rows){
      add(id,reportDeliveryDate(row,'weekly'),'report',row.requestKind==='manual'?'Relatório extra entregue':'Semanal entregue');
    }
    // Nenhum prazo semanal é projetado sem verificar a prioridade do mensal.
    if(!forms||monthlySchedule===undefined||!window.TeamBullsMonthlyReports){
      errors.add('relatórios');return;
    }
    const monthly=window.TeamBullsMonthlyReports.cycle(monthlySchedule,date,monthlyReports);
    if(monthly)add(id,monthly.dueDate,'report','Relatório mensal',true,monthly.overdueCount,monthly.pending);
    if(weeklySchedule===undefined||!checkins){errors.add('semanais');return;}
    if(monthly?.pending||!weeklySchedule||weeklySchedule.enabled===false)return;
    const request=computeCheckinRequest(weeklySchedule,rows,{date,monthlySchedule,monthlyReports});
    if(!request||request.suppressedByMonthly&&!request.resumeDate)return;
    const day=request.resumeDate||request.dueDate;
    // A próxima semana após o mensal depende da data efetiva de entrega.
    if(monthly&&day>=monthly.dueDate)return;
    add(id,day,'report',request.kind==='manual'?'Relatório extra':'Relatório semanal',true,request.overdueCount);
  }

  function updateDay(view){
    const date=reportToday();
    if(date===view.today)return false;
    if(view.followToday||(!view.day&&view.month===view.today.slice(0,7)))view.month=date.slice(0,7);
    if(view.followToday)view.day=date;
    view.today=date;
    return true;
  }
  function resume(){
    if(document.hidden||!state)return;
    if(!active(state)){install();return;}
    if(!updateDay(state))return;
    render();
    void load(state);
  }
  async function load(view){
    if(!active(view)||view.loading)return false;
    if(updateDay(view))render();
    const date=view.today;
    const token={};
    view.readToken=token;
    const status=node('[data-tc-status]'),refresh=node('[data-tc-refresh]');
    view.loading=refresh.disabled=true;
    status.textContent='Conferindo alunos e datas…';
    try{
      const roster=await read(db.collection('users').where('trainerId','==',view.uid).where('role','==','student'));
      if(!active(view)||date!==view.today)return false;
      const people=[];
      for(const doc of roster.docs){
        const row=doc.data();
        if(row.trainerId!==view.uid||row.role!=='student'||row.status!=='active')continue;
        const student=window.TeamBullsStudentAdministration?.identity?.({...row,uid:doc.id})||row;
        people.push({id:doc.id,name:String(student.name||'Aluno'),email:row.email||'',status:row.status});
      }
      people.sort((a,b)=>compare(a.name,b.name));
      const students=new Map(people.map(item=>[item.id,item])),events=[],errors=new Set();
      const add=(id,day,kind,title,due=false,overdueCount=0,released=false)=>{
        if(valid(day))events.push({id,day,kind,title,due,overdueCount,released});
      };
      // Revoga imediatamente a visualização de alunos sem vínculo na atualização.
      view.events=view.events.filter(row=>students.has(row.id));
      view.students=students;
      const select=node('[data-tc-person]'),previous=select.value;
      select.replaceChildren(new Option('Todos os alunos ativos',''),...people.map(person=>new Option(person.name,person.id)));
      if(students.has(previous))select.value=previous;
      if(view.ready)render();
      const key=typeof firebase!=='undefined'?firebase?.firestore?.FieldPath?.documentId?.():null;
      const groupSize=key?4:1;
      const current=()=>active(view)&&view.readToken===token&&date===view.today;
      const billing=read(db.collection('trainerBilling').doc(view.uid).collection('payments'))
        .then(snapshot=>{if(current())paymentEvents(students,snapshot.docs,view.uid,add);})
        .catch(error=>{if(denied(error))throw error;errors.add('pagamentos');});
      let cursor=0,count=0;
      const worker=async()=>{
        while(current()&&cursor<people.length){
          const ids=people.slice(cursor,cursor+groupSize).map(person=>person.id);
          cursor+=ids.length;
          const sources=await readGroup(ids,key,current);
          if(!current())return;
          for(const id of ids){
            try{studentEvents(id,view.uid,date,add,errors,...sources.map(rows=>rows?.get(id)));}
            catch{errors.add('agendas');}
          }
          count+=ids.length;
          status.textContent='Conferindo datas de '+count+' de '+people.length+' alunos…';
        }
      };
      await Promise.all([billing,...Array.from({length:Math.min(4,people.length)},worker)]);
      if(!active(view)||date!==view.today)return false;
      view.events=events.sort((a,b)=>a.day.localeCompare(b.day)||compare(students.get(a.id).name,students.get(b.id).name)||compare(a.title,b.title));
      view.partial=errors.size>0;
      view.ready=true;
      status.textContent=errors.size?'Dados incompletos de '+[...errors].join(', ')+'. Toque em Atualizar para conferir novamente.':'';
      render();
      return true;
    }catch(error){
      if(active(view)){
        if(denied(error)){
          view.events=[];view.students.clear();view.ready=false;
          node('[data-tc-person]').replaceChildren();node('[data-tc-body]').replaceChildren();
        }
        status.textContent='Não foi possível atualizar o calendário. '+(view.ready?'Exibindo a última consulta. ':'')+'Tente novamente em Atualizar.';
      }
      return false;
    }finally{
      if(view===state){
        view.readToken=null;
        view.loading=refresh.disabled=false;
        // Uma leitura iniciada na véspera não pode substituir a agenda de hoje.
        // A sessão pode expirar depois de preencher o filtro de alunos,
        // antes do aviso de troca de tela. Retirar os nomes imediatamente.
        if(!active(view))install();
        else if(date!==view.today)void load(view);
      }
    }
  }

  function render(){
    if(!active(state)||!state.ready)return;
    const {students,events,month,day,today,kind,late,limit,partial}=state,selected=node('[data-tc-person]').value;
    const matches=events.filter(item=>(!kind||kind===item.kind)&&(!selected||item.id===selected));
    // A ficha mostra uma obrigação atual e a contagem dos períodos vencidos.
    // O último prazo pode ser hoje e ainda existir atraso de ciclos anteriores.
    const delays=item=>item.due?Math.max(Number(item.day<today),item.overdueCount):0;
    const overdue=matches.filter(item=>delays(item)>0);
    const count=overdue.reduce((sum,item)=>sum+delays(item),0);
    const countLabel=partial?(count?count+'+':'?'):count;
    const monthly=matches.filter(item=>item.day.startsWith(month+'-'));
    const shown=late?overdue:day?monthly.filter(item=>item.day===day):monthly;
    const dates=new Map();
    for(const item of monthly){
      if(!dates.has(item.day))dates.set(item.day,new Set());
      dates.get(item.day).add(item.kind);
    }
    const first=new Date(month+'-01'),last=new Date(first);
    last.setUTCMonth(last.getUTCMonth()+1,0);
    const name=monthName.format(first);
    let grid=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(label=>'<span>'+label+'</span>').join('');
    grid+='<span aria-hidden="true"></span>'.repeat(first.getUTCDay());
    for(let i=1;i<=last.getUTCDate();i++){
      const iso=month+'-'+String(i).padStart(2,'0'),categories=Object.keys(kinds).filter(type=>dates.get(iso)?.has(type));
      const title=[fmt(iso),...categories.map(type=>kinds[type])].join(' · ');
      grid+='<button type="button" data-tc-day="'+iso+'" aria-label="'+title+'" title="'+title+'" aria-pressed="'+(iso===day)+'"'+(iso===today?' aria-current="date"':'')+'>'+
        i+'<span class="tc-dots">'+categories.map(type=>'<i data-tc-color="'+type+'"></i>').join('')+'</span></button>';
    }
    const heading=late?'Atrasos de todos os meses':day?fmt(day):'Agenda do mês';
    let previous='',agenda='';
    for(const item of shown.slice(0,limit)){
      if(previous!==item.day){
        previous=item.day;
        agenda+='<h3>'+(item.day===today?'Hoje · ':'')+fmt(item.day)+'</h3>';
      }
      const badge=!item.due?'':item.day<today?'Em atraso':item.day===today?'Hoje':item.released?'Liberado':'Previsto';
      const details=delays(item)>Number(item.day<today)?' · '+delays(item)+' em atraso':'';
      agenda+='<button type="button" class="tc-event" data-tc-open="'+html(item.id)+'" data-tc-color="'+item.kind+'">'+
        '<span><b>'+html(students.get(item.id).name)+'</b><small>'+html(item.title)+details+'</small></span>'+
        (badge?'<em class="'+(item.day<today?'tc-late':'')+'">'+badge+'</em>':'')+'<span aria-hidden="true">›</span></button>';
    }
    if(!agenda)agenda='<p>'+(partial?'Ainda não foi possível confirmar todos os eventos.':students.size?'Nenhum evento para esta seleção.':'Nenhum aluno ativo vinculado.')+'</p>';
    const total=partial?'Contagem parcial':shown.length+(shown.length===1?' evento':' eventos');
    if(shown.length>limit)agenda+='<button type="button" data-tc-action="more">Mostrar mais</button>';
    const buttons=Object.entries({all:'Todos',...kinds}).map(([type,label])=>'<button type="button" data-tc-kind="'+type+'" aria-pressed="'+((kind||'all')===type)+'">'+
      (type==='all'?'':'<i data-tc-color="'+type+'"></i>')+label+'</button>').join('');
    const body=node('[data-tc-body]');
    body.innerHTML='<div class="tc-filters" role="group" aria-label="Tipo de evento">'+buttons+'</div>'+
      '<div class="tc-layout"><section class="tc-card">'+
      '<div class="tc-row"><button type="button" data-tc-action="prev" aria-label="Mês anterior">‹</button><h2>'+html(name)+'</h2><button type="button" data-tc-action="next" aria-label="Próximo mês">›</button></div>'+
      '<div class="tc-grid">'+grid+'</div>'+
      '<div class="tc-actions"><button type="button" data-tc-action="today">Hoje</button><button type="button" data-tc-action="month" aria-pressed="'+(!late&&!day)+'">Mês inteiro</button>'+
      '<button type="button" data-tc-action="late" aria-pressed="'+late+'">Atrasos ('+countLabel+')</button></div></section>'+
      '<section class="tc-card tc-agenda"><div class="tc-row"><h2 aria-live="polite">'+heading+'</h2><span>'+total+'</span></div>'+agenda+'</section></div>';
  }

  function select(event){
    if(!active(state)||!state.ready)return;
    const button=event.target.closest('button');
    if(!button)return;
    const {tcAction:action,tcOpen:id,tcKind:kind,tcDay:day}=button.dataset;
    if(id){
      const person=state.students.get(id);
      if(person){
        const openStudent=window.TeamBullsTrainerRuntimeReliability?.openStudent||viewStudent;
        openStudent(id,person.name,person.email,person.status);
      }
      return;
    }
    if(updateDay(state))void load(state);
    if(day||action==='month'||action==='today'||action==='prev'||action==='next'||action==='late'){
      state.followToday=action==='today';
      state.day=day||'';
      state.late=action==='late';
      if(action==='prev'||action==='next'){
        const date=new Date(state.month+'-01');
        date.setUTCMonth(date.getUTCMonth()+(action==='prev'?-1:1));
        state.month=date.toISOString().slice(0,7);
      }
      if(action==='today'){
        state.day=state.today;state.month=state.today.slice(0,7);
      }
    }else if(kind)state.kind=kind==='all'?'':kind;
    else if(action!=='more')return;
    state.limit=action==='more'?state.limit+60:60;
    render();
    const selector=action?'[data-tc-action="'+action+'"]':day?'[data-tc-day="'+day+'"]':'[data-tc-kind="'+kind+'"]';
    node(selector)?.focus({preventScroll:true});
    if((day||action==='today'||action==='late')&&window.matchMedia('(max-width:800px)').matches)node('.tc-agenda').scrollIntoView({block:'nearest'});
  }

  function styles(){
    const style=document.createElement('style');
    style.textContent=[
      '.tc-main{width:min(100%,1160px);margin-inline:auto;padding-bottom:42px}',
      '.tc-main [data-tc-color=report]{--tc-color:#fc6278}.tc-main [data-tc-color=due]{--tc-color:#f4ba65}',
      '.tc-main [data-tc-color=payment]{--tc-color:#5bd9a1}.tc-main [data-tc-color=protocol]{--tc-color:#81b6ff}',
      '.tc-main i{display:inline-block;background:var(--tc-color);width:7px;height:7px;border-radius:50%}',
      '.tc-main button{background:var(--surface);border:1px solid var(--border-l,var(--border));border-radius:var(--radius-sm,8px);color:var(--text);font:600 14px "Barlow",sans-serif;padding:8px 12px;min-height:42px;cursor:pointer}',
      '.tc-main button:focus-visible{outline:2px solid var(--accent)}.tc-main button[aria-pressed=true]{background:var(--accent-dim,#42131d);border-color:var(--accent)}',
      '.tc-main .tc-row,.tc-main .tc-filters,.tc-main .tc-actions{display:flex;align-items:center;justify-content:space-between;gap:6px}',
      '.tc-main .tc-row label{flex:1;min-width:0}.tc-main .form-input{width:100%;min-height:42px}',
      '.tc-main .tc-filters,.tc-main .tc-actions{flex-wrap:wrap;margin:12px 0}.tc-main .tc-actions{margin-bottom:0}',
      '.tc-main :is(.tc-filters,.tc-actions) button{flex:auto;padding:6px 8px;font-size:13px}.tc-main .tc-filters i{margin-right:6px}',
      '.tc-main .tc-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}',
      '.tc-main .tc-card{min-width:0;background:var(--card);border:1px solid var(--border);border-radius:var(--radius,12px);padding:clamp(8px,2vw,22px)}',
      '.tc-main h2{margin:0;font:700 clamp(19px,3vw,25px)/1.2 "Barlow Condensed",sans-serif}.tc-main h2:first-letter{text-transform:uppercase}',
      '.tc-main .tc-row [data-tc-action]{font-size:24px;line-height:1;width:44px}',
      '.tc-main .tc-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:clamp(2px,0.55vw,6px);text-align:center;margin-top:10px}',
      '.tc-main .tc-grid>span,.tc-main .tc-row>span,.tc-main h3{font:500 11px "DM Mono",monospace;color:var(--text-dim);padding:6px 0}',
      '.tc-main .tc-grid button{min-width:0;padding:5px 0;min-height:clamp(42px,6vw,60px);font-size:15px;font-variant-numeric:tabular-nums}',
      '.tc-main .tc-grid [aria-current=date]{box-shadow:inset 0 0 0 1px var(--accent);font-weight:800;text-decoration:underline}',
      '.tc-main .tc-dots{display:flex;justify-content:center;gap:2px;height:6px;margin-top:4px}.tc-main .tc-dots i{width:5px;height:5px}',
      '.tc-main .tc-event{display:flex;width:100%;text-align:left;gap:8px;align-items:center;margin-top:6px;border-left:3px solid var(--tc-color);padding:10px}',
      '.tc-main .tc-event>span:first-child{flex:1;overflow-wrap:anywhere}.tc-main .tc-event small{display:block;color:var(--text-dim);font-size:13px;font-weight:500;margin-top:3px}',
      '.tc-main .tc-event em{font:500 11px "DM Mono",monospace;color:var(--text-dim)}.tc-main em.tc-late{color:#ff798d}',
      '.tc-main h3{margin:14px 0 0;border-top:1px solid var(--border);padding:14px 0 3px}',
      '.tc-main p,.tc-main [data-tc-action=more]{margin:12px 0 0}.tc-main p{font-size:14px;color:var(--text-dim);line-height:1.45}.tc-main p:empty{display:none}',
      '@media(max-width:800px){.tc-main .tc-layout{grid-template-columns:minmax(0,1fr)}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function clear(){
    clearInterval(state?.dayTimer);
    state=null;
    if(!screen)return;
    node('[data-tc-status]').textContent='';
    node('[data-tc-person]').replaceChildren();
    node('[data-tc-body]').replaceChildren();
  }
  function create(){
    const parent=document.getElementById('screen-trainer')?.parentElement;
    if(!parent)return;
    styles();
    screen=document.createElement('div');
    screen.id=SCREEN;screen.className='screen';
    screen.innerHTML='<header class="header"><button class="btn-icon" type="button" data-tc-back aria-label="Voltar">←</button><h1 class="header-title">CALENDÁRIO DO TREINADOR</h1></header>'+
      '<main class="content tc-main"><div class="tc-row"><label><select class="form-input" data-tc-person aria-label="Filtrar por aluno"></select></label>'+
      '<button type="button" data-tc-refresh>Atualizar</button></div><p role="status" data-tc-status></p><div data-tc-body></div></main>';
    parent.appendChild(screen);
    node('[data-tc-back]').addEventListener('click',()=>{if(actor())goTrainer();});
    node('[data-tc-refresh]').addEventListener('click',()=>void load(state));
    node('[data-tc-person]').addEventListener('change',()=>{if(active(state)){state.limit=60;render();}});
    node('[data-tc-body]').addEventListener('click',select);
    new MutationObserver(()=>{
      if(!screen.classList.contains('active'))clear();
      else if(!state&&actor())void start(actor());
    }).observe(screen,{attributes:true,attributeFilter:['class']});
  }
  function start(uid){
    const today=reportToday();
    state={uid,today,revision:authRevision(),service:db,month:today.slice(0,7),day:'',kind:'',late:false,students:new Map(),events:[],limit:60,dayTimer:setInterval(resume,60000)};
    return load(state);
  }
  async function open(){
    const uid=actor();
    if(!uid)return false;
    if(!screen)create();
    if(!screen||showScreen(SCREEN)===false)return false;
    clear();
    return start(uid);
  }
  function install(){
    const uid=actor();
    if(state&&(state.uid!==uid||state.revision!==authRevision()||state.service!==db)){clear();screen.classList.remove('active');}
    if(entry?.isConnected){entry.hidden=!uid;return;}
    const tabs=document.getElementById('tb-trainer-home-tabs');
    if(!tabs||!uid)return;
    entry=document.createElement('button');
    entry.id='trainer-calendar-entry';entry.className='tb-hub-tab';entry.type='button';entry.textContent='Calendário';
    entry.addEventListener('click',()=>void open());
    tabs.appendChild(entry);
  }
  window.TeamBullsTrainerCalendar=Object.freeze({version:VERSION,open});
  install();
  for(const event of ['team-bulls-runtime-state','team-bulls-runtime-ready','team-bulls-intelligence-ready','pageshow'])window.addEventListener(event,install);
  window.addEventListener('pageshow',resume);
  document.addEventListener('visibilitychange',resume);
})();
