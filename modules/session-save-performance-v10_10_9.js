/* Team Bulls v10.10.63 — registros duráveis e sincronização compatível com Rules 28. */
'use strict';
(()=>{
  if(window.__TEAM_BULLS_SESSION_SAVE_PERF_V10109__)return;
  window.__TEAM_BULLS_SESSION_SAVE_PERF_V10109__=true;

  const VERSION='10.10.63-sessionperf13';
  const QUEUE_PREFIX='team_bulls_pending_sessions_v1_';
  const SYNC_DIAGNOSTIC_PREFIX='team_bulls_session_sync_diag_v1_';
  const SESSION_SNAPSHOT_VERSION=3;
  const MAX_PENDING=160;
  const MUTABLE_FIELDS=new Set(['date','week','note','sets','exerciseName','performedTechniqueMode','performedExerciseItemId','performedExerciseName','variantId','variantName']);
  const pendingArchiveByUser=new Map(),pendingArchiveScheduled=new Set(),syncDiagnosticCache=new Map();
  const indexedSnapshots=new Map(),queueReady=new Map(),queueMutations=new Map(),remoteWrites=new Map();
  const DELETE_PREFIX='team_bulls_session_deletions_v1_';
  const deletionSnapshots=new Map(),deletionParsed=new Map(),deletionReady=new Map(),deletionMutations=new Map(),remoteDeletes=new Map();
  let snapshotClock=0;
  let flushing=null,flushingUid='',recovery=null;
  let flushAgain=false;
  let retryTimer=null;

  function safeUid(value){return String(value||'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,160);}
  const SYNC_ERROR_CATEGORIES=new Set(['network','permission','storage','conflict','other']);
  const emptySyncDiagnostic=()=>({version:1,failures:Object.create(null),lastAttemptAt:0,lastDurationMs:0,lastSuccessAt:0,localSaveFailures:0,lastLocalSaveError:'',lastLocalSaveErrorAt:0,lastLocalSaveSuccessAt:0});
  function readSyncDiagnostic(uidValue){
    const uid=String(uidValue||'');if(!uid)return emptySyncDiagnostic();
    if(syncDiagnosticCache.has(uid))return syncDiagnosticCache.get(uid);
    let state=emptySyncDiagnostic();
    try{
      const parsed=JSON.parse(storageGet(SYNC_DIAGNOSTIC_PREFIX+encodeURIComponent(uid))||'null');
      if(parsed?.version===1&&parsed.failures&&typeof parsed.failures==='object'&&!Array.isArray(parsed.failures)){
        const failures=Object.create(null);
        Object.entries(parsed.failures).slice(-MAX_PENDING).forEach(([id,item])=>{
          if(typeof id==='string'&&id.length>0&&id.length<=200&&id!=='__proto__'&&id!=='constructor'&&id!=='prototype'&&SYNC_ERROR_CATEGORIES.has(item?.category)&&Number.isFinite(Number(item?.at)))failures[id]={category:item.category,at:Math.max(0,Math.trunc(Number(item.at)))};
        });
        state={version:1,failures,lastAttemptAt:Math.max(0,Math.min(8640000000000000,Math.trunc(Number(parsed.lastAttemptAt)||0))),lastDurationMs:Math.max(0,Math.min(600000,Math.trunc(Number(parsed.lastDurationMs)||0))),lastSuccessAt:Math.max(0,Math.min(8640000000000000,Math.trunc(Number(parsed.lastSuccessAt)||0))),localSaveFailures:Math.max(0,Math.min(10000,Math.trunc(Number(parsed.localSaveFailures)||0))),lastLocalSaveError:SYNC_ERROR_CATEGORIES.has(parsed.lastLocalSaveError)?parsed.lastLocalSaveError:'',lastLocalSaveErrorAt:Math.max(0,Math.min(8640000000000000,Math.trunc(Number(parsed.lastLocalSaveErrorAt)||0))),lastLocalSaveSuccessAt:Math.max(0,Math.min(8640000000000000,Math.trunc(Number(parsed.lastLocalSaveSuccessAt)||0)))};
      }
    }catch(error){}
    syncDiagnosticCache.set(uid,state);return state;
  }
  function writeSyncDiagnostic(uidValue,state){
    const uid=String(uidValue||'');if(!uid)return;
    syncDiagnosticCache.set(uid,state);
    try{storageSet(SYNC_DIAGNOSTIC_PREFIX+encodeURIComponent(uid),JSON.stringify(state));}catch(error){}
  }
  function syncErrorCategory(error){
    const code=String(error?.code||'').toLowerCase(),message=String(error?.message||'').toLowerCase();
    if(code.includes('permission-denied')||code.includes('unauthenticated'))return'permission';
    if(code.includes('quota')||code.includes('storage')||message.includes('armazenamento'))return'storage';
    if(code.includes('conflict')||code.includes('session-conflict'))return'conflict';
    if(code.includes('timeout')||code.includes('unavailable')||code.includes('network')||code.includes('deadline-exceeded')||message.includes('offline'))return'network';
    return'other';
  }
  function markSyncFailure(uidValue,id,error){
    const uid=String(uidValue||''),key=String(id||'');if(!uid||!key||key.length>200||key==='__proto__'||key==='constructor'||key==='prototype')return;
    const state=readSyncDiagnostic(uid);state.failures[key]={category:syncErrorCategory(error),at:Date.now()};writeSyncDiagnostic(uid,state);
  }
  function clearSyncFailure(uidValue,id){
    const uid=String(uidValue||''),key=String(id||'');if(!uid||!key)return;
    const state=readSyncDiagnostic(uid);if(!Object.prototype.hasOwnProperty.call(state.failures,key))return;
    delete state.failures[key];writeSyncDiagnostic(uid,state);
  }
  function recordSyncAttempt(uidValue,startedAt,durationMs,synced,pending){
    const uid=String(uidValue||'');if(!uid)return;
    const state=readSyncDiagnostic(uid);state.lastAttemptAt=Math.max(0,Math.trunc(Number(startedAt)||Date.now()));state.lastDurationMs=Math.max(0,Math.min(600000,Math.trunc(Number(durationMs)||0)));
    if(Number(synced)>0)state.lastSuccessAt=Date.now();
    if(Number(pending)===0)state.failures=Object.create(null);
    writeSyncDiagnostic(uid,state);
  }
  function recordLocalSaveFailure(uidValue,error){
    const uid=String(uidValue||'');if(!uid)return;
    const state=readSyncDiagnostic(uid);state.localSaveFailures=Math.min(10000,Math.max(0,Number(state.localSaveFailures)||0)+1);state.lastLocalSaveError=syncErrorCategory(error);state.lastLocalSaveErrorAt=Date.now();writeSyncDiagnostic(uid,state);
  }
  function recordLocalSaveSuccess(uidValue){
    const uid=String(uidValue||'');if(!uid)return;
    const state=readSyncDiagnostic(uid);state.lastLocalSaveSuccessAt=Date.now();writeSyncDiagnostic(uid,state);
  }
  function syncFailureFor(id,uidValue=String(CURRENT_USER?.uid||'')){
    if(!registeredStudent()||String(uidValue)!==String(CURRENT_USER?.uid||''))return'';
    const key=String(id||'');if(!key)return'';
    return readSyncDiagnostic(uidValue).failures[key]?.category||'';
  }
  function syncDiagnostics(uidValue=String(CURRENT_USER?.uid||'')){
    if(!registeredStudent()||String(uidValue)!==String(CURRENT_USER?.uid||''))return{available:false,pending:0,failed:0,lastError:'',lastErrorAt:0,lastAttemptAt:0,lastDurationMs:0,lastSuccessAt:0,localSaveFailures:0,lastLocalSaveError:'',lastLocalSaveErrorAt:0,lastLocalSaveSuccessAt:0};
    const queue=filterDeleted(readQueue(uidValue),uidValue),deletions=readDeletions(uidValue).entries.filter(item=>item.pending),state=readSyncDiagnostic(uidValue),ids=new Set([...queue,...deletions].map(item=>String(item.id||''))),failures=Object.entries(state.failures).filter(([id])=>ids.has(id));
    failures.sort((a,b)=>Number(b[1]?.at||0)-Number(a[1]?.at||0));
    return{available:true,pending:queue.length+deletions.length,pendingDeletes:deletions.length,failed:failures.length,lastError:failures[0]?.[1]?.category||'',lastErrorAt:Math.max(0,Math.min(8640000000000000,Number(failures[0]?.[1]?.at)||0)),lastAttemptAt:state.lastAttemptAt,lastDurationMs:state.lastDurationMs,lastSuccessAt:state.lastSuccessAt,localSaveFailures:state.localSaveFailures,lastLocalSaveError:state.lastLocalSaveError,lastLocalSaveErrorAt:state.lastLocalSaveErrorAt,lastLocalSaveSuccessAt:state.lastLocalSaveSuccessAt};
  }
  function queueKey(uidValue){return QUEUE_PREFIX+safeUid(uidValue);}
  function indexedQueueKey(uidValue){return 'pending-sessions:'+String(uidValue);}
  function registeredStudent(){
    try{return CURRENT_USER?.role==='student'&&!!CURRENT_USER.uid&&(MODE==='cloud'||(MODE==='local'&&CURRENT_USER.offlineRegistered===true));}catch(error){return false;}
  }
  const ownsQueue=uid=>registeredStudent()&&uid===CURRENT_USER.uid;
  function hasPatch(fn,marker){
    const seen=new Set();
    while(typeof fn==='function'&&!seen.has(fn)){if(fn[marker])return true;seen.add(fn);fn=fn.__tbBase;}
    return false;
  }
  function normalizeQueuedEntry(item){
    if(!item||!item.id||!item.userId)return null;
    const queuedAt=Math.max(1,Math.trunc(Number(item.queuedAt)||Date.now()));
    const createdAtMs=Math.max(1,Math.trunc(Number(item.createdAtMs)||queuedAt));
    const revision=Math.max(0,Math.trunc(Number(item.revision)||0));
    return{...item,queuedAt,createdAtMs,revision};
  }
  function parseQueueSnapshot(raw,uidValue){
    try{
      const parsed=JSON.parse(raw||'[]');
      const legacy=Array.isArray(parsed),source=legacy?parsed:Array.isArray(parsed?.items)?parsed.items:[];
      const items=source.map(normalizeQueuedEntry).filter(item=>item&&item.userId===uidValue);
      return{items,fallback:!legacy&&parsed?.fallback===true,version:legacy?1:Math.max(1,Math.trunc(Number(parsed?.v)||1)),updatedAt:Math.max(0,Number(parsed?.updatedAt)||0)};
    }catch(error){return{items:[],fallback:false,version:0,updatedAt:0};}
  }
  function readQueueSnapshot(uidValue){
    if(!uidValue)return{items:[],updatedAt:0};
    const key=queueKey(uidValue);let durableRaw=null,sessionRaw=null;
    try{durableRaw=storageGet(key);}catch(error){}
    try{sessionRaw=sessionStorage.getItem(key);}catch(error){}
    const durable=durableRaw===null?null:parseQueueSnapshot(durableRaw,uidValue);
    const session=sessionRaw===null?null:parseQueueSnapshot(sessionRaw,uidValue);
    const indexed=indexedSnapshots.get(uidValue);
    // Snapshots completos e ordenados impedem que um espelho antigo restaure
    // uma sessão já sincronizada ou excluída. v1/v2 continuam recuperáveis.
    const modern=[durable,indexed,session].filter(value=>value?.version>=3);
    if(modern.length)return modern.reduce((latest,value)=>value.updatedAt>latest.updatedAt?value:latest);
    if(session?.fallback)return session;
    return durable||session||{items:[],updatedAt:0};
  }
  function readQueue(uidValue){return readQueueSnapshot(uidValue).items;}
  async function indexedQueue(mode,uidValue,value,kind='queue'){
    if(typeof openMediaDb!=='function')return mode==='readonly'?null:false;
    const database=await withTimeout(openMediaDb(),2500,'abrir armazenamento dos registros');
    if(!database)return mode==='readonly'?null:false;
    return new Promise((resolve,reject)=>{
      let tx,timer,result=null,settled=false;
      const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(mode==='readonly'||kind==='deletions'?result:true);};
      try{
        tx=database.transaction('media',mode);
        const store=tx.objectStore('media'),key=kind==='deletions'?'session-deletions:'+String(uidValue):indexedQueueKey(uidValue);
        const request=mode==='readonly'||kind==='deletions'?store.get(key):store.put(value,key);
        request.onsuccess=()=>{
          if(mode==='readonly')result=request.result||null;
          else if(kind==='deletions'){
            // Read/merge/write in one IndexedDB transaction: parallel tabs must
            // not overwrite each other's durable deletion requests.
            const previous=parseDeletions(request.result,uidValue),entries=new Map(previous.entries.map(item=>[item.id,item]));
            for(const item of value.entries){const old=entries.get(item.id);entries.set(item.id,{...old,...item,pending:old?.pending===false||item.pending===false?false:true});}
            result={v:1,updatedAt:Math.max(value.updatedAt,previous.updatedAt+1),entries:[...entries.values()]};store.put(result,key);
          }
        };
        tx.oncomplete=()=>finish();
        tx.onerror=()=>finish(tx.error||new Error('Falha no armazenamento dos registros.'));
        tx.onabort=()=>finish(tx.error||new Error('Gravação dos registros interrompida.'));
        timer=setTimeout(()=>{try{tx.abort();}catch(error){}finish(new Error('O armazenamento dos registros não respondeu.'));},2500);
      }catch(error){finish(error);}
    });
  }
  function ensureQueueReady(uidValue=String(CURRENT_USER?.uid||'')){
    if(!uidValue)return Promise.resolve();
    if(queueReady.has(uidValue))return queueReady.get(uidValue);
    const task=indexedQueue('readonly',uidValue).then(value=>{
      if(value)indexedSnapshots.set(uidValue,parseQueueSnapshot(typeof value==='string'?value:JSON.stringify(value),uidValue));
    }).catch(error=>{queueReady.delete(uidValue);throw error;});
    queueReady.set(uidValue,task);return task;
  }
  async function writeQueue(uidValue,items){
    if(!uidValue)return false;
    snapshotClock=Math.max(Date.now(),snapshotClock+1,readQueueSnapshot(uidValue).updatedAt+1);
    const snapshot={v:SESSION_SNAPSHOT_VERSION,updatedAt:snapshotClock,items};
    const key=queueKey(uidValue),durableSerialized=JSON.stringify(snapshot);let durable=false,indexed=false;
    try{durable=storageSet(key,durableSerialized)===true;}catch(error){}
    if(!durable){
      try{indexed=await indexedQueue('readwrite',uidValue,snapshot)===true;}catch(error){}
      if(indexed)indexedSnapshots.set(uidValue,parseQueueSnapshot(durableSerialized,uidValue));
    }
    // sessionStorage é apenas espelho: fechar o app não pode desfazer um save
    // que já foi confirmado ao aluno.
    if(!durable&&!indexed)return false;
    try{
      sessionStorage.setItem(key,JSON.stringify({...snapshot,fallback:!durable}));
    }catch(error){}
    return true;
  }
  function mutateQueue(uidValue,change){
    const previous=queueMutations.get(uidValue)||Promise.resolve();
    const task=previous.catch(()=>{}).then(async()=>{
      await ensureQueueReady(uidValue);
      const {items,result,changed=true}=change(readQueue(uidValue).map(item=>({...item})));
      if(changed&&!await writeQueue(uidValue,items))throw new Error('Não foi possível guardar o registro neste aparelho. Libere espaço e tente novamente; os campos foram mantidos.');
      return result;
    });
    queueMutations.set(uidValue,task);
    task.finally(()=>{if(queueMutations.get(uidValue)===task)queueMutations.delete(uidValue);}).catch(()=>{});
    return task;
  }
  async function enqueue(entry){
    const normalized=normalizeQueuedEntry(entry),uidValue=String(normalized?.userId||'');if(!uidValue||!normalized?.id)return false;
    const result=await mutateQueue(uidValue,queue=>{
      const index=queue.findIndex(item=>item.id===normalized.id);
      if(index<0&&queue.length>=MAX_PENDING)throw new Error('Há muitos registros aguardando sincronização. Conecte o app antes de adicionar mais; os campos foram mantidos.');
      if(index>=0)queue[index]=normalized;else queue.push(normalized);
      return{items:queue,result:true};
    });
    if(result)clearSyncFailure(uidValue,normalized.id);
    return result;
  }
  async function removeQueued(uidValue,id,revision=null,requireOwner=false){
    const result=await mutateQueue(uidValue,queue=>{
      if(requireOwner&&!ownsQueue(uidValue))return{items:queue,result:false,changed:false};
      const current=queue.find(item=>String(item.id)===String(id));
      if(!current)return{items:queue,result:true,changed:false};
      if(revision!==null&&current.revision!==revision)return{items:queue,result:false,changed:false};
      return{items:queue.filter(item=>String(item.id)!==String(id)),result:true};
    });
    if(result)clearSyncFailure(uidValue,id);
    return result;
  }

  function queuedEntry(id,uidValue=String(CURRENT_USER?.uid||'')){
    if(!uidValue||!id)return null;
    return readQueue(uidValue).find(item=>String(item.id)===String(id))||null;
  }
  function pendingCount(uidValue=String(CURRENT_USER?.uid||'')){return filterDeleted(readQueue(uidValue),uidValue).length+readDeletions(uidValue).entries.filter(item=>item.pending).length;}
  function pendingSession(id,uidValue=String(CURRENT_USER?.uid||'')){return !!queuedEntry(id,uidValue);}
  async function updatePending(id,patch={},uidValue=String(CURRENT_USER?.uid||'')){
    if(!ownsQueue(uidValue)||isDeleted(id,uidValue))return null;
    const safePatch={};for(const [key,value] of Object.entries(patch||{}))if(MUTABLE_FIELDS.has(key))safePatch[key]=value;
    const next=await mutateQueue(uidValue,queue=>{
      if(!ownsQueue(uidValue)||isDeleted(id,uidValue))return{items:queue,result:null,changed:false};
      const index=queue.findIndex(item=>String(item.id)===String(id)),current=queue[index];
      if(!current)return{items:queue,result:null,changed:false};
      const next=normalizeQueuedEntry({...current,...safePatch,id:current.id,userId:current.userId,workoutId:current.workoutId,exerciseId:current.exerciseId,queuedAt:current.queuedAt,createdAtMs:current.createdAtMs,revision:current.revision+1});
      queue[index]=next;return{items:queue,result:next};
    });
    if(!next||!ownsQueue(uidValue))return null;
    clearSyncFailure(uidValue,id);
    ensureLocalSession(next,null,true);
    scheduleFlush(120);return next;
  }
  async function discardPending(id,uidValue=String(CURRENT_USER?.uid||'')){
    return ownsQueue(uidValue)&&await removeQueued(uidValue,id,null,true)&&!queuedEntry(id,uidValue);
  }
  function parseDeletions(raw,uidValue){
    const cached=deletionParsed.get(uidValue);if(cached&&cached.raw===raw)return cached.state;
    let state={v:1,updatedAt:0,entries:[]};
    try{const value=typeof raw==='string'?JSON.parse(raw):raw;if(value?.v===1&&Array.isArray(value.entries))state={v:1,updatedAt:Math.max(0,Number(value.updatedAt)||0),entries:value.entries.filter(item=>item?.userId===uidValue&&typeof item.id==='string'&&item.id.length>0&&item.id.length<=190&&!item.id.includes('/')).map(item=>({...item,pending:item.pending!==false}))};}catch(error){}
    deletionParsed.set(uidValue,{raw,state});return state;
  }
  function readDeletions(uidValue){
    let durable=null,mirror=null;try{durable=storageGet(DELETE_PREFIX+safeUid(uidValue));}catch(error){}try{mirror=sessionStorage.getItem(DELETE_PREFIX+safeUid(uidValue));}catch(error){}
    const candidates=[durable===null?null:parseDeletions(durable,uidValue),mirror===null?null:parseDeletions(mirror,uidValue),deletionSnapshots.get(uidValue)].filter(Boolean);
    return candidates.reduce((latest,item)=>item.updatedAt>latest.updatedAt?item:latest,{v:1,updatedAt:0,entries:[]});
  }
  function ensureDeletionsReady(uidValue){
    if(!uidValue)return Promise.resolve();if(deletionReady.has(uidValue))return deletionReady.get(uidValue);
    const task=indexedQueue('readonly',uidValue,undefined,'deletions').then(value=>{if(value)deletionSnapshots.set(uidValue,parseDeletions(value,uidValue));}).catch(error=>{deletionReady.delete(uidValue);throw error;});
    deletionReady.set(uidValue,task);return task;
  }
  function mutateDeletions(uidValue,change){
    const previous=deletionMutations.get(uidValue)||Promise.resolve();
    const task=previous.catch(()=>{}).then(async()=>{
      await ensureDeletionsReady(uidValue);const current=readDeletions(uidValue),entries=current.entries.map(item=>({...item}));
      if(change(entries)===false)return false;
      snapshotClock=Math.max(Date.now(),snapshotClock+1,current.updatedAt+1);
      let state={v:1,updatedAt:snapshotClock,entries};const key=DELETE_PREFIX+safeUid(uidValue);let durable=false,indexed=false;
      try{const saved=await indexedQueue('readwrite',uidValue,state,'deletions');if(saved?.v===1){state=saved;indexed=true;deletionSnapshots.set(uidValue,state);}}catch(error){}
      const serialized=JSON.stringify(state);try{durable=storageSet(key,serialized)===true;}catch(error){}
      if(!durable&&!indexed)throw new Error('Não foi possível guardar a exclusão neste aparelho. Libere espaço e tente novamente.');
      try{sessionStorage.setItem(key,serialized);}catch(error){}return true;
    });
    deletionMutations.set(uidValue,task);task.finally(()=>{if(deletionMutations.get(uidValue)===task)deletionMutations.delete(uidValue);}).catch(()=>{});return task;
  }
  function isDeleted(id,uidValue){return !!uidValue&&readDeletions(uidValue).entries.some(item=>item.id===String(id));}
  function filterDeleted(sessions,uidValue){
    if(!uidValue||CURRENT_USER?.uid!==uidValue||!registeredStudent())return sessions;
    const ids=new Set(readDeletions(uidValue).entries.map(item=>item.id));return sessions.filter(item=>!ids.has(String(item?.id||'')));
  }
  function projectDeletion(entry){
    if(CURRENT_USER?.uid!==entry.userId||!registeredStudent())return;
    try{for(const workout of getWorkouts())for(const exercise of(workout.exercises||[]))exercise.sessions=(exercise.sessions||[]).filter(item=>String(item.id)!==entry.id);}catch(error){}
    try{removeSessionFromHistory(entry.id);}catch(error){}try{removeSessionFromArchive(entry.userId,entry.id);}catch(error){}
  }
  async function requestDelete(id,session={}){
    const userId=String(CURRENT_USER?.uid||''),sessionId=String(id||'');
    if(!registeredStudent()||!sessionId||sessionId.length>190||sessionId.includes('/'))throw new Error('Registro ou sessão inválida.');
    await Promise.all([ensureQueueReady(userId),ensureDeletionsReady(userId)]);
    if(CURRENT_USER?.uid!==userId||!registeredStudent())throw new Error('A sessão mudou. Abra o registro novamente.');
    const queued=queuedEntry(sessionId,userId),source=queued||session,existing=readDeletions(userId).entries.find(item=>item.id===sessionId);
    if(!existing&&(!source?.id||String(source.id)!==sessionId||(source.userId&&source.userId!==userId)))throw new Error('O registro não foi encontrado neste perfil. Abra o exercício novamente.');
    if(!existing)await mutateDeletions(userId,entries=>{if(!entries.some(item=>item.id===sessionId))entries.push({id:sessionId,userId,queuedAt:Date.now(),pending:true});});
    // The durable deletion marker must exist before canceling a queued create.
    // A failed queue cleanup is safe: commitEntry also checks this marker.
    try{await removeQueued(userId,sessionId);}catch(error){console.warn('[Team Bulls] criação cancelada pela solicitação de exclusão durável',error);}
    pendingArchiveByUser.get(userId)?.delete(sessionId);projectDeletion({id:sessionId,userId});clearSyncFailure(userId,sessionId);
    const entry=readDeletions(userId).entries.find(item=>item.id===sessionId);
    if(entry?.pending&&networkReady()&&CURRENT_USER?.uid===userId)void syncDeletion(entry).catch(error=>markSyncFailure(userId,sessionId,error));
    scheduleFlush(80);return true;
  }
  async function commitDeletion(entry){
    const current=()=>networkReady()&&CURRENT_USER?.uid===entry.userId;
    if(!current())return false;
    // Await only an already-started write for this ID, never the entire queue.
    const writing=remoteWrites.get(entry.userId+':'+entry.id);if(writing)await writing.catch(()=>{});
    if(!current())return false;
    const ref=db.collection('sessions').doc(entry.id);
    try{await ref.delete();}
    catch(error){
      const code=String(error?.code||'');if(!/permission-denied|not-found/.test(code))throw error;
      if(!current())return false;
      // Rules deny deleting/reading a missing document. An owner-scoped server
      // query can prove absence without broadening permissions or trusting cache.
      const snapshot=await withTimeout(db.collection('sessions').where('userId','==',entry.userId).where(firebase.firestore.FieldPath.documentId(),'==',entry.id).limit(1).get({source:'server'}),8000,'confirmar exclusão de série');
      if(snapshot.docs.length)throw error;
    }
    await mutateDeletions(entry.userId,entries=>{const marker=entries.find(item=>item.id===entry.id);if(!marker||marker.pending===false)return false;marker.pending=false;});
    try{await removeQueued(entry.userId,entry.id);}catch(error){}
    clearSyncFailure(entry.userId,entry.id);projectDeletion(entry);return true;
  }
  function syncDeletion(entry){
    const key=entry.userId+':'+entry.id;let task=remoteDeletes.get(key);
    if(!task){task=commitDeletion(entry);remoteDeletes.set(key,task);task.finally(()=>{if(remoteDeletes.get(key)===task)remoteDeletes.delete(key);}).catch(()=>{});}
    return cloudWrite(task,'sincronizar exclusão de série');
  }
  function networkReady(){
    return navigator.onLine!==false&&MODE==='cloud'&&registeredStudent()&&db&&
      typeof auth!=='undefined'&&auth?.currentUser?.uid===CURRENT_USER.uid;
  }
  function stableCreatedAt(entry){
    const ms=Math.max(1,Math.trunc(Number(entry?.createdAtMs)||Number(entry?.queuedAt)||Date.now()));
    try{return firebase.firestore.Timestamp.fromMillis(ms);}catch(error){return new Date(ms);}
  }
  function firestorePayload(entry){
    return{
      userId:entry.userId,workoutId:entry.workoutId,exerciseId:entry.exerciseId,exerciseName:entry.exerciseName,
      date:entry.date,week:entry.week,note:entry.note,sets:entry.sets,performedTechniqueMode:entry.performedTechniqueMode||'',
      performedExerciseItemId:entry.performedExerciseItemId||'',performedExerciseName:entry.performedExerciseName||entry.exerciseName||'',
      variantId:entry.variantId||'',variantName:entry.variantName||'',createdAt:stableCreatedAt(entry)
    };
  }
  function mutablePayload(entry){
    return{
      exerciseName:entry.exerciseName,date:entry.date,week:entry.week,note:entry.note,sets:entry.sets,
      performedTechniqueMode:entry.performedTechniqueMode||'',performedExerciseItemId:entry.performedExerciseItemId||'',
      performedExerciseName:entry.performedExerciseName||entry.exerciseName||'',variantId:entry.variantId||'',variantName:entry.variantName||''
    };
  }
  function assertExistingOwner(data,entry){
    if(String(data?.userId||'')!==String(entry.userId)||String(data?.workoutId||'')!==String(entry.workoutId)||String(data?.exerciseId||'')!==String(entry.exerciseId)){
      const error=new Error('O registro salvo no servidor não corresponde à sessão local. Atualize o aplicativo antes de continuar.');
      error.code='team-bulls/session-conflict';throw error;
    }
  }
  function sessionDataFromEntry(entry,pendingSync=true){
    return{
      id:entry.id,userId:entry.userId,workoutId:entry.workoutId,exerciseId:entry.exerciseId,date:entry.date,week:entry.week,
      note:entry.note,sets:Array.isArray(entry.sets)?entry.sets:[],exerciseName:entry.exerciseName||'',performedTechniqueMode:entry.performedTechniqueMode||'',
      performedExerciseItemId:entry.performedExerciseItemId||'',performedExerciseName:entry.performedExerciseName||entry.exerciseName||'',
      variantId:entry.variantId||'',variantName:entry.variantName||'',pendingSync:!!pendingSync,createdAt:stableCreatedAt(entry)
    };
  }

  function durablePendingQueueContains(userId,entry){
    try{
      const raw=storageGet(queueKey(userId));
      const snapshots=[raw===null?null:parseQueueSnapshot(raw,String(userId)),indexedSnapshots.get(userId)].filter(Boolean);
      return snapshots.some(snapshot=>snapshot.items.some(item=>String(item.id)===String(entry?.id||'')&&Number(item.revision||0)===Number(entry?.revision||0)));
    }catch(error){return false;}
  }
  function persistPendingArchiveLater(userId,session,entry){
    if(!userId||!session)return false;
    /* A fila durável já contém todos os dados necessários para reconstruir a
       sessão. Regravar o arquivo histórico completo a cada toque fazia parse +
       stringify de todo o histórico no thread principal. Só usamos o arquivo
       como fallback quando a própria fila não conseguiu chegar ao localStorage. */
    if(durablePendingQueueContains(userId,entry))return true;
    let pending=pendingArchiveByUser.get(userId);if(!pending){pending=new Map();pendingArchiveByUser.set(userId,pending);}
    pending.set(String(session.id||Date.now()),{...session});
    if(pendingArchiveScheduled.has(userId))return true;
    pendingArchiveScheduled.add(userId);
    const flush=()=>{
      pendingArchiveScheduled.delete(userId);
      const batch=filterDeleted([...(pendingArchiveByUser.get(userId)?.values()||[])],userId);pendingArchiveByUser.delete(userId);
      if(!batch.length)return;
      try{if(typeof saveSessionArchive==='function')saveSessionArchive(userId,batch);}catch(error){console.warn('[Team Bulls] fallback do arquivo local será reconstruído depois',error);}
    };
    try{if(typeof runWhenIdle==='function')runWhenIdle(flush,1200);else setTimeout(flush,80);}catch(error){setTimeout(flush,80);}
    return true;
  }
  function ensureLocalSession(entry,exerciseOverride=null,pendingSync=true){
    try{
      if(CURRENT_USER?.uid!==entry.userId||!registeredStudent())return false;
      if(isDeleted(entry.id,entry.userId))return false;
      const exercise=exerciseOverride||(typeof getE==='function'?getE(entry.workoutId,entry.exerciseId):null);
      if(!exercise)return false;
      if(!Array.isArray(exercise.sessions))exercise.sessions=[];
      const next=sessionDataFromEntry(entry,pendingSync),index=exercise.sessions.findIndex(session=>String(session?.id||'')===String(entry.id));
      if(index>=0)Object.assign(exercise.sessions[index],next);else exercise.sessions.push(next);
      const current=index>=0?exercise.sessions[index]:exercise.sessions[exercise.sessions.length-1];
      try{if(typeof syncSessionToHistory==='function')syncSessionToHistory(current);}catch(error){console.warn('[Team Bulls] histórico local da série será reconstruído depois',error);}
      try{
        if(typeof saveSessionArchive==='function'){
          if(pendingSync)persistPendingArchiveLater(entry.userId,current,entry);
          else saveSessionArchive(entry.userId,[current]);
        }
      }catch(error){console.warn('[Team Bulls] arquivo local da série será reconstruído depois',error);}
      exercise.sessions.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));
      return index<0;
    }catch(error){
      console.warn('[Team Bulls] não foi possível projetar imediatamente o registro pendente no treino',error);
      return false;
    }
  }
  function scheduleLocalProjection(entry,exercise,wid,eid){
    const run=()=>{
      if(CURRENT_USER?.uid!==entry.userId||!registeredStudent())return;
      const latest=queuedEntry(entry.id,entry.userId);
      if(latest)ensureLocalSession(latest,getE(wid,eid)||exercise,true);
      try{if(CUR_WORKOUT===wid&&CUR_EX===eid&&typeof renderExercise==='function')renderExercise();}catch(error){console.warn('[Team Bulls] registro salvo; tela será redesenhada na próxima navegação',error);}
    };
    try{if(typeof requestAnimationFrame==='function')requestAnimationFrame(run);else setTimeout(run,0);}catch(error){setTimeout(run,0);}
  }
  function restorePendingSessions({rerender=false}={}){
    try{
      const uidValue=String(CURRENT_USER?.uid||'');
      if(!uidValue||!registeredStudent())return 0;
      const deleted=new Set(readDeletions(uidValue).entries.map(item=>item.id));
      const queue=readQueue(uidValue);let inserted=0,visible=false;
      try{if(deleted.size)for(const workout of getWorkouts())for(const exercise of(workout.exercises||[])){
        const previous=exercise.sessions||[],next=previous.filter(item=>!deleted.has(String(item.id)));
        if(next.length!==previous.length){exercise.sessions=next;if(CUR_WORKOUT===workout.id&&CUR_EX===exercise.id)visible=true;}
      }}catch(error){}
      for(const entry of queue){
        if(deleted.has(String(entry.id)))continue;
        const projected=getE(entry.workoutId,entry.exerciseId)?.sessions?.find(s=>s.id===entry.id);
        if(projected?.pendingSync&&projected.date===entry.date&&projected.week===entry.week&&
          projected.note===entry.note&&projected.variantId===(entry.variantId||'')&&
          projected.performedTechniqueMode===(entry.performedTechniqueMode||'')&&
          projected.performedExerciseItemId===(entry.performedExerciseItemId||'')&&
          projected.exerciseName===entry.exerciseName&&JSON.stringify(projected.sets)===JSON.stringify(entry.sets))continue;
        const added=ensureLocalSession(entry,null,true);
        if(added)inserted++;
        try{if((added||projected)&&CUR_WORKOUT===entry.workoutId&&CUR_EX===entry.exerciseId)visible=true;}catch(error){}
      }
      // Uma revisão diferente do mesmo registro também altera o peso exibido.
      if(rerender&&visible&&!document.getElementById('modal-session')?.classList.contains('open')&&
        !document.getElementById('modal-edit-session')?.classList.contains('open')){
        try{if(typeof renderExercise==='function')renderExercise();}catch(error){}
      }
      return inserted;
    }catch(error){return 0;}
  }
  function markLocalSynced(entry){
    try{
      if(CURRENT_USER?.uid!==entry.userId||!registeredStudent())return;
      if(isDeleted(entry.id,entry.userId))return;
      const owner=typeof findSessionOwner==='function'?findSessionOwner(entry.id):null;
      if(owner?.session){owner.session.pendingSync=false;syncSessionToHistory?.(owner.session);saveSessionArchive?.(entry.userId,[owner.session]);}
      else ensureLocalSession(entry,null,false);
      if(!document.getElementById('modal-session')?.classList.contains('open')){
        try{if(typeof refreshVisibleSessionHistory==='function')refreshVisibleSessionHistory('student');}catch(error){}
      }
    }catch(error){}
  }
  async function commitEntry(entry){
    if(!networkReady()||CURRENT_USER.uid!==entry.userId)return false;
    if(isDeleted(entry.id,entry.userId))return false;
    const ref=db.collection('sessions').doc(entry.id);
    const current=queuedEntry(entry.id,entry.userId);
    if(!current)return false;
    if(current.revision!==entry.revision){scheduleFlush(80);return false;}
    // Rules 28 negam reads de documentos inexistentes, inclusive consultas
    // otimizadas pelo ID. Criar primeiro evita depender desse read. ID e
    // createdAt estáveis tornam a repetição da mesma criação idempotente.
    try{
      await ref.set(firestorePayload(entry));
    }catch(error){
      if(isDeleted(entry.id,entry.userId))return false;
      if(!String(error?.code||'').includes('permission-denied'))throw error;
      if(!networkReady()||CURRENT_USER?.uid!==entry.userId)return false;
      const review=window.TeamBullsSessionReview;
      if(review){
        const current=()=>networkReady()&&CURRENT_USER.uid===entry.userId&&!isDeleted(entry.id,entry.userId)
          &&queuedEntry(entry.id,entry.userId)?.revision===entry.revision;
        const row=await review.queued(entry,firestorePayload(entry),current);
        if(row){
          if(!current()||!await removeQueued(entry.userId,entry.id,entry.revision))return false;
          if(CURRENT_USER?.uid!==entry.userId)return false;
          clearSyncFailure(entry.userId,entry.id);
          pendingArchiveByUser.get(entry.userId)?.delete(entry.id);
          if(row.state==='approved')markLocalSynced(entry);
          else{
            // Retirar só a projeção da fila. Não apagar a versão confirmada.
            projectDeletion(entry);
            if(row.before){
              const previous={...row.before,id:entry.id,createdAtMs:row.before.createdAt?.toMillis?.()||entry.createdAtMs};
              ensureLocalSession(previous,null,false);
            }
            if(CUR_WORKOUT===entry.workoutId&&CUR_EX===entry.exerciseId)renderExercise();
          }
          review.announce(row);
          return row.state==='approved';
        }
      }
      // Filas antigas podem ter usado serverTimestamp. Se o write anterior
      // chegou ao servidor, o timestamp local não pode substituir createdAt.
      // Somente essa rejeição é reconciliada; não repetimos a criação às cegas.
      const existing=await withTimeout(ref.get({source:'server'}),8000,'reconciliar registro de série');
      if(!existing.exists)throw error;
      assertExistingOwner(existing.data(),entry);
      if(!networkReady()||CURRENT_USER?.uid!==entry.userId)return false;
      const latest=queuedEntry(entry.id,entry.userId);
      if(!latest)return false;
      if(latest.revision!==entry.revision){scheduleFlush(80);return false;}
      if(isDeleted(entry.id,entry.userId))return false;
      await ref.update(mutablePayload(entry));
    }
    if(isDeleted(entry.id,entry.userId)){scheduleFlush(30);return true;}
    const latest=queuedEntry(entry.id,entry.userId);
    if(latest&&latest.revision!==entry.revision){scheduleFlush(30);return true;}
    if(latest){
      if(await removeQueued(entry.userId,entry.id,entry.revision))markLocalSynced(entry);
      else scheduleFlush(80);
    }
    return true;
  }
  async function syncEntry(entry){
    const key=entry.userId+':'+entry.id;
    let task=remoteWrites.get(key);
    if(!task){
      task=commitEntry(entry);remoteWrites.set(key,task);
      task.finally(()=>{if(remoteWrites.get(key)===task)remoteWrites.delete(key);}).catch(()=>{});
    }
    // O timeout libera a interface, mas a Promise real continua identificada:
    // voltar ao app não dispara outra gravação enquanto esta estiver em voo.
    return cloudWrite(task,'sincronizar registro de série');
  }
  async function flushPending({silent=true,onlyId=''}={}){
    if(!networkReady()){restorePendingSessions({rerender:false});return false;}
    const uidValue=String(CURRENT_USER.uid);
    if(flushing){
      if(flushingUid===uidValue)return flushing;
      flushAgain=true;
      return false;
    }
    flushingUid=uidValue;
    flushing=(async()=>{
      restorePendingSessions({rerender:false});
      await Promise.all([ensureQueueReady(uidValue),ensureDeletionsReady(uidValue)]);
      if(!networkReady()||!ownsQueue(uidValue))return false;
      const startedAt=Date.now();let synced=0;
      for(const entry of readDeletions(uidValue).entries.filter(item=>item.pending&&(!onlyId||item.id===onlyId))){
        if(!networkReady()||CURRENT_USER?.uid!==uidValue)break;
        try{if(await syncDeletion(entry))synced++;}catch(error){
          markSyncFailure(uidValue,entry.id,error);
          if(!networkReady()||/timeout|unavailable|unauthenticated|deadline-exceeded/.test(String(error?.code||'')))break;
        }
      }
      const queue=filterDeleted(readQueue(uidValue),uidValue).filter(entry=>!onlyId||entry.id===onlyId);
      if(!queue.length){const pending=pendingCount(uidValue);recordSyncAttempt(uidValue,startedAt,Date.now()-startedAt,synced,pending);return pending===0;}
      for(const entry of queue){
        if(!networkReady()||CURRENT_USER?.uid!==uidValue)break;
        try{
          if(await syncEntry(entry)){synced++;clearSyncFailure(uidValue,entry.id);}
        }catch(error){
          markSyncFailure(uidValue,entry.id,error);
          console.warn('[Team Bulls] Registro preservado, aguardando sincronização',entry.id,error?.code||error?.message);
          if(CURRENT_USER?.uid===uidValue&&CUR_WORKOUT===entry.workoutId&&CUR_EX===entry.exerciseId){try{renderExercise();}catch(renderError){}}
          // Erros próprios de um documento não bloqueiam todos os demais.
          // Falta de rede/autenticação encerra esta passagem, sem retry cego.
          const code=String(error?.code||'');
          if(!networkReady()||code.includes('timeout')||code.includes('unavailable')||code.includes('unauthenticated')||code.includes('deadline-exceeded'))break;
        }
      }
      const pending=pendingCount(uidValue);
      recordSyncAttempt(uidValue,startedAt,Date.now()-startedAt,synced,pending);
      if(!ownsQueue(uidValue))return false;
      if(synced){
        try{runWhenIdle(()=>{if(ownsQueue(uidValue)&&networkReady())saveCloudBackup();},3500);}catch(error){}
        if(!silent)showToast(`✓ ${synced} registro${synced===1?'':'s'} sincronizado${synced===1?'':'s'}`);
      }
      return pending===0;
    })().finally(()=>{flushing=null;flushingUid='';if(flushAgain){flushAgain=false;scheduleFlush(80);}});
    return flushing;
  }

  function scheduleFlush(delay=180){
    clearTimeout(retryTimer);
    retryTimer=setTimeout(()=>{if(flushing){flushAgain=true;return;}flushPending({silent:true}).catch(()=>{});},Math.max(0,delay));
  }

  function installSavePatch(){
    if(typeof saveSession!=='function')return false;
    if(hasPatch(saveSession,'__tbSessionPerf'))return true;
    const base=saveSession;
    const fastSave=async function(){
      if(!registeredStudent())return base.apply(this,arguments);
      const guideWeek=typeof ensureGuidedSessionWeekBeforeSave==='function'?ensureGuidedSessionWeekBeforeSave():null;
      if(guideWeek&&!(await guideWeek))return false;
      const wid=SESSION_WID||CUR_WORKOUT,eid=SESSION_EID||CUR_EX;
      if(!wid||!eid){alert('Erro: exercício não identificado. Feche e tente novamente.');return;}
      const date=document.getElementById('input-session-date')?.value;
      if(!date){alert('Selecione a data!');return;}
      const week=parseInt(document.getElementById('input-session-week')?.value,10);
      if(!week||week<1||week>8){alert('Selecione a semana de treino!');return;}
      const note=String(document.getElementById('input-session-note')?.value||'').trim();
      const exercise=typeof sessionExerciseForSave==='function'?sessionExerciseForSave(wid,eid):getE(wid,eid);
      if(!exercise){alert('Erro: exercício não encontrado. Atualize a tela e tente novamente.');return;}
      const variant=selectedVariantData(exercise,'input-session-variant');
      const performedTechniqueMode=selectedPerformedTechniqueMode(exercise);
      const sets=readSessionSetRows('sets-editor');
      if(!sets)return;
      if(!sets.length){alert('Registre ao menos uma série realizada.');return;}
      if(sets.length>60){alert('Registre no máximo 60 séries por sessão. Os campos foram mantidos.');return false;}
      LAST_SESSION_WEEK=week;
      if(!beginAction('save-session','modal-session')){showToast('O registro está sendo guardado. Aguarde um instante.');return false;}
      const button=document.querySelector?.('#modal-session .btn-primary'),buttonLabel=button?.textContent;
      if(button){button.textContent='GUARDANDO...';button.setAttribute('aria-busy','true');}
      try{
        const ownerUid=String(CURRENT_USER.uid);
        const sessionId=SESSION_CREATE_ID||(SESSION_CREATE_ID=draftId('sessions')),stamp=Date.now();
        const entry={
          id:sessionId,userId:ownerUid,workoutId:wid,exerciseId:eid,exerciseName:exercise.name,date,week,note,sets,
          performedTechniqueMode,...variant,queuedAt:stamp,createdAtMs:stamp,revision:0
        };
        let queued=false;try{queued=await enqueue(entry);}catch(queueError){recordLocalSaveFailure(ownerUid,queueError);throw queueError;}
        if(!queued){const queueError=new Error('Não foi possível guardar o registro neste aparelho. Os campos foram mantidos.');recordLocalSaveFailure(ownerUid,queueError);throw queueError;}
        recordLocalSaveSuccess(ownerUid);
        if(CURRENT_USER?.uid!==ownerUid||!registeredStudent())return true;
        if(SESSION_CREATE_ID===sessionId&&(SESSION_WID||CUR_WORKOUT)===wid&&(SESSION_EID||CUR_EX)===eid){
          SESSION_CREATE_ID=null;
          // The queue is durable. Draft cleanup can finish after the modal closes.
          void window.TeamBullsWorkflowDrafts?.confirmed?.('modal-session')?.catch?.(()=>{});
          try{closeModal('modal-session');}catch(error){}
          try{resetRestTimer();}catch(error){}
          try{showToast('✓ Registro guardado no aparelho. Aguardando sincronização.');}catch(error){}
        }
        scheduleLocalProjection(entry,exercise,wid,eid);
        scheduleFlush(40);
        return true;
      }catch(error){
        console.error('[Team Bulls] Falha no registro rápido de série',error);
        alert('Erro ao registrar série: '+(error?.message||error));
        return false;
      }finally{
        endAction('save-session','modal-session');
        if(button){button.textContent=buttonLabel;button.removeAttribute('aria-busy');}
      }
    };
    fastSave.__tbSessionPerf=true;
    fastSave.__tbBase=base;
    saveSession=fastSave;
    return true;
  }

  function installFlushBridge(){
    const TB=window.TeamBulls107;if(!TB)return false;
    if(TB.flushPendingMutationSync?.__tbSessionPerf)return true;
    const base=typeof TB.flushPendingMutationSync==='function'?TB.flushPendingMutationSync.bind(TB):async()=>{};
    const combined=async function(){
      restorePendingSessions({rerender:false});
      await Promise.allSettled([Promise.resolve(base()),flushPending({silent:true})]);
    };
    combined.__tbSessionPerf=true;
    TB.flushPendingMutationSync=combined;
    return true;
  }
  function exposeApi(){
    window.TeamBullsSessionPerformance=Object.freeze({
      version:VERSION,
      syncItems:()=>registeredStudent()?[
        ...filterDeleted(readQueue(String(CURRENT_USER.uid)),String(CURRENT_USER.uid)).map(entry=>({id:entry.id,type:'session',label:entry.exerciseName||'Registro de séries',date:entry.date,status:syncFailureFor(entry.id)?'failed':'pending'})),
        ...readDeletions(String(CURRENT_USER.uid)).entries.filter(entry=>entry.pending).map(entry=>({id:entry.id,type:'session',label:'Exclusão de registro',status:'pending'}))
      ]:[],
      retry:async id=>{if(!registeredStudent())return false;const owner=String(CURRENT_USER.uid);if(flushing)await flushing;if(CURRENT_USER?.uid!==owner)return false;return flushPending({silent:false,onlyId:String(id)});},
      pending:(uidValue=String(CURRENT_USER?.uid||''))=>ownsQueue(uidValue)?pendingCount(uidValue):0,
      diagnostics:syncDiagnostics,
      failureFor:syncFailureFor,
      ready:(uidValue=String(CURRENT_USER?.uid||''))=>ownsQueue(uidValue)?Promise.all([ensureQueueReady(uidValue),ensureDeletionsReady(uidValue)]):Promise.resolve(),
      sessions:(uidValue=String(CURRENT_USER?.uid||''))=>uidValue===CURRENT_USER?.uid&&registeredStudent()?filterDeleted(readQueue(uidValue),uidValue).map(entry=>sessionDataFromEntry(entry,true)):[],
      hasPending:(id,uidValue=String(CURRENT_USER?.uid||''))=>ownsQueue(uidValue)&&pendingSession(id,uidValue),
      getPending:(id,uidValue=String(CURRENT_USER?.uid||''))=>ownsQueue(uidValue)?queuedEntry(id,uidValue):null,
      updatePending,
      discardPending,
      requestDelete,
      filterDeleted,
      isDeletePending:(id,uidValue=String(CURRENT_USER?.uid||''))=>CURRENT_USER?.uid===uidValue&&registeredStudent()&&readDeletions(uidValue).entries.some(item=>item.id===String(id)&&item.pending),
      isDeleted:(id,uidValue=String(CURRENT_USER?.uid||''))=>CURRENT_USER?.uid===uidValue&&registeredStudent()&&isDeleted(id,uidValue),
      pendingDeletes:(uidValue=String(CURRENT_USER?.uid||''))=>CURRENT_USER?.uid===uidValue&&registeredStudent()?readDeletions(uidValue).entries.filter(item=>item.pending).length:0,
      restore:()=>restorePendingSessions({rerender:true}),
      flush:()=>flushPending({silent:false}),
      schedule:()=>scheduleFlush(80)
    });
  }
  function install(){
    const saveOk=installSavePatch(),flushOk=installFlushBridge();
    if(saveOk&&flushOk){exposeApi();restorePendingSessions({rerender:true});return true;}
    return false;
  }

  function recoverAndSchedule(delay=180){
    if(!registeredStudent())return;
    const userId=String(CURRENT_USER.uid);
    if(recovery?.userId===userId)return;
    const request={userId};
    recovery=request;
    Promise.all([ensureQueueReady(userId),ensureDeletionsReady(userId)]).then(()=>{
      if(recovery!==request||!ownsQueue(userId))return;
      restorePendingSessions({rerender:true});scheduleFlush(delay);
    }).catch(error=>console.warn('[Team Bulls] Não foi possível recuperar a fila de registros.',error))
      .finally(()=>{if(recovery===request)recovery=null;});
  }
  if(!install())window.addEventListener('team-bulls-v107-ready',()=>{install();recoverAndSchedule();},{once:true});
  window.addEventListener('team-bulls-runtime-state',()=>restorePendingSessions({rerender:true}));
  window.addEventListener('team-bulls-student-runtime-ready',()=>{restorePendingSessions({rerender:true});recoverAndSchedule();});
  window.addEventListener('online',()=>recoverAndSchedule(250));
  window.addEventListener('pageshow',()=>recoverAndSchedule(250));
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recoverAndSchedule(350);});
  [900,2600,7000].forEach(delay=>setTimeout(()=>{install();recoverAndSchedule(0);},delay));
  recoverAndSchedule();
})();
