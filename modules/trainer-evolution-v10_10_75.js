/* Team Bulls — evolução de alunos vinculados ao treinador. */
'use strict';
(()=>{
  if(window.TeamBullsTrainerEvolution)return;
  const VERSION='10.10.75-evolution1',SCREEN='screen-trainer-evolution';
  const POSES=['Frente','Costas','Lado direito','Lado esquerdo','Frente contraída','Costas contraída'];
  const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
  const safeId=/^[A-Za-z0-9_-]{1,190}$/;
  const dateOk=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'');
  const dateText=value=>dateOk(value)?value.split('-').reverse().join('/'):'Data indisponível';
  const html=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const amount=(value,unit='')=>number.format(value)+(unit?' '+unit:'');
  const signed=(value,unit)=>(value>0?'+':'')+amount(value,unit);
  const message=text=>'<p class="no-data-inline" role="status">'+html(text)+'</p>';
  const metric=(label,value,note)=>'<div class="tev-metric"><span>'+html(label)+'</span><strong>'+html(value)+'</strong><small>'+html(note)+'</small></div>';
  const options=(items,selected)=>items.map(({id,label})=>'<option value="'+html(id)+'"'+(id===selected?' selected':'')+'>'+html(label)+'</option>').join('');
  let screen=null,entry=null,owner='',roster=[],rosterRun=0,view=null,returnToProfile='';

  function actor(){
    try{
      return MODE==='cloud'&&CURRENT_USER?.role==='trainer'&&CURRENT_USER.uid===auth?.currentUser?.uid&&db
        ?String(CURRENT_USER.uid):'';
    }catch(error){return '';}
  }
  const visible=()=>screen?.classList.contains('active');
  const current=selected=>!!selected&&view===selected&&visible()&&!!owner&&actor()===owner;
  const findStudent=uid=>roster.find(student=>student.uid===uid);
  const node=selector=>screen.querySelector(selector);
  const read=(ref,label)=>cloudGet({get:()=>ref.get({source:'server'})},label);
  const scoped=(name,field,value,label)=>read(db.collection(name).where(field,'==',value),label);
  function records(snapshot,field,uid){
    return snapshot.docs.flatMap(doc=>{
      const data=doc.data();
      return data?.[field]===uid?[{...data,id:doc.id}]:[];
    });
  }
  function localDate(value){
    if(!value)return '';
    if(typeof value==='string'&&dateOk(value))return value;
    try{
      const date=value.toDate?.()||new Date(typeof value.seconds==='number'?value.seconds*1000:value);
      return Number.isNaN(date.getTime())?'':[date.getFullYear(),date.getMonth()+1,date.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
    }catch(error){return '';}
  }
  function report(type,item){
    const date=type==='weekly'?item.submittedDate||item.dueDate
      :localDate(item.answeredAt)||item.submittedDate||item.dueDate;
    const title=type==='weekly'?(item.requestKind==='manual'?'Relatório extra':'Relatório semanal')
      :item.reportType==='monthly'?'Relatório mensal':'Outro relatório';
    const weight=typeof item.weight==='number'&&Number.isFinite(item.weight)&&item.weight>=20&&item.weight<=500?item.weight:null;
    const photos=Array.isArray(item.photoIds)?item.photoIds.slice(0,6).map(id=>safeId.test(String(id||''))?String(id):''):[];
    return {id:type+':'+item.id,reportId:item.id,date:dateOk(date)?date:'',title,weight,photos};
  }
  function chart(values,label,unit){
    const points=values.filter(item=>dateOk(item.date)&&Number.isFinite(Date.parse(item.date))&&Number.isFinite(item.value));
    if(!points.length)return '';
    const start=Date.parse(points[0].date),end=Date.parse(points.at(-1).date);
    const low=points.reduce((min,item)=>Math.min(min,item.value),Infinity);
    const high=points.reduce((max,item)=>Math.max(max,item.value),-Infinity);
    const margin=Math.max(1,(high-low)*.11),min=Math.max(0,low-margin),max=high+margin;
    const width=760,height=288,left=88,right=36,top=30,bottom=51;
    const x=item=>left+(end===start?0.5:(Date.parse(item.date)-start)/(end-start))*(width-left-right);
    const y=value=>top+(max-value)/(max-min)*(height-top-bottom);
    const coords=points.map(item=>x(item).toFixed(2)+','+y(item.value).toFixed(2)).join(' ');
    const grid=Array.from({length:5},(_,i)=>{
      const value=max-(max-min)*i/4,vertical=y(value);
      return '<line x1="'+left+'" x2="'+(width-right)+'" y1="'+vertical+'" y2="'+vertical+'"/><text x="'+(left-8)+'" y="'+(vertical+5)+'" text-anchor="end">'+html(amount(value))+'</text>';
    }).join('');
    const dots=points.length>120?[points[0],points.at(-1)]:points;
    return '<figure class="tev-chart"><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+html(label)+'"><g class="tev-grid">'+grid+'</g>'+
      (points.length>1?'<polygon class="tev-area" points="'+x(points[0])+','+(height-bottom)+' '+coords+' '+x(points.at(-1))+','+(height-bottom)+'"/><polyline class="tev-trend" points="'+coords+'"/>':'')+
      dots.map(item=>'<circle class="tev-dot" r="4" cx="'+x(item).toFixed(2)+'" cy="'+y(item.value).toFixed(2)+'"><title>'+html(dateText(item.date)+' · '+amount(item.value,unit))+'</title></circle>').join('')+
      '<text x="'+left+'" y="'+(height-22)+'">'+html(dateText(points[0].date))+'</text>'+
      (end!==start?'<text x="'+(width-right)+'" y="'+(height-22)+'" text-anchor="end">'+html(dateText(points.at(-1).date))+'</text>':'')+'</svg></figure>';
  }

  function injectStyles(){
    if(document.getElementById('trainer-evolution-styles'))return;
    const style=document.createElement('style');
    style.id='trainer-evolution-styles';
    style.textContent=[
      '.trainer-central-content #tb-trainer-home-tabs.tev-has-evolution{grid-template-columns:repeat(4,minmax(0,1fr))}',
      '@media(max-width:480px){.trainer-central-content #tb-trainer-home-tabs.tev-has-evolution{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '.tev-content{width:min(100%,1160px);margin-inline:auto;padding-bottom:32px}',
      '.tev-controls,.tev-tabs,.tev-metrics,.tev-photo-pair,.tev-photo-controls{display:grid;gap:10px}',
      '.tev-controls{grid-template-columns:minmax(0,2fr) auto;align-items:end}',
      '.tev-controls label,.tev-panel label{display:block;color:var(--text-dim);font-size:13px;min-width:0}',
      '.tev-content .form-input{display:block;width:100%;min-height:44px;margin-top:5px}',
      '.tev-content button{min-height:44px}',
      '.tev-tabs{grid-template-columns:repeat(3,minmax(0,1fr));margin:16px 0 12px}',
      '.tev-tab{padding:7px 5px;color:var(--text);white-space:normal;border-radius:var(--radius-sm,8px)}',
      '.tev-tab[aria-pressed=true]{background:var(--accent-dim,#41151c);border-color:var(--accent)}',
      '.tev-panel{min-width:0;background:var(--card);border:1px solid var(--border-l,var(--border));border-radius:var(--radius,12px);padding:clamp(12px,3vw,24px);margin-top:10px}',
      '.tev-panel h2{margin:0 0 14px;font:700 calc(25px * var(--font-scale,1))/1.1 "Barlow Condensed",sans-serif}',
      '.tev-metrics{grid-template-columns:repeat(3,minmax(0,1fr));margin:12px 0}',
      '.tev-metric{min-width:0;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm,8px);padding:clamp(7px,2.2vw,16px);overflow-wrap:anywhere}',
      '.tev-metric :is(span,small){display:block;color:var(--text-dim);font-size:calc(11px * var(--font-scale,1));line-height:1.4}',
      '.tev-metric strong{display:block;color:var(--text);font:700 calc(clamp(21px,4vw,34px) * var(--font-scale,1))/1.05 "Barlow Condensed",sans-serif;margin:5px 0}',
      '.tev-chart{margin:14px 0;background:var(--surface);border-radius:var(--radius-sm,8px)}',
      '.tev-chart svg{display:block;width:100%;height:auto;min-height:170px;color:var(--accent)}',
      '.tev-chart text{fill:var(--text-dim);font:24px "DM Mono",monospace}',
      '.tev-grid line{stroke:var(--chart-grid,var(--border));stroke-width:1}',
      '.tev-trend{fill:none;stroke:currentColor;stroke-width:3;stroke-linejoin:round}',
      '.tev-area{fill:currentColor;opacity:.14}',
      '.tev-dot{fill:currentColor;stroke:var(--surface);stroke-width:1.5}',
      '.tev-panel details{border-top:1px solid var(--border);padding:10px 0}',
      '.tev-panel summary{cursor:pointer;min-height:28px}',
      '.tev-table{overflow-x:auto;margin-top:8px}',
      '.tev-table table{width:100%;font-variant-numeric:tabular-nums}',
      '.tev-table :is(th,td){padding:7px;text-align:left}',
      '.tev-photo-controls{grid-template-columns:repeat(2,minmax(0,1fr))}',
      '.tev-pose{margin:17px 0;border-top:1px solid var(--border);padding-top:10px}',
      '.tev-pose h3{margin:0 0 8px;font-size:14px}',
      '.tev-photo-pair{grid-template-columns:repeat(var(--tev-images,1),minmax(0,1fr))}',
      '.tev-photo-pair figure{min-width:0;margin:0;background:var(--surface);padding:5px;border-radius:var(--radius-sm,8px)}',
      '.tev-photo-pair img{display:block;width:100%;height:clamp(140px,42vw,440px);object-fit:contain;object-position:center}',
      '.tev-photo-pair figcaption{margin:6px 4px;font-size:12px;overflow-wrap:anywhere;color:var(--text-dim)}'
    ].join('\n');
    document.head.appendChild(style);
  }
  function createScreen(){
    if(screen)return;
    const home=document.getElementById('screen-trainer');
    if(!home?.parentElement)return;
    screen=document.createElement('div');
    screen.id=SCREEN;
    screen.className='screen';
    screen.innerHTML='<header class="header"><button class="btn-icon" type="button" data-tev-back aria-label="Voltar">←</button><h1 class="header-title">EVOLUÇÃO DOS ALUNOS</h1></header>'+
      '<main class="content tev-content"><div class="tev-controls"><label>Aluno<select class="form-input" data-tev-student></select></label><button class="btn-ghost" type="button" data-tev-reload>Atualizar</button></div>'+
      '<nav class="tev-tabs" aria-label="Indicadores da evolução"><button class="btn-ghost tev-tab" type="button" data-tev-tab="weight">Peso</button><button class="btn-ghost tev-tab" type="button" data-tev-tab="training">Treino</button><button class="btn-ghost tev-tab" type="button" data-tev-tab="photos">Fotos</button></nav><div data-tev-output></div></main>';
    home.parentElement.appendChild(screen);
    node('[data-tev-back]').addEventListener('click',back);
    node('[data-tev-reload]').addEventListener('click',()=>{
      if(!visible()||actor()!==owner)return;
      if(view)void selectStudent(view.uid,view.tab,view);
      else void loadRoster();
    });
    node('[data-tev-student]').addEventListener('change',event=>void selectStudent(event.target.value,view?.tab||'weight'));
    screen.addEventListener('click',event=>{
      const tab=event.target.closest('[data-tev-tab]')?.dataset.tevTab;
      if(tab&&current(view)){view.tab=tab;showTab();void loadTab(view);}
      if(event.target.closest('[data-tev-more]')&&current(view)){view.trainingLimit+=50;updateTraining(view);}
    });
    screen.addEventListener('change',event=>{
      if(!current(view))return;
      if(event.target.matches('[data-tev-exercise]')){
        view.exercise=event.target.value;view.trainingLimit=50;updateTraining(view);
      }
      if(event.target.matches('[data-tev-photo]')){
        view[event.target.dataset.tevPhoto]=event.target.value;
        if(!view.photoA||view.photoA===view.photoB)view.photoB='';
        if(event.target.dataset.tevPhoto==='photoA')updateComparison(view);
        void gallery(view);
      }
    });
    if(typeof MutationObserver==='function')new MutationObserver(()=>{
      if(!visible())clear();
      else if(!owner&&actor()){owner=actor();void loadRoster();}
    }).observe(screen,{attributes:true,attributeFilter:['class']});
  }
  function clear(){
    rosterRun++;roster=[];view=null;owner='';returnToProfile='';
    if(!screen)return;
    node('[data-tev-student]').replaceChildren();
    node('[data-tev-output]').replaceChildren();
  }
  function install(){
    if(entry?.isConnected)entry.hidden=!actor();
    if(!actor()||entry?.isConnected)return;
    const tabs=document.getElementById('tb-trainer-home-tabs');
    if(!tabs)return;
    injectStyles();
    tabs.classList.add('tev-has-evolution');
    entry=document.createElement('button');
    entry.id='trainer-evolution-entry';entry.className='tb-hub-tab';entry.type='button';entry.textContent='Evolução';
    entry.addEventListener('click',()=>void open());
    tabs.appendChild(entry);
    if(typeof openTrainerProgress==='function'){
      const previous=openTrainerProgress;
      openTrainerProgress=function(scope,...args){
        const profile=document.getElementById('screen-trainer-student');
        if(scope==='all'&&profile?.classList.contains('active')&&actor()&&VIEW_STUDENT?.uid)return open(VIEW_STUDENT.uid);
        return previous.call(this,scope,...args);
      };
    }
  }
  function back(){
    if(returnToProfile&&VIEW_STUDENT?.uid===returnToProfile&&actor()===owner)showScreen('screen-trainer-student');
    else if(actor())goTrainer();
  }
  function updateStudents(loading=false){
    const select=node('[data-tev-student]');
    select.disabled=loading;
    select.innerHTML='<option value="">'+(loading?'Carregando alunos…':'Selecione um aluno')+'</option>'+
      options(roster.map(student=>({id:student.uid,label:student.nickname?student.name+' ('+student.nickname+')':student.name})),view?.uid);
  }
  async function loadRoster(preselected=''){
    const run=++rosterRun,trainerUid=owner;
    const stillOpen=()=>visible()&&actor()===trainerUid&&owner===trainerUid&&run===rosterRun;
    updateStudents(true);
    node('[data-tev-output]').innerHTML=message('Carregando os alunos vinculados…');
    try{
      const ref=db.collection('users').where('trainerId','==',trainerUid).where('role','==','student');
      const snapshot=await read(ref,'alunos para evolução');
      if(!stillOpen())return false;
      roster=records(snapshot,'trainerId',trainerUid).filter(item=>item.role==='student'&&safeId.test(item.id)).map(item=>{
        const student=window.TeamBullsStudentAdministration?.identity(item)||item;
        return {uid:item.id,name:String(student.name||'Aluno'),nickname:student.nickname||''};
      }).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
      if(findStudent(preselected))await selectStudent(preselected);
      else showTab();
      return true;
    }catch(error){
      if(stillOpen())node('[data-tev-output]').innerHTML=message('Não foi possível carregar os alunos. Toque em Atualizar para tentar novamente.');
      return false;
    }finally{if(stillOpen())updateStudents();}
  }
  async function open(preselected=''){
    const uid=actor();
    if(!uid)return false;
    createScreen();
    if(!screen)return false;
    clear();owner=uid;
    const profileOpen=document.getElementById('screen-trainer-student')?.classList.contains('active');
    if(preselected&&profileOpen&&VIEW_STUDENT?.uid===preselected)returnToProfile=preselected;
    if(showScreen(SCREEN)===false){clear();return false;}
    return loadRoster(preselected);
  }
  async function selectStudent(uid,tab='weight',previous=null){
    if(!visible()||actor()!==owner)return;
    view=findStudent(uid)?{uid,tab,weekly:null,questionnaires:null,training:null,trainingLimit:50,exercise:previous?.exercise||'',photoA:previous?.photoA||'',photoB:previous?.photoB||'',
      photos:new Map(),galleryRun:0,pending:new Map(),errors:new Set(),verified:false,verifying:true}:null;
    node('[data-tev-student]').value=view?.uid||'';
    showTab();
    if(!view)return;
    const selected=view,trainerUid=owner;
    try{
      const snap=await read(db.collection('users').doc(uid),'vínculo para evolução');
      if(!current(selected))return;
      const data=snap.exists?snap.data():null;
      if(data?.trainerId!==trainerUid||data.role!=='student'){
        roster=roster.filter(student=>student.uid!==uid);
        view=null;updateStudents();
        node('[data-tev-output]').innerHTML=message('Este aluno não está vinculado à sua conta.');
        return;
      }
      selected.verified=true;
    }catch(error){
      if(current(selected))selected.errors.add('profile');
    }finally{
      selected.verifying=false;
      if(current(selected))showTab();
    }
    if(current(selected)&&selected.verified)await loadTab(selected);
  }
  function once(selected,key,task){
    if(selected.pending.has(key))return selected.pending.get(key);
    if(selected[key]!==null||!current(selected)||!selected.verified)return Promise.resolve();
    selected.errors.delete(key);
    const run=Promise.resolve().then(()=>{
      if(current(selected))return task();
    }).then(value=>{
      if(current(selected))selected[key]=value;
    }).catch(()=>{
      if(current(selected))selected.errors.add(key);
    }).finally(()=>{
      selected.pending.delete(key);
      if(current(selected)&&(key==='training')===(selected.tab==='training'))showTab();
    });
    selected.pending.set(key,run);
    showTab();
    return run;
  }
  function loadTab(selected){
    const uid=selected.uid,trainerUid=owner;
    if(selected.tab==='training')return once(selected,'training',async()=>{
      const structure=Promise.all([
        scoped('workouts','userId',uid,'treinos para evolução'),
        scoped('exercises','userId',uid,'exercícios para evolução')
      ]).then(([workouts,exercises])=>{
        const owned=snapshot=>({docs:snapshot.docs.filter(doc=>doc.data()?.userId===uid)});
        return buildCloudStructure(owned(workouts),owned(exercises));
      }).catch(()=>[]);
      const [sessions,workouts]=await Promise.all([
        scoped('sessions','userId',uid,'séries para evolução'),
        structure
      ]);
      if(!current(selected))return [];
      const history=records(sessions,'userId',uid).map(item=>sanitizeHistorySession(item,item.id)).filter(Boolean);
      return trainerProgressRows(history,workouts);
    });
    const weekly=once(selected,'weekly',async()=>{
      const snap=await scoped('weeklyCheckins','studentId',uid,'pesagens e relatórios semanais');
      return records(snap,'studentId',uid).map(item=>report('weekly',item));
    });
    const questionnaires=once(selected,'questionnaires',async()=>{
      const query=db.collection('questionnaires').where('studentId','==',uid).where('answered','==',true);
      const snap=await read(query,'relatórios completos para evolução');
      return records(snap,'studentId',uid).filter(item=>item.answered===true&&!item.cancelledAt&&(!item.trainerId||item.trainerId===trainerUid))
        .map(item=>report('questionnaire',item));
    });
    return Promise.all([weekly,questionnaires]);
  }

  function reports(selected){return [...(selected.weekly||[]),...(selected.questionnaires||[])];}
  function reportStatus(selected,empty){
    if(selected.pending.has('weekly')||selected.pending.has('questionnaires'))return 'Carregando relatórios…';
    if(selected.errors.has('weekly')||selected.errors.has('questionnaires'))return 'Não foi possível carregar todos os relatórios. Toque em Atualizar para tentar novamente.';
    return empty;
  }
  function reportWarning(selected){
    const status=reportStatus(selected,'');
    return status?message(status):'';
  }
  function weightPanel(selected){
    const weights=reports(selected).filter(item=>item.date&&item.weight!==null).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    if(!weights.length)return message(reportStatus(selected,'Nenhuma pesagem registrada nos relatórios.'));
    const first=weights[0],last=weights.at(-1),change=last.weight-first.weight;
    const hasChange=weights.length>1,percent=100*change/first.weight;
    return reportWarning(selected)+'<div class="tev-metrics">'+metric('Peso inicial',amount(first.weight,'kg'),dateText(first.date))+
      metric('Peso mais recente',amount(last.weight,'kg'),dateText(last.date))+
      metric('Variação',hasChange?signed(change,'kg'):'—',hasChange?signed(percent,'%'):'Após 2 pesagens')+'</div>'+
      chart(weights.map(item=>({date:item.date,value:item.weight})),'Peso registrado ao longo do tempo (kg)','kg')+
      '<details><summary>Histórico de pesagens ('+weights.length+')</summary><div class="tev-table"><table class="sets-table"><thead><tr><th>Data do relatório</th><th>Peso</th></tr></thead><tbody>'+
      weights.slice().reverse().map(item=>'<tr><td>'+html(dateText(item.date))+'</td><td>'+html(amount(item.weight,'kg'))+'</td></tr>').join('')+'</tbody></table></div></details>';
  }
  function trainingPanel(selected){
    if(selected.errors.has('training'))return message('Não foi possível carregar o histórico de treino. Toque em Atualizar para tentar novamente.');
    if(!selected.training)return message('Carregando histórico de treino…');
    if(!selected.training.length)return message('Nenhuma série registrada neste aluno.');
    const groups=new Map();
    for(const item of selected.training){
      if(!groups.has(item.group))groups.set(item.group,[]);
      groups.get(item.group).push(item);
    }
    const list=Array.from(groups,([id,items])=>({id,label:items[0].name+' · '+items[0].unit+(items[0].mode==='não informado'?'':' · '+items[0].mode)}))
      .sort((a,b)=>a.label.localeCompare(b.label,'pt-BR'));
    selected.exercise=groups.has(selected.exercise)?selected.exercise:list[0].id;
    return '<label>Exercício<select class="form-input" data-tev-exercise>'+options(list,selected.exercise)+'</select></label>'+
      '<div data-tev-training-data>'+trainingDetails(selected,groups.get(selected.exercise))+'</div>';
  }
  function updateTraining(selected){
    const result=node('[data-tev-training-data]');
    if(result)result.innerHTML=trainingDetails(selected,selected.training.filter(item=>item.group===selected.exercise));
  }
  function trainingDetails(selected,rows){
    if(!rows.length)return message('Nenhuma série registrada neste exercício.');
    const summary=trainerProgressSummary(rows),last=summary.last;
    const delta=(item,unit)=>rows.length>1?signed(item.delta,unit)+' desde o primeiro registro':'Primeiro registro';
    const resultLabel=last.unit==='seg'?'Tempo total':last.unit==='reps'?'Repetições na sessão':'Execução registrada';
    return '<div class="tev-metrics">'+metric('Maior carga recente',amount(last.max,'kg'),delta(summary.load,'kg'))+
      metric('Séries registradas',amount(last.count),delta(summary.sets))+
      metric(resultLabel,last.unit==='registrado'?'—':amount(last.reps,last.unit),last.unit==='registrado'?'Veja as séries no histórico':delta(summary.reps,last.unit))+'</div>'+
      chart(rows.map(item=>({date:item.date,value:item.max})),'Maior carga por sessão (kg)','kg')+
      '<details'+(selected.trainingLimit>50?' open':'')+'><summary>Histórico por série ('+rows.length+' sessões)</summary><div class="tev-table"><table class="sets-table"><thead><tr><th>Data</th><th>Séries</th><th>Carga e execução</th></tr></thead><tbody>'+
      rows.slice(-selected.trainingLimit).reverse().map(item=>'<tr><td>'+html(dateText(item.date))+'</td><td>'+html(item.count)+'</td><td>'+item.sets.map(set=>{
        const unit=set.unit==='seconds'?'s':set.unit==='reps'?'reps':item.unit==='seg'?'s':item.unit;
        return html(amount(Number(set.weight)||0,'kg')+' × '+amount(Number(set.reps)||0,unit));
      }).join('<br>')+'</td></tr>').join('')+'</tbody></table></div>'+
      (rows.length>selected.trainingLimit?'<button class="btn-ghost" type="button" data-tev-more>Ver mais sessões</button>':'')+'</details>';
  }
  const photoOptions=selected=>reports(selected).filter(item=>item.photos.some(Boolean)).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))
    .map(item=>({id:item.id,label:dateText(item.date)+' · '+item.title}));
  const comparisonOptions=(selected,available)=>'<option value="">Ver apenas um</option>'+
    options(available.filter(item=>item.id!==selected.photoA),selected.photoB);
  function updateComparison(selected){
    const comparison=node('[data-tev-photo="photoB"]');
    if(!comparison)return;
    comparison.disabled=!selected.photoA;
    comparison.innerHTML=comparisonOptions(selected,photoOptions(selected));
  }
  function photosPanel(selected){
    if(selected.pending.has('weekly')||selected.pending.has('questionnaires'))return message('Carregando relatórios…');
    const available=photoOptions(selected);
    if(!available.length)return message(reportStatus(selected,'Nenhum relatório com fotos está disponível.'));
    const hasA=available.some(item=>item.id===selected.photoA);
    return reportWarning(selected)+'<div class="tev-photo-controls"><label>Relatório<select class="form-input" data-tev-photo="photoA"><option value="">Selecione um relatório</option>'+options(available,selected.photoA)+'</select></label>'+
      '<label>Comparar com<select class="form-input" data-tev-photo="photoB"'+(!hasA?' disabled':'')+'>'+comparisonOptions(selected,available)+'</select></label></div><div data-tev-gallery></div>';
  }
  function showTab(){
    if(!visible()||actor()!==owner)return;
    const host=node('[data-tev-output]'),selected=view;
    screen.querySelectorAll('[data-tev-tab]').forEach(button=>{
      button.disabled=!selected?.verified;
      button.setAttribute('aria-pressed',String(button.dataset.tevTab===(selected?.tab||'weight')));
    });
    if(!selected){
      host.innerHTML=message(roster.length?'Selecione um aluno para acompanhar a evolução.':'Nenhum aluno vinculado encontrado.');
      return;
    }
    if(!selected.verified){
      host.innerHTML=message(selected.verifying?'Confirmando vínculo com o aluno…':'Não foi possível confirmar o vínculo. Toque em Atualizar.');
      return;
    }
    const body=selected.tab==='training'?trainingPanel(selected):selected.tab==='photos'?photosPanel(selected):weightPanel(selected);
    const heading={weight:'Peso corporal',training:'Evolução por exercício',photos:'Fotos de evolução'}[selected.tab];
    host.innerHTML='<section class="tev-panel" aria-label="'+heading+'"><h2>'+heading+'</h2>'+body+'</section>';
    if(selected.tab==='photos')void gallery(selected);
  }
  function photoList(selected,source){
    if(selected.photos.has(source.id))return selected.photos.get(source.id);
    const uid=selected.uid;
    const ownedPath=(path,folder,id)=>path===folder+'/'+uid+'/'+id+'.jpg'?path:'';
    const task=Promise.all(source.photos.map(async id=>{
      if(!id||!current(selected))return null;
      try{
        const snap=await read(db.collection('progressPhotos').doc(id),'foto do relatório');
        if(!current(selected)||!snap.exists)return null;
        const data=snap.data();
        if(data.userId!==uid)return null;
        const link=source.id.startsWith('weekly:')?data.checkinId:data.reportId||data.questionnaireId;
        if(link&&link!==source.reportId)return null;
        const url=await resolvePhotoSource({dataUrl:data.dataUrl,photoPath:ownedPath(data.photoPath,'progressPhotos',id),thumbPath:ownedPath(data.thumbPath,'progressPhotoThumbs',id)});
        return current(selected)&&url?{url,pose:String(data.pose||'')}:null;
      }catch(error){return null;}
    }));
    selected.photos.set(source.id,task);
    if(selected.photos.size>4)selected.photos.delete(selected.photos.keys().next().value);
    return task;
  }
  async function gallery(selected){
    const host=node('[data-tev-gallery]');
    if(!host||!current(selected))return;
    const run=++selected.galleryRun;
    host.replaceChildren();
    if(!selected.photoA)return;
    const available=reports(selected),chosen=[selected.photoA,selected.photoB].filter(Boolean).map(id=>available.find(item=>item.id===id)).filter(Boolean);
    if(!chosen.length)return;
    host.innerHTML=message('Carregando as fotos selecionadas…');
    const photos=await Promise.all(chosen.map(item=>photoList(selected,item)));
    if(!host.isConnected||!current(selected)||selected.tab!=='photos'||selected.galleryRun!==run)return;
    if(!photos.some(group=>group.some(Boolean))){
      host.innerHTML=message('As fotos selecionadas não estão disponíveis agora. Toque em Atualizar para tentar novamente.');
      return;
    }
    const normalize=pose=>pose.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const poses=POSES.map(normalize);
    const byPose=photos.map(group=>{
      const positions=new Map(),remaining=[];
      group.forEach((photo,index)=>{
        if(!photo)return;
        const position=poses.indexOf(normalize(photo.pose));
        if(position>=0&&!positions.has(position))positions.set(position,photo);
        else remaining.push({photo,index});
      });
      remaining.forEach(({photo,index})=>{if(!positions.has(index))positions.set(index,photo);});
      return positions;
    });
    host.innerHTML=POSES.map((pose,index)=>{
      if(!byPose.some(group=>group.has(index)))return '';
      return '<section class="tev-pose"><h3>'+html(pose)+'</h3><div class="tev-photo-pair" style="--tev-images:'+chosen.length+'">'+
        chosen.map((item,side)=>{
          const photo=byPose[side].get(index),caption=item.title+' · '+dateText(item.date);
          return '<figure>'+(photo?'<img src="'+html(photo.url)+'" alt="'+html(pose+' · '+caption)+'" loading="lazy" decoding="async">':message('Foto indisponível'))+
            '<figcaption>'+html(caption)+'</figcaption></figure>';
        }).join('')+'</div></section>';
    }).join('');
  }
  function syncIdentity(){
    if(owner&&actor()!==owner){
      if(visible())screen.classList.remove('active');
      clear();
    }
    install();
  }
  window.TeamBullsTrainerEvolution=Object.freeze({version:VERSION,open});
  install();
  window.addEventListener('team-bulls-runtime-state',syncIdentity);
  window.addEventListener('team-bulls-runtime-ready',syncIdentity);
  window.addEventListener('pageshow',syncIdentity);
})();
