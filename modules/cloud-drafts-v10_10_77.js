/* Private backups. Acknowledgements and deferred removals live beside the local draft.
   The trainer's health panel only receives aggregate counters, never this payload. */
(()=>{
  'use strict';
  if(window.TeamBullsCloudDrafts)return;
  const storage=()=>window.TeamBullsWorkflowStorage;
  const key=s=>JSON.stringify([s.owner,s.subject,s.id]);
  const meta=s=>({...s,kind:'draft-sync'});
  const local=s=>({...s,kind:'draft'});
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
  function show(s,text){
    const view=views.get(key(s));
    if(valid(s)&&view?.current())view.message.textContent=text;
  }
  const saved=s=>s.id.startsWith('modal-feedback|')?'Texto na nuvem · vídeos ficam neste aparelho':'Backup confirmado na nuvem';
  function schedule(s,delay=1800){
    if(!valid(s))return;
    const id=key(s);clearTimeout(timers.get(id));
    timers.set(id,setTimeout(()=>{timers.delete(id);void sync(s);},delay));
  }
  function queue(s){
    if(!valid(s))return;
    show(s,'Backup pendente');changed();schedule(s);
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
      if(old&&old.revision!==base&&(!record||Date.now()-old.updatedAt.toMillis()<=ttl)){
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
      const info=await storage().get(meta(s)),record=info?.removing?null:await storage().get(local(s));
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
        if((await storage().get(local(s)))?.backupRevision===revision)
          show(s,record.mediaRequired?'Texto na nuvem · confira as fotos':saved(s));
        else schedule(s);
      }catch(error){
        if(!valid(s))return;
        await storage().put(meta(s),{ack:info?.ack,removing:!!info?.removing,failed:true});
        const permanent=['invalid-photo','too-large','incomplete'].includes(error.message);
        show(s,permanent?'Backup incompleto · confira o tamanho e as fotos':'Backup pendente · nova tentativa automática');
        if(!permanent&&online(s))schedule(s,90000);
      }finally{changed();}
    });
  }
  async function clear(s){
    if(!valid(s))return;
    const id=key(s);clearTimeout(timers.get(id));timers.delete(id);
    views.delete(id);conflicts.delete(id);
    // Don't block the form or confirmation on a slow network.
    void serial(s,async()=>{
      const info=await storage().get(meta(s));if(!valid(s))return;
      if(!info?.ack){await storage().remove(meta(s));changed();return;}
      await storage().put(meta(s),{ack:info.ack,removing:true});changed();schedule(s,0);
    }).catch(()=>{});
  }
  async function recover(s,revision,view){
    if(!view.current()||!online(s))return;
    if(view.edited()&&!confirm('Substituir as alterações deste aparelho pela cópia da nuvem?'))return;
    const generation=view.generation();view.recover.disabled=true;
    try{
      const ref=await reference(s);
      const snap=await ref.get({source:'server'}),data=snap.data();check(s);
      if(!data||data.revision!==revision||Date.now()-data.updatedAt.toMillis()>ttl)throw Error('changed');
      const {fields,shape,mediaRequired,payment}=JSON.parse(data.payload),files=[];
      if(!Array.isArray(fields)||fields.some(f=>typeof f?.key!=='string'||!['string','boolean'].includes(typeof f.value)))throw Error('fields');
      const prefix=s.id.startsWith('modal-weekly-checkin|')?'weekly-photo-':'report-photo-';
      for(const [slot,digest] of Object.entries(data.photos)){
        if(!view.current()||view.generation()!==generation)return;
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
      const result=await storage().put(local(s),record);
      if(!result.ok)throw Error('local');
      await storage().put(meta(s),{ack:revision});conflicts.delete(key(s));changed();
      if(view.current()){view.actions.hidden=true;show(s,'Recuperado da nuvem · confira antes de enviar');}
    }catch{show(s,'Não foi possível recuperar esta versão. Reabra o formulário para tentar novamente.');}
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
      if(!view.current()||!online(s)||!confirm('Substituir a cópia da nuvem pelo rascunho deste aparelho?'))return;
      if(!await view.save())return;
      if(view.current())void sync(s,revision);
    };
  }
  async function inspect(s,view){
    if(!online(s)||!view.current())return;
    try{
      const ref=await reference(s),snapshot=await ref.get({source:'server'});
      if(!online(s)||!view.current())return;
      const info=await storage().get(meta(s)),record=await storage().get(local(s));
      if(!online(s)||!view.current()||info?.removing)return;
      const remote=snapshot.data();
      if(!remote){
        view.actions.hidden=true;
        if(info?.ack&&info.ack===record?.backupRevision)show(s,'Cópia local · sem backup atual na nuvem');
        if(record?.backupRevision&&info?.ack!==record.backupRevision)queue(s);
        return;
      }
      if(Date.now()-remote.updatedAt.toMillis()>ttl){
        if(!record)void serial(s,()=>transfer(s,remote.revision,null)).catch(()=>{});
        return;
      }
      if(record?.backupRevision===remote.revision){
        if(!view.edited())show(s,saved(s));
        if(info?.ack!==remote.revision)schedule(s);
      }else if(remote.revision!==info?.ack||!record){
        offer(s,remote,!!record||view.edited());
      }
    }catch{show(s,'Nuvem indisponível · rascunho local');}
  }
  function attach(s,bar,controls){
    if(!valid(s)||bar.querySelector('[data-backup]'))return;
    for(const [id,view] of views)if(!view.current())views.delete(id);
    const wrap=document.createElement('span');wrap.dataset.backup='1';
    wrap.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-wrap:anywhere;';
    wrap.innerHTML='<span role="status"></span><span hidden><button type="button" data-cloud-recover>RECUPERAR DA NUVEM</button> <button type="button" data-cloud-keep>MANTER DESTE APARELHO</button></span>';
    bar.append(wrap);
    const view={...controls,scope:s,message:wrap.firstElementChild,actions:wrap.lastElementChild,recover:wrap.querySelector('[data-cloud-recover]'),keep:wrap.querySelector('[data-cloud-keep]')};
    views.set(key(s),view);void inspect(s,view);
  }
  async function outstanding(){
    const store=storage();if(!store?.owner())return[];
    const [records,infos]=await Promise.all([store.list('draft'),store.list('draft-sync')]);
    const status=new Map(infos.map(i=>[key(i),i])),pending=new Map();
    for(const item of records){
      if(!valid(item)||!item.backupRevision)continue;
      const info=status.get(key(item));
      if(info?.ack!==item.backupRevision)pending.set(key(item),{...local(item),failed:!!info?.failed});
    }
    for(const item of infos)if(valid(item)&&item.removing)pending.set(key(item),local(item));
    return [...pending.values()];
  }
  async function summary(){
    const list=await outstanding();return{pending:list.length,failed:list.filter(i=>i.failed).length};
  }
  let wakeTimer;
  function wake(){
    clearTimeout(wakeTimer);
    wakeTimer=setTimeout(async()=>{
      try{
        for(const item of await outstanding()){
          if(online(item)&&!timers.has(key(item))&&!flights.has(key(item))&&!conflicts.has(key(item)))await sync(item);
        }
        for(const view of views.values())if(view.current())void inspect(view.scope,view);
      }catch{}
    },500);
  }
  window.TeamBullsCloudDrafts=Object.freeze({version:'10.10.77-cloud1',attach,queue,clear,summary,
    revision:s=>valid(s)?stamp():'',retry:wake});
  for(const name of ['online','pageshow','team-bulls-runtime-ready','team-bulls-student-runtime-ready','team-bulls-intelligence-ready'])window.addEventListener(name,wake);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();});
  window.TeamBullsWorkflowDrafts?.connectCloud?.();wake();
})();
