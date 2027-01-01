/* One visible control surface for existing durable queues and private diagnostics. */
(()=>{
  'use strict';if(window.TeamBullsWorkflowSync)return;
  const version='10.10.72-workflowsync12';let serial=0,rows=[],lastError=null,action='interface',queueOwner='',queueAt=0,queueRequest=null;
  const busy=new Set(),h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const owner=()=>window.TeamBullsWorkflowStorage?.owner?.()||'',trainer=()=>{try{return CURRENT_USER?.role==='trainer';}catch{return false;}},model=()=>window.TeamBullsWorkflowModel;
  function category(error){
    const value=String(error?.code||error?.message||'').toLowerCase();
    if(value==='team-bulls/app-check-denied')return 'app-check-denied';
    if(/^team-bulls\/app-check-(unavailable|failed|timeout)$/.test(value))return 'app-check-unavailable';
    return /permission|unauth/.test(value)?'permission':/quota|storage|armazenamento/.test(value)?'storage':/conflict|conflito|weekly-(schedule|request|already)/.test(value)?'conflict':/offline|network|timeout|unavailable|conex/.test(value)?'network':'other';
  }
  function diagnostic(){const base=window.TeamBullsSupportDiagnostics?.createSummary?.()||'Team Bulls — diagnóstico';const item=lastError||model()?.safeDiagnostic({action,stage:'interface',category:'other'});return base+'\nAção: '+item.action+'\nEtapa: '+item.stage+'\nCategoria: '+item.category+'\nHorário: '+item.at;}
  async function copy(){const text=diagnostic();try{await navigator.clipboard.writeText(text);if(typeof showToast==='function')showToast('Diagnóstico copiado. Compartilhe somente se desejar.');return true;}catch{const modal=dialog('Diagnóstico para suporte');const area=document.createElement('textarea');area.className='form-input';area.rows=14;area.readOnly=true;area.value=text;modal.body.append(area);area.focus();area.select();return false;}}
  function recordError(error,stage='interface',show=true,sourceAction=action){lastError=(!error&&lastError&&Date.now()-Date.parse(lastError.at)<10000)?lastError:model()?.safeDiagnostic({action:sourceAction,stage,category:category(error),at:Date.now()})||{action:'interface',stage:'interface',category:'other',at:new Date().toISOString()};if(!show)return;let host=document.getElementById('tb-workflow-error');if(!host){host=document.createElement('aside');host.id='tb-workflow-error';host.className='tb-workflow-error';host.innerHTML='<span>Precisa de ajuda com esta falha?</span><button type="button" data-copy-diagnostic>COPIAR DIAGNÓSTICO</button><button type="button" aria-label="Fechar diagnóstico" data-close-diagnostic>×</button>';document.body.append(host);host.querySelector('[data-copy-diagnostic]').onclick=()=>void copy();host.querySelector('[data-close-diagnostic]').onclick=()=>host.remove();}}
  function dialog(title,id='modal-workflow-sync'){
    let modal=document.getElementById(id);if(!modal){modal=document.createElement('div');modal.id=id;modal.className='modal-backdrop tb-flow-backdrop';modal.innerHTML='<div class="modal-sheet tb-flow-sheet"><div class="tb-flow-head"><h2></h2><button class="btn-ghost" type="button">FECHAR</button></div><div class="tb-flow-body"></div></div>';document.body.append(modal);modal.querySelector('button').onclick=()=>typeof closeModal==='function'?closeModal(id):modal.classList.remove('open');}
    modal.querySelector('h2').textContent=title;modal.querySelector('.tb-flow-body').replaceChildren();if(typeof openModal==='function')openModal(id);else modal.classList.add('open');return{modal,body:modal.querySelector('.tb-flow-body')};
  }
  let visibleAccount='';
  function account(){
    const uid=owner();
    if(!uid)return '';
    if(typeof MODE!=='undefined'&&MODE==='cloud'&&typeof auth!=='undefined'&&auth?.currentUser?.uid!==uid)return '';
    return JSON.stringify([uid,trainer(),typeof AUTH_STATE_REVISION==='number'?AUTH_STATE_REVISION:0]);
  }
  function clearPreviousAccount(){
    if(!visibleAccount||account()===visibleAccount)return;
    serial++;rows=[];visibleAccount='';lastError=null;
    const modal=document.getElementById('modal-workflow-sync');
    if(modal){modal.querySelector('.tb-flow-body')?.replaceChildren();modal.classList.remove('open');}
  }
  function reportDraft(record,uid,id){
    if(record.owner!==uid||!record.route?.entity)return false;
    const {modal,entity}=record.route;
    if(modal==='modal-answer-quest')return id==='q:'+entity;
    return modal==='modal-weekly-checkin'&&typeof weeklyCheckinDocId==='function'&&id==='w:'+weeklyCheckinDocId(uid,entity);
  }
  async function collect(){
    const uid=owner(),key=account();if(!key)return[];
    const result=[],unavailable=new Set();
    if(!trainer()){
      const [sets,workouts]=await Promise.allSettled([
        window.TeamBullsSessionPerformance?.ready?.(uid),
        window.TeamBullsWorkoutCompletion?.ready?.(uid)
      ]);
      if(account()!==key)return[];
      const stats=window.TeamBullsSupportDiagnostics?.syncStats?.();
      if(sets.status==='rejected'||stats?.sessions?.available===false)unavailable.add('séries');
      if(workouts.status==='rejected'||workouts.value===false||stats?.workouts?.available===false)unavailable.add('conclusões de treino');
      if(stats?.foods?.available===false)unavailable.add('alimentos');
      result.push(...(window.TeamBullsSessionPerformance?.syncItems?.()||[]),...(window.TeamBullsWorkoutCompletion?.syncItems?.()||[]),...(window.TeamBullsStudentFoodChoices?.syncItems?.()||[]));
      const pending=new Set(result.filter(row=>row.type==='session').map(row=>row.id));
      try{for(const session of (typeof loadSessionArchive==='function'?loadSessionArchive(uid):[]).slice(-150)){if(!pending.has(session.id))result.push({id:session.id,type:'session',label:session.performedExerciseName||session.exerciseName||'Registro de séries',date:session.date,status:session.pendingSync?'pending':(typeof CURRENT_USER==='undefined'||!CURRENT_USER?.uid?'device':'confirmed')});}}catch{}
      let outbox=[];
      try{outbox=await window.TeamBullsReportOutbox?.list?.()||[];}
      catch{unavailable.add('relatórios');}
      if(account()!==key)return[];
      const queuedIds=new Set(outbox.map(row=>row.id));
      const receipts=await window.TeamBullsStudentReportSubmitReconciliation?.syncItems?.()||[];
      result.push(...receipts.filter(row=>!queuedIds.has(row.id)),...outbox.map(row=>({
        id:row.id,type:'report-outbox',status:row.status,reason:row.reason,date:row.payload?.request?.dueDate||row.payload?.report?.dueDate||new Date(row.updatedAt).toISOString().slice(0,10),
        label:row.reportKind==='w'?'Relatório semanal':'Relatório solicitado'
      })));
    }else result.push(...await window.TeamBullsTrainerHub?.syncItems?.()||[],...await window.TeamBullsFeedbackMedia?.syncItems?.()||[]);
    result.push(...await window.TeamBullsPrescriptionWorkflow?.deliveryItems?.()||[]);
    if(account()!==key)return[];
    const storage=window.TeamBullsWorkflowStorage;
    const state=await storage.listWithStatus?.('draft');
    if(account()!==key)return[];
    if(!state?.available)unavailable.add('rascunhos e envios');
    const drafts=state?.rows||await storage.list('draft')||[];
    if(unavailable.size)result.unshift({type:'unavailable',status:'unavailable',label:'Leitura incompleta de '+[...unavailable].join(', ')});
    result.push(...drafts.map(record=>({id:record.id,type:'draft',label:({'modal-weekly-checkin':'Relatório semanal','modal-answer-quest':'Relatório solicitado','modal-feedback':'Feedback','modal-meal':'Refeição','modal-session':'Registro de séries'}[record.route?.modal]||'Montagem da prescrição'),status:'local',date:new Date(record.updatedAt).toISOString().slice(0,10),record})));
    return account()===key?result.sort((a,b)=>(a.status==='confirmed')-(b.status==='confirmed')||String(b.date||'').localeCompare(String(a.date||''))):[];
  }
  const statusLabel=status=>({unavailable:'Use Atualizar estados para conferir novamente.',confirmed:'Confirmado na conta',pending:'Salvo no aparelho · aguardando confirmação',failed:'Salvo no aparelho · tentativa sem confirmação',local:'Rascunho neste aparelho',device:'Salvo neste aparelho','retry-available':'Envio não localizado · abra o rascunho para tentar novamente','report-queued':'Salvo no aparelho · envio automático pendente','report-blocked':'Salvo no aparelho · envio precisa de conferência','report-incomplete':'O aparelho guardou apenas parte deste relatório'}[status]||'Aguardando conferência');
  async function open(){
    clearPreviousAccount();
    const key=account(),run=++serial;if(!key)return;
    visibleAccount=key;rows=[];
    const {body}=dialog('Central de sincronização');body.textContent='Conferindo os registros deste aparelho…';
    try{const next=await collect();if(run!==serial||account()!==key||!body.isConnected){clearPreviousAccount();return;}rows=next;body.innerHTML='<p>Confira o estado de cada registro. Reenvios usam o identificador original. Antes de reenviar um relatório, o app verifica a entrega anterior.</p><div class="tb-flow-actions"><button type="button" data-sync-refresh>ATUALIZAR ESTADOS</button><button type="button" data-copy-diag>COPIAR DIAGNÓSTICO</button></div><div data-sync-list></div>';body.querySelector('[data-sync-refresh]').onclick=()=>void open();body.querySelector('[data-copy-diag]').onclick=()=>void copy();const list=body.querySelector('[data-sync-list]');
      if(!rows.length)list.textContent='Nenhuma pendência ou rascunho disponível neste aparelho.';
      rows.forEach((row,index)=>{const item=document.createElement('article');item.className='tb-flow-row';item.innerHTML='<div><strong></strong><small></small><span class="tb-flow-status"></span></div><div class="tb-flow-actions"></div>';item.querySelector('strong').textContent=row.label;item.querySelector('small').textContent=row.date||'';const status=item.querySelector('.tb-flow-status');status.dataset.status=row.status;status.textContent=(row.reason&&window.TeamBullsReportOutbox?.failureText?.(row.reason))||statusLabel(row.status);const actions=item.querySelector('.tb-flow-actions');
        if(!['confirmed','device','report-incomplete','unavailable'].includes(row.status)){const button=document.createElement('button');button.type='button';button.textContent=row.type==='draft'||row.status==='retry-available'?'ABRIR RASCUNHO':row.type==='report'?'VERIFICAR ENVIO':'TENTAR NOVAMENTE';button.onclick=()=>{if(run===serial&&button.isConnected)void retry(index,button);};actions.append(button);}list.append(item);});
    }catch(error){if(run===serial&&account()===key){body.textContent='Não foi possível conferir as pendências agora. Seus registros foram preservados.';recordError(error,'sync-list');}}
  }
  async function retry(index,button){
    clearPreviousAccount();
    const row=rows[index],uid=owner(),key=account(),run=serial;
    if(!row||!key||visibleAccount!==key)return;
    const current=()=>account()===key&&run===serial;
    const identity=key+'|'+row.type+'|'+row.id;if(busy.has(identity))return;busy.add(identity);button.disabled=true;
    try{
      if(row.type==='draft')await window.TeamBullsPrescriptionWorkflow?.resumeDraft?.(row.record);
      else if(row.type==='report-outbox'){
        if(!await window.TeamBullsReportOutbox?.retry?.(row.id))throw new Error('Abra o app com sua conta conectada para retomar o envio.');
        if(current())await open();
      }
      else if(row.status==='retry-available'){
        const state=await window.TeamBullsWorkflowStorage.listWithStatus('draft');
        if(!current())return;
        if(!state.available)throw new Error('Aguarde a leitura dos rascunhos e tente novamente.');
        const draft=state.rows.find(item=>reportDraft(item,uid,row.id));
        if(!draft)throw new Error('Abra a aba Relatórios para conferir o pedido e o período.');
        await window.TeamBullsPrescriptionWorkflow.resumeDraft(draft);
      }
      else{
        if(navigator.onLine===false)throw new Error('Sem conexão. O registro continua neste aparelho.');
        if(row.type==='session')await window.TeamBullsSessionPerformance.retry(row.id);
        if(row.type==='workout')await window.TeamBullsWorkoutCompletion.retry(row.id);
        if(row.type==='food')await window.TeamBullsPrescriptionWorkflow.retryFood(row);
        if(row.type==='report')await window.TeamBullsStudentReportSubmitReconciliation.retry(row.id);
        if(row.type==='receipt')await window.TeamBullsTrainerHub.retryReceipt(row.id);
        if(row.type==='change')await window.TeamBullsPrescriptionWorkflow.retryDelivery(row.id);
        if(row.type==='media')await window.TeamBullsFeedbackMedia.retry(row.id);
        if(current())await open();
      }
    }catch(error){if(current()){recordError(error,'retry-record');if(typeof showToast==='function')showToast(error.message||'Não foi possível confirmar o registro.',true);}}
    finally{busy.delete(identity);if(button.isConnected)button.disabled=false;}
  }
  let queueReportDay='',queueRender=0,queueRetry=false;
  function revokeQueue(){
    queueRender++;queueAt=Date.now();queueRequest=null;queueRetry=false;
    const host=document.getElementById('tb-work-queue');
    if(!host||!trainer()||account()!==queueOwner)return;
    host.querySelector('[data-work-list]').replaceChildren();
    host.querySelector('[data-work-count]').textContent='Acesso não confirmado';
    host.querySelector('[data-work-status]').textContent='Atualize a fila para verificar o acesso aos alunos.';
    host.querySelector('[data-work-refresh]').disabled=false;
    renderUpdateAlert(host,{latest:null});
  }
  window.addEventListener('team-bulls-trainer-access-unavailable',revokeQueue);
  function retryVisibleQueue(){
    if(!queueRetry||queueRequest||!trainer()||account()!==queueOwner||document.hidden||navigator.onLine===false)return;
    if(!document.querySelector('#screen-trainer.active'))return;
    // Reaproveitar agendas confirmadas e repetir só as consultas que faltaram.
    queueRetry=false;queueAt=0;
    void workQueue();
  }
  window.addEventListener('online',retryVisibleQueue);
  document.addEventListener('visibilitychange',retryVisibleQueue);
  function workQueue(force=false){
    const uid=account(),host=document.getElementById('tb-work-queue');
    if(!host)return;
    const list=host.querySelector('[data-work-list]'),count=host.querySelector('[data-work-count]');
    const status=host.querySelector('[data-work-status]'),refresh=host.querySelector('[data-work-refresh]');
    const active=trainer()&&!!uid;
    host.hidden=!active;
    if(queueOwner!==(active?uid:'')){
      queueRender++;
      queueOwner=active?uid:'';queueAt=0;queueRequest=null;queueRetry=false;
      host.open=false;
      list.replaceChildren();count.textContent='';status.textContent='';refresh.disabled=false;
      renderUpdateAlert(host,null);
    }
    if(!active)return;
    refresh.onclick=()=>void workQueue(true);
    const api=window.TeamBullsTrainerIntelligenceData;
    if(queueRequest)return queueRequest;
    if(!api?.loadDashboard)return;
    const reportDay=api.reportToday?.()||api.todayIso();
    if(!force&&queueReportDay===reportDay&&Date.now()-queueAt<60000)return;

    status.textContent='Conferindo relatórios e datas…';
    refresh.disabled=true;
    const request=Promise.resolve().then(()=>api.loadDashboard(force)).then(data=>{
      if(queueRequest!==request||account()!==uid||!trainer())return;
      if(!data)throw new Error('Fila indisponível');
      if(data.accessUnavailable){revokeQueue();return;}
      const updates=summarizeUpdates(data,api);
      renderUpdateAlert(host,updates);
      const total=paintQueue(list,data,api,updates.latest);
      const incomplete=updates.partial||data.calendarUnavailable||data.activityUnavailable;
      queueRetry=!!incomplete;
      count.textContent=incomplete?'Fila parcial':total===1?'1 pendência':total+' pendências';
      status.textContent=incomplete?'Não foi possível conferir todas as agendas e entregas. Atualize a fila para tentar novamente.':total?'':'Nenhuma pendência na fila.';
      queueReportDay=reportDay;
      queueAt=Date.now();
    }).catch(error=>{
      if(queueRequest!==request||account()!==uid||!trainer())return;
      queueRetry=true;
      status.textContent='Não foi possível atualizar. Tente novamente.';
      recordError(error,'trainer-queue',false);
    }).finally(()=>{
      if(queueRequest!==request)return;
      queueRequest=null;
      refresh.disabled=false;
    });
    queueRequest=request;
    return request;
  }
  function summarizeUpdates(data,api){
    const candidates=[],today=api.reportToday?.()||api.todayIso();
    let overdue=0,partial=false;
    for(const row of data.rows||[]){
      const student=row.student;
      if(!student?.uid||student.status==='inactive')continue;
      if(row.reportCalendar){
        if(row.reportCalendar.unavailable){partial=true;continue;}
        if(api.pendingReport){
          const item=api.pendingReport(row.reportCalendar);
          if(item){
            overdue+=item.overdue;
            candidates.push({student,...item,label:item.kind==='monthly'?'Atualização mensal pendente':'Atualização semanal pendente'});
          }
          continue;
        }
        // Older installations can still be finishing the data module update.
        const {monthly,weekly}=row.reportCalendar;
        const item=monthly?.pending?monthly:weekly?.pending?weekly:null;
        if(item){
          const kind=item===monthly?'monthly':'weekly';
          overdue+=item.overdueCount??Number(item.dueDate<(row.reportCalendar.date||today));
          candidates.push({student,kind,label:kind==='monthly'?'Atualização mensal pendente':'Atualização semanal pendente',date:item.dueDate});
        }
        continue;
      }
      const monthly=api.protocolState(row.protocolSchedule);
      if(monthly?.pending&&model().iso(monthly.nextDueDate)&&monthly.nextDueDate<=today){
        const cycles=Math.max(1,Number(monthly.pendingCycle||monthly.elapsedCycle)-Number(monthly.lastCompletedCycle||0)||1);
        overdue+=monthly.overdueCycles??Math.max(0,cycles-Number(monthly.nextDueDate===today));
        candidates.push({student,kind:'monthly',label:'Atualização mensal pendente',date:monthly.nextDueDate});
        continue;
      }
      const weekly=row.checkinSchedule;
      if(!weekly||weekly.enabled===false||!model().iso(weekly.nextDueDate))continue;
      const interval=Math.max(1,Math.min(90,Math.trunc(Number(weekly.intervalDays)||7)));
      const completed=weekly.organizerWeeklyCompletedThrough;
      const first=model().iso(completed)&&completed>=weekly.nextDueDate
        ?api.addDays(weekly.nextDueDate,(Math.floor(api.dayDiff(weekly.nextDueDate,completed)/interval)+1)*interval)
        :weekly.nextDueDate;
      if(first>today)continue;
      const elapsed=api.dayDiff(first,today);
      const date=api.addDays(first,Math.max(0,Math.floor(elapsed/interval))*interval);
      overdue+=Math.max(0,Math.ceil(elapsed/interval));
      candidates.push({student,kind:'weekly',label:'Atualização semanal pendente',date});
    }
    candidates.sort((a,b)=>b.date.localeCompare(a.date)||Number(b.kind==='monthly')-Number(a.kind==='monthly')||String(a.student.uid).localeCompare(String(b.student.uid)));
    return{latest:candidates[0]||null,overdue,partial};
  }

  function renderUpdateAlert(queue,summary){
    const screen=queue.closest?.('#screen-trainer');
    if(!screen)return;
    if(summary)screen.dataset.tbUpdateAlertReady='1';else delete screen.dataset.tbUpdateAlertReady;
    let button=document.getElementById('tb-trainer-update-alert');
    const item=summary?.latest;
    if(!item){if(button){button.hidden=true;button.onclick=null;button.replaceChildren();}return;}
    if(!document.getElementById('tb-trainer-update-alert-style')){
      const style=document.createElement('style');
      style.id='tb-trainer-update-alert-style';
      style.textContent='#screen-trainer[data-tb-update-alert-ready] :is(#trainer-protocol-alert,.protocol-due-badge){display:none!important} #tb-trainer-update-alert{display:grid;gap:5px;text-align:left;margin:12px 0 0;width:100%;min-height:44px} #tb-trainer-update-alert[hidden]{display:none!important} #tb-trainer-update-alert strong{font:800 23px/1.1 "Barlow Condensed",sans-serif;color:var(--text,#f3efeb)}';
      document.head.appendChild(style);
    }
    if(!button){
      button=document.createElement('button');button.id='tb-trainer-update-alert';button.type='button';button.className='feedback-banner trainer-protocol-alert';
      queue.insertAdjacentElement('beforebegin',button);
    }
    if(!button.firstElementChild)button.innerHTML='<strong></strong><span class="feedback-banner-text"></span><span class="feedback-banner-text" aria-live="polite"></span>';
    button.hidden=false;
    const [title,due,count]=button.children;
    title.textContent=item.label;
    due.textContent=(item.student.name||'Aluno')+' · '+item.date.split('-').reverse().join('/');
    count.textContent=summary.partial?'Total em atraso ainda não confirmado.':summary.overdue===1?'1 atualização em atraso.':summary.overdue+' atualizações em atraso.';
    const uid=queueOwner;
    button.onclick=()=>{if(account()===uid)void openWork(item);};
  }

  function paintQueue(list,data,api,latestUpdate){
    const items=[],today=api.todayIso();
    const uid=queueOwner,render=++queueRender;
    const current=node=>render===queueRender&&uid===queueOwner&&account()===uid&&trainer()&&node.isConnected&&list.contains(node);
    const roster=new Map((data.rows||[]).map(row=>[row.student.uid,row]));
    for(const report of data.activityUnavailable?[]:data.activity||[])if(report.read!==true&&roster.has(report.studentId)&&['weekly_checkin','questionnaire'].includes(report.type))items.push({student:roster.get(report.studentId).student,kind:'report',report,label:'Responder relatório recebido',date:report.submittedDate||''});
    if(latestUpdate)items.push(latestUpdate);
    for(const row of data.rows||[]){if(row.protocolSchedule?.sourceWorkoutId&&model().iso(row.protocolSchedule.startDate)){const due=api.addDays(row.protocolSchedule.startDate,56);if(api.dayDiff(today,due)<=7)items.push({student:row.student,kind:'workout',label:due<today?'Treino com 8 semanas completas':'Treino próximo de 8 semanas',date:due,workoutId:row.protocolSchedule.sourceWorkoutId});}}
    items.sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const groups=document.createDocumentFragment();
    for(const [kind,title] of [['report','Relatórios'],['monthly','Revisões mensais'],['weekly','Revisões semanais'],['workout','Treinos']]){
      const entries=items.filter(item=>item.kind===kind);
      if(!entries.length)continue;
      const section=document.createElement('section');
      section.className='trainer-work-group';
      section.innerHTML='<h3></h3><ul></ul>';
      section.querySelector('h3').textContent=title;
      const visible=section.querySelector('ul');
      for(const item of entries.slice(0,5))visible.append(workRow(item,current));
      if(entries.length>5){
        const more=document.createElement('details');
        more.className='trainer-work-more';
        more.innerHTML='<summary></summary><ul></ul>';
        more.querySelector('summary').textContent='Ver mais ('+(entries.length-5)+')';
        // O evento nativo pode chegar depois de trocar de conta ou atualizar a fila.
        // Monte somente as linhas do grupo aberto, uma vez por consulta.
        more.addEventListener('toggle',function reveal(){
          if(!more.open||!current(more))return;
          showWorkPages(more,entries,title,current);
          more.removeEventListener('toggle',reveal);
        });
        section.append(more);
      }
      groups.append(section);
    }
    list.replaceChildren(groups);
    return items.length;
  }
  function showWorkPages(more,entries,title,current){
    // As cinco primeiras pendências ficam visíveis. Mudar de faixa só troca
    // as linhas extras da lista local, sem consultar a carteira de novo.
    const list=more.querySelector('ul'),size=20,first=5;
    const pages=Math.ceil((entries.length-first)/size);
    let page=0,previous,next,range;
    function show(index){
      if(!more.open||!current(more)||index<0||index>=pages)return;
      page=index;
      const start=first+index*size,rows=document.createDocumentFragment();
      for(const item of entries.slice(start,start+size))rows.append(workRow(item,current));
      list.replaceChildren(rows);
      if(range){
        range.selectedIndex=index;
        previous.disabled=index===0;
        next.disabled=index===pages-1;
      }
    }
    if(pages>1){
      const controls=document.createElement('div'),label=title.toLocaleLowerCase('pt-BR');
      controls.className='trainer-work-pages';
      controls.innerHTML='<button class="btn-ghost" type="button">←</button><select></select><button class="btn-ghost" type="button">→</button>';
      [previous,range,next]=Array.from(controls.children);
      previous.setAttribute('aria-label',title+' anteriores');
      next.setAttribute('aria-label',(label.startsWith('revisões')?'Próximas ':'Próximos ')+label);
      range.setAttribute('aria-label','Faixa de '+label);
      for(let i=0;i<pages;i++){
        const start=first+i*size;
        range.add(new Option((start+1)+'–'+Math.min(start+size,entries.length)+' de '+entries.length,String(i)));
      }
      previous.onclick=()=>show(page-1);
      next.onclick=()=>show(page+1);
      range.onchange=()=>show(range.selectedIndex);
      more.insertBefore(controls,list);
    }
    show(0);
  }
  function workRow(item,current){
    const row=document.createElement('li');
    row.className='trainer-work-row';
    row.innerHTML='<div><strong></strong><span class="trainer-work-caption"></span><time class="trainer-work-date"></time></div><button type="button" class="btn-ghost">Abrir</button>';
    const name=item.student.name||'Aluno';
    row.querySelector('strong').textContent=name;
    row.querySelector('.trainer-work-caption').textContent=item.label;
    const date=model()?.iso(item.date)?item.date:'';
    const time=row.querySelector('time');
    if(date){
      time.dateTime=date;
      time.textContent=date.split('-').reverse().join('/');
    }else time.remove();
    const button=row.querySelector('button');
    button.setAttribute('aria-label','Abrir: '+name+' · '+item.label);
    button.onclick=async()=>{
      if(!current(button))return;
      button.disabled=true;
      try{await openWork(item);}finally{button.disabled=false;}
    };
    return row;
  }
  async function openWork(item){const uid=account();if(!uid||uid!==queueOwner||!trainer())return;try{await viewStudent(item.student.uid,item.student.name,item.student.email||'',item.student.status||'active');if(account()!==uid||!trainer()||VIEW_STUDENT?.uid!==item.student.uid)return;if(item.kind==='report'){const collection=item.report.type==='weekly_checkin'?'weeklyCheckins':'questionnaires',snapshot=await cloudGet(db.collection(collection).doc(item.report.sourceId),'abrir relatório da fila');if(account()!==uid||VIEW_STUDENT?.uid!==item.student.uid||!snapshot.exists||snapshot.data().studentId!==item.student.uid)return;if(collection==='weeklyCheckins'){WEEKLY_CHECKINS=[{...snapshot.data(),id:snapshot.id}];await viewWeeklyCheckin(snapshot.id,{source:'trainer-inbox',studentId:item.student.uid});}else{TS_QUEST_CACHE=[{...snapshot.data(),id:snapshot.id}];viewQuestionnaire(snapshot.id,true);}}else if(item.kind==='workout')openTsWorkout(item.workoutId);else{const target=item.kind==='weekly'?'trainer-checkin-state':'trainer-protocol-review-state';document.getElementById(target)?.closest('section,article,div')?.scrollIntoView({block:'center'});}}catch(error){recordError(error,'open-work-item');}}
  function entry(){const settings=document.querySelector('#screen-settings .settings-grid')||document.getElementById('screen-settings');if(settings&&!document.getElementById('tb-workflow-sync-entry')){const button=document.createElement('button');button.id='tb-workflow-sync-entry';button.className='btn-add-set';button.textContent='CENTRAL DE SINCRONIZAÇÃO E RASCUNHOS';button.onclick=()=>void open();settings.append(button);}void workQueue();}
  function install(){
    clearPreviousAccount();entry();if(typeof renderTrainer==='function'&&!renderTrainer.__tbWorkQueue){const base=renderTrainer;renderTrainer=async function(){const result=await base.apply(this,arguments);entry();return result;};renderTrainer.__tbWorkQueue=true;}
    if(typeof showToast==='function'&&!showToast.__tbWorkflowDiagnostics){const base=showToast;showToast=function(message,error){const result=base.apply(this,arguments);if(error)recordError(null,'interface');return result;};showToast.__tbWorkflowDiagnostics=true;}
    if(typeof cloudWrite==='function'&&!cloudWrite.__tbWorkflowDiagnostics){const base=cloudWrite;cloudWrite=async function(){try{return await base.apply(this,arguments);}catch(error){recordError(error,'cloud-write',false);throw error;}};cloudWrite.__tbWorkflowDiagnostics=true;}
    if(typeof alert==='function'&&!window.alert.__tbWorkflowDiagnostics){const base=window.alert;window.alert=function(){const result=base.apply(this,arguments);if(/erro|não foi|falh|recusad|permissão|indisponível/i.test(String(arguments[0]||'')))recordError(null,lastError?.stage||'interface');return result;};window.alert.__tbWorkflowDiagnostics=true;}
  }
  document.addEventListener('click',event=>{const button=event.target?.closest?.('button,[role="button"]');if(!button)return;const match=/^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\(/.exec(button.getAttribute('onclick')||'');action=match?.[1]||({'weekly-checkin-submit-button':'submitWeeklyCheckin','questionnaire-submit-button':'submitQuestionnaireAnswers','tb-payment-save':'savePayment'}[button.id])||'interface';},true);
  ['team-bulls-runtime-ready','team-bulls-student-runtime-ready','team-bulls-intelligence-ready'].forEach(name=>window.addEventListener(name,install));
  for(const name of ['team-bulls-runtime-state','team-bulls-v107-context','pageshow'])window.addEventListener(name,clearPreviousAccount);
  window.addEventListener('team-bulls-runtime-state',()=>void workQueue());
  window.TeamBullsWorkflowSync=Object.freeze({version,open,collect,copyDiagnostic:copy,recordError,dialog,workQueue});install();
})();
