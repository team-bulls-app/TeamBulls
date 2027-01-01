/* Private backups. Acknowledgements and deferred removals live beside the local draft.
   The trainer's health panel only receives aggregate counters, never this payload. */
(()=>{
  'use strict';
  if(window.TeamBullsCloudDrafts)return;
  const storage=()=>window.TeamBullsWorkflowStorage;
  const key=s=>JSON.stringify([s.owner,s.subject,s.id]);
  const meta=s=>({...s,kind:'draft-sync'});
  const local=s=>({...s,kind:'draft'});
  // A reserva de texto pode estar desatualizada depois da suspensão do aparelho.
  const readLocal=scope=>storage().get(scope,{requireRead:true});
  const timers=new Map(),flights=new Map(),views=new Map(),conflicts=new Map();
  const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
  const hash=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
  function stamp(){
    try{return hex(crypto.getRandomValues(new Uint8Array(16)));}catch{return '';}
  }
  const ttl=90*86400000;
  const valid=s=>{
    try{
      return !!s&&s.owner===storage()?.owner()&&CURRENT_USER.uid===s.owner&&!!s.subject&&
        (MODE==='cloud'||(MODE==='local'&&CURRENT_USER.offlineRegistered===true)||(typeof ACCESS_MODE!=='undefined'&&ACCESS_MODE==='offline-registered'))&&
        (CURRENT_USER.role==='trainer'||(CURRENT_USER.role==='student'&&s.subject===s.owner))&&
        !/[\/]/.test(s.owner+s.subject)&&/^modal-(workout|day|exercise|prescription|session|edit-session|meal|diet|diet-variant|weekly-checkin|answer-quest|trainer-payment|feedback)\|./.test(s.id);
    }catch{return false;}
  };
  function online(s){
    try{return valid(s)&&MODE==='cloud'&&navigator.onLine!==false&&auth.currentUser?.uid===s.owner&&!!db?.runTransaction;}catch{return false;}
  }
  function check(s){if(!online(s))throw Error('account-offline');}
  async function reference(s){
    const item=await hash(new TextEncoder().encode(key(s)));check(s);
    // Account deletion recursively removes this student's private subcollections.
    return db.collection('users').doc(s.subject).collection('draftOwners').doc(s.owner).collection('items').doc(item);
  }
  const changed=()=>window.dispatchEvent(new CustomEvent('team-bulls-draft-sync'));
  function show(s,text,retry=false){
    const view=views.get(key(s));
    if(valid(s)&&view?.current()){
      view.message.textContent=text;
      view.retry.hidden=!retry;
    }
  }
  const saved=s=>s.id.startsWith('modal-feedback|')?'Texto na nuvem · vídeos ficam neste aparelho':'Backup confirmado na nuvem';
  function pending(s){
    if(!conflicts.has(key(s)))show(s,online(s)?'Backup pendente':'Backup pendente · aguardando conexão');
  }
  function cancelTimer(id){
    clearTimeout(timers.get(id)?.handle);timers.delete(id);
  }
  function schedule(s,delay=1800,backoff=false){
    if(!valid(s))return;
    const id=key(s);cancelTimer(id);
    const handle=setTimeout(()=>{timers.delete(id);void sync(s);},delay);
    timers.set(id,{handle,backoff});
  }
  function queue(s){
    if(!valid(s))return;
    changed();
    if(conflicts.has(key(s)))return;
    pending(s);schedule(s);
  }
  async function prepare(s,record){
    const payload=JSON.stringify({fields:record.fields.map(({key,type,label,value})=>({key,type,label,value})),
      shape:record.shape,mediaRequired:!!record.mediaRequired,payment:record.route?.payment});
    if(new TextEncoder().encode(payload).length>800000)throw Error('too-large');
    const photos={},media=[];
    for(const file of record.files||[]){
      const slot=/^(?:weekly|report)-photo-([0-5])$/.exec(file.id)?.[1];
      if(!slot||!file.blob?.size||file.blob.size>900000||file.blob.type!=='image/jpeg')throw Error('invalid-photo');
      const bytes=new Uint8Array(await file.blob.arrayBuffer());
      photos[slot]=await hash(bytes);check(s);
      media.push({slot,hash:photos[slot],bytes});
    }
    return {payload,photos,media};
  }
  async function transfer(s,base,record){
    const ref=await reference(s),data=record?await prepare(s,record):null;
    check(s);
    return db.runTransaction(async tx=>{
      const snapshot=await tx.get(ref);check(s);
      const old=snapshot.exists?snapshot.data():null;
      if(record&&old?.revision===record.backupRevision)return null;
      if(old&&old.revision!==base){
        // An unobserved revision belongs to another device. Never overwrite or
        // discard it in a background task, even if the client clock is ahead.
        return old;
      }
      if(!record){
        if(old){for(const slot of Object.keys(old.photos))tx.delete(ref.collection('media').doc(slot));tx.delete(ref);}
        return null;
      }
      if(record.mediaRequired&&Object.keys(old?.photos||{}).length)throw Error('incomplete');
      tx.set(ref,{revision:record.backupRevision,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),payload:data.payload,photos:data.photos});
      for(const item of data.media)if(old?.photos?.[item.slot]!==item.hash){
        tx.set(ref.collection('media').doc(item.slot),{hash:item.hash,photo:firebase.firestore.Blob.fromUint8Array(item.bytes)});
      }
      for(const slot of Object.keys(old?.photos||{}))if(!data.photos[slot])tx.delete(ref.collection('media').doc(slot));
      return null;
    });
  }
  // Serialize mutations of an individual draft; other forms remain usable.
  function serial(s,task){
    const id=key(s),previous=flights.get(id)||Promise.resolve();
    const promise=previous.catch(()=>{}).then(task).finally(()=>{if(flights.get(id)===promise)flights.delete(id);});
    flights.set(id,promise);return promise;
  }
  async function sync(s,override){
    if(!online(s))return;
    return serial(s,async()=>{
      if(!online(s))return;
      let info,record;
      try{
        info=await readLocal(meta(s));
        record=info?.removing?null:await readLocal(local(s));
      }catch{
        if(valid(s)){
          show(s,'Leitura do aparelho interrompida · backup pendente',true);
          if(online(s)&&!timers.has(key(s)))schedule(s,90000,true);
        }
        return;
      }
      if(!online(s)||(!info?.removing&&!record?.backupRevision))return;
      const revision=record?.backupRevision;
      if(record&&revision===info?.ack&&override===undefined)return;
      try{
        const other=await transfer(s,override??info?.ack,record);
        if(!valid(s))return;
        if(!record){
          await storage().remove(meta(s));
          if(other)offer(s,other);
          schedule(s,100);return;
        }
        if(other){
          await storage().put(meta(s),{ack:info?.ack,failed:true});
          conflicts.set(key(s),other.revision);offer(s,other,true);return;
        }
        if(!(await storage().put(meta(s),{ack:revision})).ok)throw Error('ack');
        conflicts.delete(key(s));
        const view=views.get(key(s));
        if(view?.current())view.actions.hidden=true;
        if((await storage().get(local(s)))?.backupRevision===revision){
          if(!view?.dirty())show(s,record.mediaRequired?'Texto na nuvem · confira as fotos':saved(s));
        }
        else schedule(s);
      }catch(error){
        if(!valid(s))return;
        await storage().put(meta(s),{ack:info?.ack,removing:!!info?.removing,failed:true});
        const permanent=['invalid-photo','too-large','incomplete'].includes(error.message);
        show(s,permanent?'Backup incompleto · confira o tamanho e as fotos':'Backup pendente · nova tentativa automática',!permanent);
        if(!permanent&&online(s)&&!timers.has(key(s)))schedule(s,90000,true);
      }finally{changed();}
    });
  }
  async function clear(s){
    if(!valid(s))return;
    const id=key(s);cancelTimer(id);
    views.delete(id);conflicts.delete(id);
    // Don't block the form or confirmation on a slow network.
    void serial(s,async()=>{
      const info=await readLocal(meta(s));
      if(!valid(s))return;
      const replacement=await readLocal(local(s));
      if(replacement||!valid(s))return;
      if(!info?.ack){await storage().remove(meta(s));changed();return;}
      await storage().put(meta(s),{ack:info.ack,removing:true});changed();schedule(s,0);
    }).catch(()=>{});
  }
  async function recover(s,revision,view){
    if(!view.current())return;
    if(!online(s)){show(s,'Reconecte para recuperar a cópia da nuvem.',true);return;}
    if(view.edited()&&!confirm('Substituir as alterações deste aparelho pela cópia da nuvem?'))return;
    const generation=view.generation();view.recover.disabled=true;
    try{
      const ref=await reference(s);
      const snap=await ref.get({source:'server'}),data=snap.data();check(s);
      if(!data||data.revision!==revision)throw Error('changed');
      const {fields,shape,mediaRequired,payment}=JSON.parse(data.payload),files=[];
      if(!Array.isArray(fields)||fields.some(f=>typeof f?.key!=='string'||!['string','boolean'].includes(typeof f.value)))throw Error('fields');
      const prefix=s.id.startsWith('modal-weekly-checkin|')?'weekly-photo-':'report-photo-';
      for(const [slot,digest] of Object.entries(data.photos)){
        if(!view.current())return;
        if(view.generation()!==generation){show(s,'Há alterações novas. Confira antes de recuperar.');return;}
        const image=await ref.collection('media').doc(slot).get({source:'server'});check(s);
        const bytes=image.data()?.photo?.toUint8Array();
        if(!bytes||await hash(bytes)!==digest)throw Error('photo');
        files.push({id:prefix+slot,blob:new Blob([bytes],{type:'image/jpeg'}),name:'foto-'+slot+'.jpg'});
      }
      if(files.length){
        const latest=await ref.get({source:'server'});check(s);
        if(latest.data()?.revision!==revision)throw Error('changed');
      }
      if(!view.current()||!online(s)||view.generation()!==generation){show(s,'Há alterações novas. Confira antes de recuperar.');return;}
      const record={fields,shape,files,route:{...s.route,payment},mediaRequired,backupRevision:revision};
      if(!await view.apply(record))return;
      if(!view.current()||view.generation()!==generation)return;
      const result=await storage().put(local(s),record,{requireMedia:true});
      if(!view.current()||view.generation()!==generation||!valid(s))return;
      if(files.length&&(!result.ok||!result.media)){
        view.actions.hidden=false;
        show(s,'As fotos não foram salvas no aparelho. A cópia continua na nuvem. Tente recuperar novamente.');
        return;
      }
      if(!result.ok)throw Error('local');
      await storage().put(meta(s),{ack:revision});conflicts.delete(key(s));changed();
      if(view.current()){view.actions.hidden=true;show(s,'Recuperado da nuvem · confira antes de enviar');}
    }catch{show(s,'Não foi possível recuperar esta versão. Verifique a cópia da nuvem novamente.',true);}
    finally{view.recover.disabled=false;}
  }
  function offer(s,remote,conflict=false){
    const view=views.get(key(s));
    if(!view?.current()||!valid(s))return;
    const revision=remote.revision,when=new Date(remote.updatedAt.toMillis()).toLocaleString('pt-BR');
    show(s,(conflict?'Versões diferentes · nuvem de ':'Rascunho na nuvem de ')+when);
    view.actions.hidden=false;view.keep.hidden=!conflict;
    view.recover.onclick=()=>void serial(s,()=>recover(s,revision,view));
    view.keep.onclick=async()=>{
      if(!view.current())return;
      if(!online(s)){show(s,'Reconecte para atualizar a cópia da nuvem.',true);return;}
      if(!confirm('Substituir a cópia da nuvem pelo rascunho deste aparelho?'))return;
      if(!await view.save())return;
      if(view.current())void sync(s,revision);
    };
  }
  async function inspect(s,view){
    if(!view.current())return;
    if(!online(s)){show(s,'Nuvem indisponível · aguardando conexão',true);return;}
    const id=key(s);
    try{
      const ref=await reference(s),snapshot=await ref.get({source:'server'});
      if(!online(s)||!view.current())return;
      const info=await readLocal(meta(s)),record=await readLocal(local(s));
      if(!online(s)||!view.current()||info?.removing)return;
      const remote=snapshot.data();
      if(!remote){
        conflicts.delete(id);
        view.actions.hidden=true;
        if(info?.ack&&info.ack===record?.backupRevision)show(s,'Cópia local · sem backup atual na nuvem');
        else if(record?.backupRevision){
          if(!timers.has(id)&&!flights.has(id))queue(s);
        }else if(!view.dirty())show(s,'');
        return;
      }
      // A device clock may be wrong. Never delete another device's backup on read.
      if(!record&&Date.now()-remote.updatedAt.toMillis()>ttl)return;
      if(record?.backupRevision===remote.revision){
        // Instalações anteriores podiam guardar apenas o texto recuperado e
        // marcar a mesma revisão como completa. Ofereça as fotos em falta.
        const prefix=s.id.startsWith('modal-weekly-checkin|')?'weekly-photo-':'report-photo-';
        if(record.mediaRequired&&Object.keys(remote.photos||{}).some(slot=>
          !record.files?.some(file=>file.id===prefix+slot&&file.blob?.size))){
          offer(s,remote);
          show(s,'Há fotos disponíveis na nuvem que faltam neste aparelho. Recupere a cópia para conferir.');
          return;
        }
        conflicts.delete(id);view.actions.hidden=true;
        if(!view.dirty())show(s,record.mediaRequired?'Texto na nuvem · confira as fotos':saved(s));
        if(info?.ack!==remote.revision&&!flights.has(id))schedule(s);
      }else if(remote.revision!==info?.ack||!record){
        offer(s,remote,!!record||view.edited());
      }else if(record?.backupRevision&&!flights.has(id)&&!timers.has(id)){
        conflicts.delete(id);queue(s);
      }
    }catch(error){
      if(view.current())show(s,error?.code==='team-bulls/storage-unavailable'
        ?'Leitura do aparelho interrompida · backup pendente':'Não foi possível verificar a nuvem',true);
    }
  }
  async function retry(s,view){
    if(!view.current()||view.retry.disabled)return;
    if(!online(s)){show(s,'Aguardando conexão para verificar a nuvem',true);return;}
    view.retry.disabled=true;
    try{
      const id=key(s);
      if(!conflicts.has(id)){
        cancelTimer(id);
        await sync(s);
      }
      if(!timers.get(id)?.backoff)await inspect(s,view);
    }finally{view.retry.disabled=false;}
  }
  function attach(s,bar,controls){
    if(!valid(s)||bar.querySelector('[data-backup]'))return;
    for(const [id,view] of views)if(!view.current())views.delete(id);
    const wrap=document.createElement('span');wrap.dataset.backup='1';
    wrap.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-wrap:anywhere;';
    wrap.innerHTML='<span role="status"></span><button type="button" data-cloud-retry hidden>TENTAR NOVAMENTE</button><span hidden><button type="button" data-cloud-recover>RECUPERAR DA NUVEM</button> <button type="button" data-cloud-keep>MANTER DESTE APARELHO</button></span>';
    bar.append(wrap);
    const view={...controls,scope:s,message:wrap.firstElementChild,actions:wrap.lastElementChild,retry:wrap.querySelector('[data-cloud-retry]'),recover:wrap.querySelector('[data-cloud-recover]'),keep:wrap.querySelector('[data-cloud-keep]')};
    view.retry.onclick=()=>void retry(s,view);
    views.set(key(s),view);void inspect(s,view);
  }
  async function outstanding(){
    const store=storage(),owner=store?.owner();if(!owner)return null;
    const {available,rows}=await store.listWithStatus();
    if(owner!==store.owner())return null;
    const records=rows.filter(r=>r.kind==='draft'),infos=rows.filter(r=>r.kind==='draft-sync');
    const status=new Map(infos.map(i=>[key(i),i])),pending=new Map();
    for(const item of records){
      if(!valid(item)||!item.backupRevision)continue;
      const info=status.get(key(item));
      if(info?.ack!==item.backupRevision)pending.set(key(item),{...local(item),failed:!!info?.failed});
    }
    for(const item of infos)if(valid(item)&&item.removing)pending.set(key(item),local(item));
    return {available,items:[...pending.values()]};
  }
  async function summary(){
    const result=await outstanding().catch(()=>null);
    if(!result?.available)return null;
    return {pending:result.items.length,failed:result.items.filter(i=>i.failed).length};
  }
  // Ao voltar de uma suspensão, o índice local pode falhar antes de listar os
  // rascunhos. Cada retomada tem um limite próprio, sem sondagem permanente.
  const readDelays=[1500,5000,15000];
  let wakeTimer,wakeSequence=0,lastSession='';
  function session(){
    try{
      const uid=storage()?.owner();
      if(!uid||MODE!=='cloud'||auth.currentUser?.uid!==uid||CURRENT_USER.uid!==uid||!db?.runTransaction)return '';
      return JSON.stringify([uid,CURRENT_USER.role,typeof AUTH_STATE_REVISION==='undefined'?null:AUTH_STATE_REVISION]);
    }catch{return '';}
  }
  function wake(){
    clearTimeout(wakeTimer);
    const sequence=++wakeSequence;
    let account=session();
    lastSession=account;
    const current=()=>sequence===wakeSequence&&session()===account;
    async function scan(attempt){
      // A autenticação pode concluir entre o evento de retorno e a primeira leitura.
      if(!attempt&&!account&&sequence===wakeSequence)account=lastSession=session();
      if(!current())return;
      const result=account&&navigator.onLine!==false?await outstanding().catch(()=>null):null;
      if(!current())return;
      try{
        for(const item of result?.items||[]){
          if(!current())return;
          const id=key(item);
          if(!online(item)||flights.has(id)||conflicts.has(id))continue;
          // Repetir a listagem não deve antecipar uma nova tentativa de envio.
          if(!attempt&&timers.get(id)?.backoff)cancelTimer(id);
          if(!timers.has(id))await sync(item);
        }
        if(!attempt&&current())for(const view of views.values())if(view.current()&&!timers.get(key(view.scope))?.backoff)void inspect(view.scope,view);
      }finally{
        if(account&&current()&&!result?.available&&attempt<readDelays.length&&navigator.onLine!==false){
          wakeTimer=setTimeout(()=>void scan(attempt+1).catch(()=>{}),readDelays[attempt]);
        }
      }
    }
    wakeTimer=setTimeout(()=>void scan(0).catch(()=>{}),500);
  }
  window.TeamBullsCloudDrafts=Object.freeze({version:'10.10.77-cloud4',attach,queue,clear,summary,pending,
    revision:s=>valid(s)?stamp():'',retry:wake});
  for(const name of ['online','pageshow','team-bulls-runtime-ready','team-bulls-student-runtime-ready','team-bulls-intelligence-ready'])window.addEventListener(name,wake);
  window.addEventListener('team-bulls-runtime-state',()=>{if(lastSession!==session())wake();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();});
  window.TeamBullsWorkflowDrafts?.connectCloud?.();wake();
})();
