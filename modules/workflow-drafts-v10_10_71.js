/* Recovery of explicitly edited fields, scoped to account + student + entity. */
(()=>{
  'use strict';if(window.TeamBullsWorkflowDrafts)return;
  const version='10.10.71-workflowdrafts9',states=new Map(),fileCache=new WeakMap();
  const ids=new Set(['modal-workout','modal-day','modal-exercise','modal-prescription','modal-session','modal-edit-session','modal-meal','modal-diet','modal-diet-variant','modal-weekly-checkin','modal-answer-quest','modal-trainer-payment','modal-feedback']);
  const store=()=>window.TeamBullsWorkflowStorage,model=()=>window.TeamBullsWorkflowModel;
  const value=fn=>{try{return fn()||'';}catch{return'';}};
  function scope(id){
    const owner=store()?.owner();if(!owner)return null;
    const trainer=value(()=>CURRENT_USER.role)==='trainer',subject=trainer?String(value(()=>VIEW_STUDENT.uid)||owner):owner;
    const workout=value(()=>VIEW_STUDENT_WORKOUT.id)||value(()=>CUR_WORKOUT),diet=value(()=>CURRENT_DIET_ID),variant=value(()=>CURRENT_DIET_VARIANT_ID);
    let entity='',route={modal:id,subject,workout,diet,variant};
    if(id==='modal-workout')entity=String(value(()=>EDIT_W)||'new');
    if(id==='modal-day')entity=String(workout)+'|'+String(value(()=>EDIT_DAY_NAME)||'new');
    if(id==='modal-exercise')entity=String(workout)+'|'+String(value(()=>EDIT_EXERCISE_ID)||'new')+'|'+String(value(()=>VIEW_STUDENT_DAY)||value(()=>CUR_DAY));
    if(id==='modal-prescription')entity=String(value(()=>PLAN_EDIT_WID))+'|'+String(value(()=>PLAN_EDIT_EID));
    if(id==='modal-session')entity=String(value(()=>SESSION_WID))+'|'+String(value(()=>SESSION_EID));
    if(id==='modal-edit-session')entity=String(value(()=>EDIT_SESSION_WID))+'|'+String(value(()=>EDIT_SESSION_EID))+'|'+String(value(()=>EDIT_SESSION_ID));
    if(id==='modal-meal')entity=String(diet)+'|'+String(variant)+'|'+String(value(()=>EDIT_MEAL_ID)||'new');
    if(id==='modal-diet')entity=String(value(()=>EDIT_DIET_PLAN_ID)||'new');
    if(id==='modal-diet-variant')entity=String(diet)+'|'+String(value(()=>EDIT_DIET_VARIANT_ID)||'new');
    if(id==='modal-weekly-checkin')entity=String(value(()=>WEEKLY_CHECKIN_REQUEST.documentKey)||value(()=>WEEKLY_CHECKIN_REQUEST.requestKey));
    if(id==='modal-answer-quest')entity=String(value(()=>CUR_ANSWER_QUEST_ID));
    if(id==='modal-trainer-payment'){const context=window.TeamBullsTrainerHub?.paymentDraftContext?.();entity=context?.existing?String(context.id):'new';route.payment=context;route.subject=context?.existing?context.studentId:owner;}
    if(id==='modal-feedback')entity=String(value(()=>VIEW_STUDENT.uid))+'|feedback';
    if(!entity||entity==='|')return null;route.entity=entity;
    return{owner,subject:route.subject||subject,kind:'draft',id:id+'|'+entity,route};
  }
  const same=(a,b)=>a&&b&&a.owner===b.owner&&a.subject===b.subject&&a.id===b.id;
  function controls(modal){return[...modal.querySelectorAll('input,select,textarea')].filter(el=>!el.closest('[data-workflow-draft-bar],.tb-workspace-foods,#tb-meal-portion-tool')&&!['password','file','hidden','button','submit','reset'].includes(el.type)&&!el.disabled&&!el.readOnly);}
  function identity(el,index){
    // Mantém a posição do rascunho antigo mesmo quando a data automática sai da lista editável.
    if(el.matches?.('#quest-answer-form textarea[data-qi]'))return 'position:'+el.dataset.qi;
    const row=el.closest('.performed-set-row,.plan-set-row');if(row){const rows=[...row.parentElement.querySelectorAll('.performed-set-row,.plan-set-row')];return 'row:'+rows.indexOf(row)+'|field:'+(el.dataset.f||Object.keys(el.dataset).join('|')||index);}return (el.id||el.getAttribute('data-weekly-question')!==null)?'id:'+el.id+'|weekly:'+el.getAttribute('data-weekly-question'):el.getAttribute('data-question-index')!==null?'question:'+el.getAttribute('data-question-index'):'position:'+index;}
  function controlLabel(el){return String(el.closest('.quest-answer-item,.form-group,label')?.querySelector('label,.form-label')?.textContent||'').trim().slice(0,180);}
  function fields(modal){return controls(modal).map((el,index)=>({key:identity(el,index),type:el.type||el.tagName,label:controlLabel(el),value:el.type==='checkbox'||el.type==='radio'?!!el.checked:String(el.value||'').slice(0,30000)}));}
  function recoverableWeight(value){
    const match=/^(\d{1,3}(?:[.,]\d+)?)(?:\s*kg)?$/i.exec(String(value??'').normalize('NFKC').trim());
    const weight=Number(match?.[1].replace(',','.'));
    return weight>=20&&weight<=500?String(weight):'';
  }
  function weeklyDraftFields(stored,elements){
    const weight=elements.find(el=>el.id==='weekly-checkin-weight'&&el.hasAttribute('data-weekly-question'));
    if(!weight)return stored;
    const key=identity(weight,elements.indexOf(weight));
    if(stored.some(field=>field.key===key))return stored;
    const oldWeightKey='id:weekly-checkin-weight|weekly:null';
    const oldAnswerKey='id:|weekly:'+weight.getAttribute('data-weekly-question');
    const oldWeight=stored.find(field=>field.key===oldWeightKey&&field.type==='number');
    const oldAnswer=stored.find(field=>field.key===oldAnswerKey&&field.type==='textarea'&&/^\d+\.\s+peso atual\b/i.test(field.label));
    const recovered=recoverableWeight(oldAnswer?.value)||recoverableWeight(oldWeight?.value);
    if(!recovered)return stored;
    return [...stored.filter(field=>field!==oldWeight&&field!==oldAnswer),{key,type:weight.type,label:controlLabel(weight),value:recovered}];
  }
  function photoFiles(id){
    const list=id==='modal-weekly-checkin'?value(()=>WEEKLY_CHECKIN_FILES):id==='modal-answer-quest'?value(()=>QUESTIONNAIRE_REPORT_FILES):[];
    return Array.isArray(list)?list.map((file,index)=>file instanceof Blob?{file,index,id:(id==='modal-weekly-checkin'?'weekly-photo-':'report-photo-')+index}:null).filter(Boolean):[];
  }
  async function optimize(file){
    if(fileCache.has(file))return fileCache.get(file);
    const task=(async()=>{
      if(typeof compressImageFile==='function'){
        const url=await compressImageFile(file,1280,.78,850000),result=await fetch(url);return new File([await result.blob()],String(file.name||'foto').replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'});
      }
      if(file.size>2*1024*1024)throw new Error('photo recovery unavailable');return file;
    })();
    fileCache.set(file,task);
    try{return await task;}
    catch(error){
      // Uma interrupção na compressão não invalida o arquivo selecionado.
      if(fileCache.get(file)===task)fileCache.delete(file);
      throw error;
    }
  }
  function status(state,message,error=false){if(!state.bar?.isConnected)return;const output=state.bar.querySelector('[data-draft-status]');output.textContent=message;output.dataset.error=error?'1':'0';}
  async function save(state,retryPhoto=true){
    if(state.restoring||!same(state.scope,scope(state.id))||!store())return false;
    clearTimeout(state.timer);const revision=++state.revision,snapshot=fields(state.modal),photos=photoFiles(state.id),files=[];let incomplete=false;
    try{for(const item of photos){try{files.push({id:item.id,blob:await optimize(item.file),name:item.file.name||'foto.jpg'});}catch{incomplete=true;}}}catch{incomplete=true;}
    if(revision!==state.revision||!same(state.scope,scope(state.id)))return false;
    const backupRevision=window.TeamBullsCloudDrafts?.revision(state.scope)||'';
    const result=await store().put(state.scope,{backupRevision,fields:snapshot,files,route:{...state.scope.route,...(state.id==='modal-trainer-payment'?{payment:window.TeamBullsTrainerHub?.paymentDraftContext?.()}:{} )},shape:{sets:state.modal.querySelectorAll('.performed-set-row').length,prescription:state.modal.querySelectorAll('.plan-set-row').length},mediaRequired:incomplete});
    if(revision!==state.revision||!same(state.scope,scope(state.id)))return false;
    if(result.ok){
      clearQuick(state);state.hasDraft=true;
      state.bar.querySelector('[data-draft-recover]').hidden=true;
      state.bar.querySelector('[data-draft-discard]').hidden=true;
      connect(state);
      if(backupRevision)window.TeamBullsCloudDrafts?.queue(state.scope);
    }
    if(incomplete&&retryPhoto&&result.ok){
      // Uma única nova tentativa. Uma edição, troca de pedido ou confirmação cancela a anterior.
      const session=value(()=>AUTH_STATE_REVISION);
      state.timer=setTimeout(()=>{
        if(states.get(state.id)!==state||state.revision!==revision||state.closed||document.hidden||
          !state.modal.classList.contains('open')||session!==value(()=>AUTH_STATE_REVISION)||!same(state.scope,scope(state.id)))return;
        const current=photoFiles(state.id);
        if(current.length!==photos.length||current.some((item,i)=>item.file!==photos[i].file||item.index!==photos[i].index))return;
        void save(state,false);
      },1800);
    }
    state.dirty=!result.ok;status(state,result.ok?(incomplete||!result.media?'Texto guardado no aparelho. Se reabrir, selecione novamente as fotos que não foram recuperadas.':'Rascunho guardado neste aparelho · '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})):'Não foi possível guardar o rascunho neste aparelho.',!result.ok);return result.ok;
  }
  function quickKey(scope){return 'team_bulls_set_draft_'+JSON.stringify([scope.owner,scope.subject,scope.id]);}
  function clearQuick(state){if(state.id==='modal-session')try{localStorage.removeItem(quickKey(state.scope));}catch{}}
  function keepQuick(state){
    if(state.id!=='modal-session'||state.restoring||!same(state.scope,scope(state.id)))return;
    try{localStorage.setItem(quickKey(state.scope),JSON.stringify({updatedAt:Date.now(),fields:fields(state.modal),shape:{sets:state.modal.querySelectorAll('.performed-set-row').length}}));}catch{}
  }
  function latestDraft(state,record){
    if(state.id!=='modal-session')return record;
    try{const quick=JSON.parse(localStorage.getItem(quickKey(state.scope)));
      if(quick&&Array.isArray(quick.fields)&&quick.updatedAt>(record?.updatedAt||0)&&Date.now()-quick.updatedAt<90*86400000)return quick;
    }catch{}
    return record;
  }
  function schedule(state){
    if(state.restoring)return;
    state.generation++;state.revision++;keepQuick(state);state.dirty=true;
    status(state,'Guardando rascunho…');
    window.TeamBullsCloudDrafts?.pending?.(state.scope);
    clearTimeout(state.timer);state.timer=setTimeout(()=>void save(state),300);
  }
  function resetReportSlots(state){
    const weekly=state.id==='modal-weekly-checkin';
    if(!weekly&&state.id!=='modal-answer-quest')return;
    // Also invalidate previews still being decoded on a slow device.
    const files=weekly?value(()=>WEEKLY_CHECKIN_FILES):value(()=>QUESTIONNAIRE_REPORT_FILES);
    if(Array.isArray(files))files.fill(null);
    if(weekly&&typeof clearWeeklyCheckinPreviews==='function')clearWeeklyCheckinPreviews();
    if(!weekly&&typeof resetQuestionnaireReportPhotos==='function')resetQuestionnaireReportPhotos();
    const prefix=weekly?'weekly-photo-':'report-photo-',bulk=weekly?'tb-weekly-bulk-':'tb-questionnaire-bulk-';
    for(let i=0;i<6;i++){
      const input=state.modal.querySelector('#'+prefix+i),preview=state.modal.querySelector('#'+prefix+'preview-'+i);
      if(input)input.value='';
      if(preview){preview.removeAttribute('src');preview.classList.remove('active');delete preview.dataset.tbPhotoPreparing;}
    }
    const picker=state.modal.querySelector('#'+bulk+'input'),label=state.modal.querySelector('#'+bulk+'status');
    if(picker)picker.value='';
    if(label)label.textContent='Confira as fotos recuperadas abaixo.';
  }
  function restoreFile(state,item){
    const input=document.getElementById(item.id);
    if(!input||!state.modal.contains(input)||!(item.blob instanceof Blob))return false;
    const file=new File([item.blob],item.name,{type:item.blob.type||'image/jpeg'});
    try{
      const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
      if(input.files?.length===1){input.dispatchEvent(new Event('change',{bubbles:true}));return true;}
    }catch{}
    // WebKit versions that cannot assign FileList can still use the normal preview handler.
    const match=/^(weekly|report)-photo-([0-5])$/.exec(input.id);
    const preview=match?.[1]==='weekly'?value(()=>previewWeeklyCheckinPhoto):value(()=>previewQuestionnaireReportPhoto);
    if(!match||typeof preview!=='function')return false;
    preview(Number(match[2]),{target:{files:[file]}});return true;
  }
  async function restore(state,record){
    if(!same(state.scope,scope(state.id))||!state.modal.classList.contains('open'))return false;state.restoring=true;let skipped=0;
    try{
      const apply=()=>{
        const elements=controls(state.modal),stored=record.fields||[];
        const saved=state.id==='modal-weekly-checkin'?weeklyDraftFields(stored,elements):stored;
        for(const field of saved){
          const el=elements.find((item,index)=>identity(item,index)===field.key);
          const legacyLoad=field.type==='number'&&el?.matches?.('input[data-f="w"][inputmode="decimal"]');
          if(!el||controlLabel(el)!==field.label||(!legacyLoad&&field.type!==(el.type||el.tagName))){skipped++;continue;}
          if(['checkbox','radio'].includes(el.type))el.checked=!!field.value;else el.value=field.value;
          el.dispatchEvent(new Event('input',{bubbles:true}));
          el.dispatchEvent(new Event('change',{bubbles:true}));
        }
      };
      apply();
      if(record.shape?.sets&&['modal-session','modal-edit-session'].includes(state.id)&&typeof addSetRow==='function'){for(let i=state.modal.querySelectorAll('.performed-set-row').length;i<Math.min(60,record.shape.sets);i++)(state.id==='modal-edit-session'?addEditSetRow:addSetRow)('','');apply();}
      if(record.shape?.prescription&&state.id==='modal-prescription'&&typeof addPrescriptionSetRow==='function'){for(let i=state.modal.querySelectorAll('.plan-set-row').length;i<Math.min(60,record.shape.prescription);i++)addPrescriptionSetRow();apply();}
      if(!same(state.scope,scope(state.id)))return false;
      resetReportSlots(state);
      for(const file of record.files||[]){try{if(!restoreFile(state,file))skipped++;}catch{skipped++;}}
      if(record.route?.payment)window.TeamBullsTrainerHub?.restorePaymentDraft?.(record.route.payment);
      state.bar.querySelector('[data-draft-recover]').hidden=true;status(state,skipped||record.mediaRequired?'Rascunho recuperado. Confira os campos atualizados e as seis fotos antes de enviar.':'Rascunho recuperado. Confira antes de salvar ou enviar.');return true;
    }finally{state.restoring=false;}
  }
  async function recoverLocal(state,record){
    if(state.dirty||state.closed||states.get(state.id)!==state)return;
    state.generation++;
    const generation=++state.revision;
    if(!await restore(state,record)||state.revision!==generation)return;
    state.bar.querySelector('[data-draft-discard]').hidden=true;
    // Drafts saved before cloud backups were introduced have no revision.
    // Preserve their original field keys and files even when the form changed.
    if(record.backupRevision||!same(state.scope,scope(state.id)))return;
    const backupRevision=window.TeamBullsCloudDrafts?.revision(state.scope);
    if(!backupRevision)return;
    const result=await store().put(state.scope,{...record,backupRevision});
    if(result.ok&&generation===state.revision&&same(state.scope,scope(state.id))){
      clearQuick(state);window.TeamBullsCloudDrafts.queue(state.scope);
    }
  }
  function connect(state){
    const {scope:context,id,bar,modal}=state;
    const current=()=>!state.closed&&states.get(id)===state&&bar.isConnected&&modal.classList.contains('open')&&same(context,scope(id));
    if(!current())return;
    window.TeamBullsCloudDrafts?.attach(context,bar,{
      current,dirty:()=>state.dirty,edited:()=>state.dirty||!!state.hasDraft||state.revision>0,
      // Salvar após perder o foco não é uma nova edição. Só alterações no
      // formulário devem interromper a recuperação de fotos em andamento.
      generation:()=>state.generation,
      save:()=>state.dirty?save(state):Promise.resolve(!!state.hasDraft),
      apply:async record=>{
        if(!current())return false;
        clearTimeout(state.timer);state.revision++;
        if(!await restore(state,record))return false;
        clearQuick(state);state.dirty=false;state.hasDraft=true;
        bar.querySelector('[data-draft-discard]').hidden=true;
        return true;
      }
    });
  }
  function connectCloud(){for(const state of states.values())connect(state);}
  async function attach(id){
    const modal=document.getElementById(id),context=scope(id);if(!modal?.classList.contains('open')||!context)return;
    const previous=states.get(id);if(previous&&!previous.closed&&same(previous.scope,context)&&previous.bar?.isConnected){connect(previous);return;}
    if(previous){clearTimeout(previous.timer);previous.bar?.remove();}
    const state={id,modal,scope:context,revision:0,generation:0,dirty:false,restoring:false};states.set(id,state);
    const bar=document.createElement('section');bar.dataset.workflowDraftBar='1';bar.className='tb-workflow-draft';bar.innerHTML='<span data-draft-status role="status">Rascunho automático neste aparelho</span><button type="button" data-draft-recover hidden>RECUPERAR</button><button type="button" data-draft-discard hidden>DESCARTAR</button>';state.bar=bar;
    (modal.querySelector('.modal-title')||modal.querySelector('.modal-sheet')?.firstElementChild)?.insertAdjacentElement('afterend',bar);
    const record=latestDraft(state,await store()?.get(context));if(!same(context,scope(id))||states.get(id)!==state)return;
    state.hasDraft=!!record;connect(state);
    if(!record||state.revision)return;
    if(model()?.stable(record.fields)===model()?.stable(fields(modal))&&!record.files?.length){
      if(!record.backupRevision){clearQuick(state);await store().remove(context);}
      return;
    }
    status(state,'Há um rascunho de '+new Date(record.updatedAt).toLocaleString('pt-BR')+'. Confira antes de recuperar.');
    const recover=bar.querySelector('[data-draft-recover]'),discard=bar.querySelector('[data-draft-discard]');recover.hidden=discard.hidden=false;
    recover.onclick=()=>void recoverLocal(state,record);
    discard.onclick=async()=>{if(!same(context,scope(id))||!confirm(record.backupRevision?'Descartar o rascunho deste aparelho e a cópia correspondente na nuvem? Os envios confirmados serão mantidos.':'Descartar somente este rascunho do aparelho? Os registros salvos na conta serão mantidos.'))return;await confirmed(id);recover.hidden=discard.hidden=true;status(state,'Rascunho descartado.');};
  }
  async function confirmed(id){
    const state=states.get(id);if(!state||state.scope.owner!==store()?.owner())return;
    clearTimeout(state.timer);state.generation++;state.revision++;state.dirty=false;state.hasDraft=false;clearQuick(state);
    await store().remove(state.scope);void window.TeamBullsCloudDrafts?.clear(state.scope);
    state.bar.querySelector('[data-backup]')?.remove();
  }
  async function confirmedReport(kind,entity,uid,startedAt){
    if(!uid||uid!==store()?.owner()||!entity||!Number.isFinite(startedAt))return;
    const id=kind==='q'?'modal-answer-quest':'modal-weekly-checkin';
    const context={owner:uid,subject:uid,kind:'draft',id:id+'|'+entity};
    const record=await store().get(context,{requireRead:true}).catch(()=>null),state=states.get(id);
    if(!record||record.updatedAt>startedAt||uid!==store()?.owner()||
      (state&&same(state.scope,context)&&(state.dirty||state.modal.classList.contains('open'))))return;
    // A leitura e a remoção podem ser intercaladas com uma edição de outra aba.
    if(await store().remove(context,{expectedDraft:record}))void window.TeamBullsCloudDrafts?.clear(context);
  }
  function install(){
    if(typeof openModal==='function'&&!openModal.__tbWorkflowDrafts){const base=openModal;openModal=function(id){const result=base.apply(this,arguments);if(ids.has(id))setTimeout(()=>void attach(id),0);return result;};openModal.__tbWorkflowDrafts=true;}
    if(typeof closeModal==='function'&&!closeModal.__tbWorkflowDrafts){const base=closeModal;closeModal=function(id){const state=states.get(id);if(state?.dirty)void save(state);const result=base.apply(this,arguments);if(state&&!state.modal.classList.contains('open'))state.closed=true;return result;};closeModal.__tbWorkflowDrafts=true;}
    for(const id of ids)if(document.getElementById(id)?.classList.contains('open'))void attach(id);
  }
  document.addEventListener('input',event=>{const modal=event.target?.closest?.('.modal-backdrop.open'),state=modal&&states.get(modal.id);if(state&&!event.target.closest('[data-workflow-draft-bar]'))schedule(state);},true);
  document.addEventListener('change',event=>{const modal=event.target?.closest?.('.modal-backdrop.open'),state=modal&&states.get(modal.id);if(state&&!event.target.closest('[data-workflow-draft-bar]'))schedule(state);},true);
  const flush=()=>{for(const state of states.values())if(state.dirty)void save(state);};window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  ['team-bulls-runtime-ready','team-bulls-student-runtime-ready','team-bulls-intelligence-ready'].forEach(name=>window.addEventListener(name,install));
  window.TeamBullsWorkflowDrafts=Object.freeze({version,attach,confirmed,confirmedReport,connectCloud,flush,restore:(id,record)=>states.has(id)?restore(states.get(id),record):false});install();
})();
