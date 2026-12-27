/* Aprovação por lançamento. O registro original permanece até a decisão na nuvem. */
'use strict';
(()=>{
  if(window.TeamBullsSessionReview)return;
  const dialog='modal-session-review',week=7*86400000;
  const stamp=()=>firebase.firestore.FieldValue.serverTimestamp();
  const millis=value=>Number(value?.toMillis?.()??value?.seconds*1000);
  const stale=date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Date.now()>=Date.parse(date+'T00:00:00-03:00')+8*86400000;
  const docs=uid=>db.collection('users').doc(uid);
  const settings=uid=>docs(uid).collection('sessionReview').doc('settings');
  const changes=uid=>docs(uid).collection('sessionChanges');
  const read=ref=>withTimeout(ref.get({source:'server'}),10000,'consultar autorização de série');
  const actor=()=>MODE==='cloud'&&CURRENT_USER?.uid===auth?.currentUser?.uid?CURRENT_USER:null;
  function checkStudent(uid){
    const user=actor();
    if(!uid||uid!==user?.uid||user.role!=='student')throw new Error('A conta mudou. Abra a série novamente.');
    return user;
  }
  const canonical=value=>{
    if(value&&typeof value.toMillis==='function')return [value.seconds,value.nanoseconds];
    if(Array.isArray(value))return value.map(canonical);
    if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
    return value;
  };
  const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  async function policy(uid){
    checkStudent(uid);
    const snap=await read(settings(uid));
    const user=checkStudent(uid);
    if(!snap.exists)return null;
    if(!user.trainerId||snap.data().trainerId!==user.trainerId)throw new Error('Confira o vínculo com o treinador antes de repetir o envio.');
    return snap.data();
  }
  // A leitura da proposta é permitida antes da criação, ao contrário da
  // sessão inexistente. Repetir o mesmo toque não cria outra solicitação.
  async function propose({uid,id,key,before,proposed,at,trainerId,current}){
    const ref=changes(uid).doc(key);
    const body={sessionId:id,trainerId,before,proposed:{...proposed,reviewId:key},state:'pending',
      requestedAt:stamp(),recordedAt:firebase.firestore.Timestamp.fromMillis(at)};
    const valid=()=>{
      if(checkStudent(uid).trainerId!==trainerId||!current())throw new Error('O registro mudou. Confira a versão mais recente.');
    };
    valid();
    const row=await cloudWrite(db.runTransaction(async tx=>{
      const previous=await tx.get(ref);valid();
      if(previous.exists){
        const saved=previous.data();
        if(saved.sessionId!==id||saved.trainerId!==trainerId||!same(saved.proposed,body.proposed)){
          throw new Error('Já existe uma versão diferente. Confira as autorizações de séries.');
        }
        return saved;
      }
      tx.set(ref,body);return body;
    }),'solicitar autorização do treinador');
    valid();return row;
  }

  async function edit({uid,id,wid,eid,session,change,current}){
    const posted=millis(session.createdAt);
    // Registros comuns não fazem consultas extras. O servidor valida a janela.
    if(Number.isFinite(posted)&&Date.now()<=posted+week&&(change.date===session.date||!stale(change.date)))return null;
    const control=await policy(uid);
    if(!control)return null;
    const snap=await read(db.collection('sessions').doc(id));
    checkStudent(uid);
    const raw=snap.data();
    if(!current()||!raw||raw.userId!==uid||raw.workoutId!==wid||raw.exerciseId!==eid)throw new Error('O registro mudou. Atualize o histórico.');
    if(millis(raw.createdAt)+week>=Date.now()&&(change.date===raw.date||!stale(change.date)))return null;
    // Não autorizar sobre uma versão que o aluno não chegou a ver.
    if(raw.date!==session.date||Number(raw.week)!==Number(session.week)||String(raw.note||'')!==String(session.note||'')||
      !same(normalizePerformedSets(raw.sets)||raw.sets,normalizePerformedSets(session.sets)||session.sets))
      throw new Error('A série foi atualizada em outro aparelho. Confira o histórico antes de solicitar a correção.');
    const token='session-review-'+uid+'-'+id+'-'+stableHash(JSON.stringify(canonical(change)));
    const key=idempotentDraftId(token,'sessionChanges');
    const row=await propose({uid,id,key,before:raw,proposed:{...raw,...change},at:Date.now(),trainerId:control.trainerId,current});
    clearIdempotentDraft(token);
    return row;
  }

  // Uma recusa por prazo não deve repetir a gravação como uma edição. A fila
  // permanece intacta até a proposta exata ter confirmação do servidor.
  async function queued(entry,payload,current){
    if(!stale(entry.date)&&entry.createdAtMs+week>=Date.now())return null;
    const uid=entry.userId,id=entry.id,control=await policy(uid);
    if(!control)return null;
    const key='queue-'+id+'-'+entry.revision;
    const ref=db.collection('sessions').doc(id);
    let raw=null;
    try{raw=(await read(ref)).data()||null;}
    catch(error){
      // Regras negam a leitura de sessão inexistente. O servidor exige !exists
      // ao propor uma inclusão, impedindo substituir uma sessão já existente.
      if(!String(error?.code||'').includes('permission-denied'))throw error;
    }
    checkStudent(uid);
    if(!current())throw new Error('A fila mudou durante a conferência.');
    if(raw&&(raw.userId!==uid||raw.workoutId!==entry.workoutId||raw.exerciseId!==entry.exerciseId))
      throw new Error('O registro não corresponde a este exercício.');
    const proposed={...raw,...payload,createdAt:raw?.createdAt||payload.createdAt};
    if(raw&&same(raw,proposed))return {state:'approved',proposed:raw};
    return propose({uid,id,key,before:raw,proposed,at:entry.createdAtMs,trainerId:control.trainerId,current});
  }
  function announce(row){
    if(row.state==='pending')showToast('Solicitação salva. Acompanhe em Autorizações de séries.');
    else if(row.state==='declined')showToast('O treinador recusou esta solicitação. Confira em Autorizações de séries.',true);
    else showToast('Série já autorizada. Atualize o histórico.');
  }

  let generation=0,activeView=null;
  function checkView(){
    if(!activeView||activeView.valid())return;
    const previous=activeView;
    activeView=null;generation++;
    previous.content.replaceChildren();
    if(previous.root.classList.contains('open'))closeModal(dialog);
  }
  if(typeof window.addEventListener==='function'){
    for(const name of ['team-bulls-runtime-state','team-bulls-student-runtime-ready','pageshow'])window.addEventListener(name,checkView);
    document.addEventListener('visibilitychange',checkView);
    document.addEventListener('click',checkView,true);
  }
  const element=(tag,label,cls='')=>{
    const el=document.createElement(tag);el.className=cls;el.textContent=label;return el;
  };
  function describe(record){
    const sets=record.sets.map((s,i)=>String(i+1)+' · '+(s.weight??'—')+' kg × '+(s.reps??'—')+(s.unit==='seconds'?' s':' reps')).join('   /   ');
    return [fmt(record.date)+' · Semana '+record.week,record.performedExerciseName||record.exerciseName,sets,record.note].filter(Boolean).join('\n');
  }
  async function open(){
    const user=actor(),trainer=user?.role==='trainer',uid=trainer?VIEW_STUDENT?.uid:user?.uid;
    if(!uid||(!trainer&&user.role!=='student')){showToast('Entre na sua conta para consultar as autorizações.',true);return;}
    const root=document.getElementById(dialog),content=document.getElementById('session-review-body'),sequence=++generation;
    const actorId=user.uid,role=user.role;
    const revision=typeof AUTH_STATE_REVISION==='undefined'?null:AUTH_STATE_REVISION;
    const valid=()=>sequence===generation&&root.classList.contains('open')&&actor()?.uid===actorId&&actor()?.role===role&&
      (revision===null||AUTH_STATE_REVISION===revision)&&(!trainer||VIEW_STUDENT?.uid===uid);
    const guard=()=>{if(!valid())throw new Error('A conta ou o aluno mudou.');};
    const message=element('p','Conferindo autorizações…','plan-help');
    message.setAttribute('role','status');content.replaceChildren(message);
    if(openModal(dialog)===false){content.replaceChildren();return;}
    activeView={root,content,valid};
    const action=(caption,task,cls='btn-ghost')=>{
      const button=element('button',caption,cls);button.type='button';
      button.onclick=async()=>{
        if(!valid()||button.disabled)return;
        button.disabled=true;
        try{await task();if(valid())await open();}
        catch(error){if(valid()){button.disabled=false;showToast(error?.reviewMessage||'Não foi possível confirmar. Atualize as autorizações antes de tentar novamente.',true);}}
      };
      return button;
    };
    const refresh=action('ATUALIZAR',async()=>{});
    try{
      const list=changes(uid);
      let pending=list.where('state','==','pending');
      if(trainer)pending=pending.where('trainerId','==',user.uid);
      const [control,requests,recent]=await Promise.all([read(settings(uid)),read(pending),trainer?null:read(list.orderBy('requestedAt','desc').limit(15))]);
      guard();
      const enabled=control.exists&&control.data().trainerId===(trainer?user.uid:user.trainerId);
      message.textContent=enabled?'Depois de sete dias, cada alteração exige aprovação. Para a primeira anotação vale a data do treino. Para edições vale a data do registro.':'A autorização de séries antigas ainda não está ativa.';
      if(trainer&&!enabled){
        const label=element('label','','plan-help');
        const box=document.createElement('input');box.type='checkbox';
        label.append(box,' Confirmei que o aluno atualizou todos os aparelhos e sincronizou as séries antigas.');
        const activate=action('ATIVAR AUTORIZAÇÕES PARA ESTE ALUNO',async()=>{
          const status=await read(docs(uid).collection('syncHealth'));
          guard();
          if(!box.checked||status.docs.some(d=>d.data().setsPending!==0||d.data().setsFailed!==0)){
            throw {reviewMessage:'Há séries pendentes ou sem confirmação. Confira a Central de saúde antes de ativar.'};
          }
          await cloudWrite(settings(uid).set({trainerId:user.uid,enabledAt:stamp(),migrationConfirmed:true}),'ativar autorizações de séries');
        },'btn-primary');
        activate.disabled=true;box.onchange=()=>{activate.disabled=!box.checked;};content.append(label,activate);
      }
      const rows=[...requests.docs,...(recent?.docs||[]).filter(doc=>doc.data().state!=='pending')];
      if(!rows.length)content.append(element('p','Nenhuma solicitação para conferir.','plan-help'));
      for(const doc of rows){
        const row=doc.data();
        if(row.proposed?.userId!==uid)continue;
        const panel=element('section','','trainer-checkin-schedule');
        const state={pending:'AGUARDANDO AUTORIZAÇÃO',declined:'RECUSADA',approved:'APROVADA'}[row.state];
        panel.append(element('strong',state,'form-label'),element('h3',row.proposed.exerciseName||'Registro de série'));
        const when=millis(row.recordedAt);
        if(Number.isFinite(when)){
          const delayed=!row.before&&when<Date.parse(row.proposed.date+'T00:00:00-03:00')+8*86400000;
          panel.append(element('p',(delayed?'Aguardava sincronização · ':'')+'Registro informado pelo aparelho em '+new Date(when).toLocaleString('pt-BR'),'plan-help'));
        }
        if(row.before)panel.append(element('p','Anterior\n'+describe(row.before),'plan-help'));
        panel.append(element('p',(row.before?'Correção pedida':'Primeiro lançamento')+'\n'+describe(row.proposed),'plan-help'));
        if(trainer&&row.state==='pending'&&row.trainerId===user.uid){
          function decide(state){
            return cloudWrite(db.runTransaction(async transaction=>{
              const snapshot=await transaction.get(doc.ref);
              guard();
              const latest=snapshot.data();
              if(!latest||latest.state!=='pending'||!same(latest.proposed,row.proposed))throw {reviewMessage:'Esta solicitação mudou. Toque em Atualizar.'};
              if(state==='approved')transaction.set(db.collection('sessions').doc(row.sessionId),row.proposed);
              transaction.update(doc.ref,{state,decidedAt:stamp()});
            }),'confirmar decisão sobre séries');
          }
          panel.append(action('APROVAR REGISTRO',()=>decide('approved'),'btn-primary'),action('RECUSAR',()=>decide('declined')));
        }
        content.append(panel);
      }
      content.append(refresh);
    }catch{if(valid()){message.textContent='Não foi possível conferir agora. Verifique sua conexão.';content.append(refresh);}}
  }
  window.TeamBullsSessionReview=Object.freeze({open,edit,queued,announce});
})();
