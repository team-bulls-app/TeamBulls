/* Private, owner-scoped recovery data. Never syncs form contents to a server. */
(()=>{
  'use strict';if(window.TeamBullsWorkflowStorage)return;
  const version='10.10.71-workflowstorage6',PREFIX='team_bulls_workflow_v1_',TTL=7*86400000;
  let opening=null;const flights=new Map();
  const owner=()=>{try{return String(CURRENT_USER?.uid||((typeof MODE!=='undefined'&&MODE==='local')?(typeof LOCAL_OWNER_UID!=='undefined'&&LOCAL_OWNER_UID||'local-guest'):'')||'');}catch{return'';}};
  const allowed=scope=>!!scope?.owner&&scope.owner===owner()&&['draft','draft-sync','baseline','delivery','receipt'].includes(scope.kind)&&String(scope.id||'').length>0&&String(scope.id).length<=500;
  const key=scope=>JSON.stringify([scope.owner,scope.kind,String(scope.subject||''),String(scope.id)]);
  function open(){
    if(opening)return opening;
    const pending=new Promise(resolve=>{
      if(typeof indexedDB==='undefined'){resolve(null);return;}
      let settled=false;
      const finish=database=>{
        // Uma abertura que terminou depois do limite não deve manter uma
        // conexão órfã nem invalidar outra abertura mais recente.
        if(settled){database?.close();return;}
        settled=true;clearTimeout(timer);resolve(database);
      };
      const timer=setTimeout(()=>finish(null),2000);
      try{
        const request=indexedDB.open('team-bulls-workflow-v1',2);
        request.onupgradeneeded=()=>{
          const db=request.result;
          if(!db.objectStoreNames.contains('records')){
            const records=db.createObjectStore('records',{keyPath:'key'});
            records.createIndex('owner','owner');
          }
          if(!db.objectStoreNames.contains('recordSummaries')){
            const summaries=db.createObjectStore('recordSummaries',{keyPath:'key'});
            summaries.createIndex('owner','owner');
            const cursor=request.transaction.objectStore('records').openCursor();
            cursor.onsuccess=()=>{const item=cursor.result;if(item){summaries.put(metadata(item.value));item.continue();}};
          }
        };
        request.onsuccess=()=>finish(request.result);
        request.onerror=request.onblocked=()=>finish(null);
      }catch{finish(null);}
    });
    opening=pending;
    pending.then(database=>{
      const invalidate=()=>{if(opening===pending)opening=null;};
      if(!database){invalidate();return;}
      database.onclose=invalidate;
      database.onversionchange=()=>{invalidate();database.close();};
    });
    return pending;
  }
  function metadata(value){const copy={...value,files:(value.files||[]).map(({blob,...item})=>item)};delete copy.writes;return copy;}
  async function transaction(mode,run,summary=false,mayReopen=true){
    const connection=open(),database=await connection;
    if(!database)return{available:false};
    let tx;
    try{tx=database.transaction(summary?'recordSummaries':['records','recordSummaries'],mode);}
    catch(error){
      // No retorno da suspensão a conexão pode estar fechada, sem evento
      // "close". Só repetimos a abertura se nenhuma operação começou.
      if(error?.name==='InvalidStateError'){
        if(opening===connection)opening=null;
        if(mayReopen)return transaction(mode,run,summary,false);
      }
      return{available:false};
    }
    return new Promise(resolve=>{
      let result;
      const finish=value=>{clearTimeout(timer);resolve(value);};
      const timer=setTimeout(()=>{
        try{tx.abort();}catch{}
        if(opening===connection){opening=null;try{database.close();}catch{}}
        finish({available:false});
      },2500);
      tx.oncomplete=()=>finish({available:true,result});
      tx.onabort=tx.onerror=()=>finish({available:false});
      try{run(tx.objectStore(summary?'recordSummaries':'records'),value=>{result=value;},tx);}
      catch{try{tx.abort();}catch{}finish({available:false});}
    });
  }
  function fallbackRead(scope){try{const value=JSON.parse(localStorage.getItem(PREFIX+encodeURIComponent(key(scope)))||'null');return value?.owner===scope.owner?value:null;}catch{return null;}}
  function retained(value){
    const age=Date.now()-Number(value?.updatedAt||0);
    if(!Number.isFinite(age))return false;
    // Ajustar o relógio para trás não pode ocultar pendências de envio.
    if((value.kind==='receipt'||value.kind==='delivery')&&value.status!=='confirmed')return true;
    return age>=0&&age<(['draft','draft-sync'].includes(value.kind)?90*86400000:TTL);
  }
  function reportMediaState(value){
    // Nas versões anteriores, a suspensão podia interromper a segunda
    // gravação e deixar só o texto marcado como pronto para envio.
    if(value.kind==='delivery'&&value.source==='report-outbox'&&value.mediaRequired&&!value.files?.length&&
      (value.status==='report-queued'||value.status==='report-blocked'&&value.reason==='files')){
      return {...value,status:'report-incomplete',reason:'files'};
    }
    return value;
  }
  function unpack(value){if(!value)return value;return reportMediaState({...value,files:(value.files||[]).map(item=>item.blob instanceof ArrayBuffer?{...item,blob:new Blob([item.blob],{type:item.binaryType||item.type||'application/octet-stream'})}:item)});}
  function validRecord(value,scope){return allowed(value)&&value.key===key(scope)&&value.key===key(value)&&retained(value);}
  function newest(stored,fallback){
    return fallback&&(!stored||Number(fallback.updatedAt)>Number(stored.updatedAt))?fallback:stored;
  }
  async function get(scope,{requireRead=false}={}){
    if(!allowed(scope))return null;
    const result=await transaction('readonly',(store,done)=>{const request=store.get(key(scope));request.onsuccess=()=>done(request.result);});
    if(!allowed(scope))return null;
    if(requireRead&&!result.available&&typeof indexedDB!=='undefined')throw Object.assign(new Error('Falha na consulta local.'),{code:'team-bulls/storage-unavailable'});
    const stored=result.result,fallback=fallbackRead(scope);
    return unpack(newest(validRecord(stored,scope)?stored:null,validRecord(fallback,scope)?fallback:null));
  }
  // A confirmação de um envio anterior não pode apagar nem bloquear outra
  // versão do mesmo pedido. Compare os metadados na transação de escrita,
  // sem carregar novamente as seis fotos.
  function sameDelivery(scope,expected,stored){
    const fallback=fallbackRead(scope);
    const current=newest(validRecord(stored,scope)?stored:null,validRecord(fallback,scope)?fallback:null);
    if(!current||current.source!=='report-outbox'||current.status!==expected.status||
      current.updatedAt!==expected.updatedAt||current.deliveryRevision!==expected.deliveryRevision)return false;
    // Compatibilidade com as filas anteriores à identificação por revisão.
    return !!current.deliveryRevision||current.payload?.startedAt===expected.payload?.startedAt&&
      JSON.stringify(current.payload?.answers)===JSON.stringify(expected.payload?.answers);
  }
  function sameDraft(scope,expected,stored){
    const fallback=fallbackRead(scope);
    const current=newest(validRecord(stored,scope)?stored:null,validRecord(fallback,scope)?fallback:null);
    if(scope.kind!=='draft'||!current||current.key!==expected.key||current.updatedAt!==expected.updatedAt)return false;
    if(current.localRevision||expected.localRevision)return current.localRevision===expected.localRevision;
    // Rascunhos anteriores ao identificador local por gravação.
    return current.backupRevision===expected.backupRevision&&JSON.stringify(current.fields)===JSON.stringify(expected.fields);
  }
  function guardedWrite(scope,expected,tx,apply,done,matches=sameDelivery){
    if(!expected){apply();return;}
    const request=tx.objectStore('recordSummaries').get(key(scope));
    request.onsuccess=()=>{
      if(allowed(scope)&&matches(scope,expected,request.result))apply();
      else done(false);
    };
  }
  async function putNow(scope,data,expected,requireMedia){
    if(!allowed(scope))return{ok:false,media:false};
    const value={...data,key:key(scope),owner:scope.owner,kind:scope.kind,subject:String(scope.subject||''),id:String(scope.id),updatedAt:Date.now()};
    if(scope.kind==='delivery'&&value.source==='report-outbox'){
      value.deliveryRevision=globalThis.crypto?.randomUUID?.()||value.updatedAt+'-'+Math.random().toString(36).slice(2);
    }
    if(scope.kind==='draft')value.localRevision=globalThis.crypto?.randomUUID?.()||value.updatedAt+'-'+Math.random().toString(36).slice(2);
    let packed;try{packed={...value,files:await Promise.all((value.files||[]).map(async item=>typeof Blob!=='undefined'&&item.blob instanceof Blob?{...item,binaryType:item.blob.type,blob:await item.blob.arrayBuffer()}:item))};}catch{return{ok:false,media:false};}if(!allowed(scope))return{ok:false,media:false};
    const result=await transaction('readwrite',(store,done,tx)=>{
      if(!allowed(scope))return;
      guardedWrite(scope,expected,tx,()=>{
        store.put(packed);tx.objectStore('recordSummaries').put(metadata(value));done(true);
      },done);
    });
    if(!allowed(scope))return{ok:false,media:false};
    if(result.available&&result.result){try{localStorage.removeItem(PREFIX+encodeURIComponent(key(scope)));}catch{}return{ok:true,media:true};}
    // Uma recuperação da nuvem precisa manter a cópia anterior se não couberem as fotos.
    if(requireMedia&&value.files?.length)return{ok:false,media:false};
    if(expected&&(typeof indexedDB!=='undefined'||!sameDelivery(scope,expected)))return{ok:false,media:false};
    // Se a fila já possui as fotos, uma falha ao atualizar apenas o estado
    // não deve sobrepor a cópia completa com uma versão textual mais nova.
    if(scope.kind==='delivery'&&data.source==='report-outbox'&&data.key===value.key&&value.files?.length)return{ok:false,media:false};
    try{
      // Gravar o estado e o texto juntos evita uma janela em que outra aba
      // ou uma reabertura poderia considerar o relatório completo.
      const light=reportMediaState({...value,files:[],mediaRequired:!!value.mediaRequired||!!value.files?.length||!!value.writes});
      delete light.writes;
      const json=JSON.stringify(light);
      if(json.length>220000)throw new Error('draft too large');
      localStorage.setItem(PREFIX+encodeURIComponent(key(scope)),json);
      return{ok:true,media:!value.files?.length&&!value.writes};
    }catch{return{ok:false,media:false};}
  }
  function put(scope,data,{expectedDelivery,requireMedia=false}={}){
    if(!allowed(scope))return Promise.resolve({ok:false,media:false});const id=key(scope),previous=flights.get(id)||Promise.resolve();
    const task=previous.catch(()=>{}).then(()=>putNow(scope,data,expectedDelivery,requireMedia)).finally(()=>{if(flights.get(id)===task)flights.delete(id);});flights.set(id,task);return task;
  }
  async function remove(scope,{expectedDelivery,expectedDraft}={}){
    if(!allowed(scope))return false;await flights.get(key(scope))?.catch(()=>{});if(!allowed(scope))return false;
    const result=await transaction('readwrite',(store,done,tx)=>{
      if(!allowed(scope))return;
      guardedWrite(scope,expectedDraft||expectedDelivery,tx,()=>{
        store.delete(key(scope));tx.objectStore('recordSummaries').delete(key(scope));done(true);
      },done,expectedDraft?sameDraft:sameDelivery);
    });
    if(!allowed(scope))return false;
    // removeItem também retorna normalmente para uma chave inexistente.
    // Isso não comprova a remoção da entrega no banco principal.
    const removed=typeof indexedDB==='undefined'||result.available&&result.result===true;
    if(!removed&&(scope.kind==='delivery'||expectedDraft))return false;
    if(expectedDraft){
      const fallback=fallbackRead(scope);
      if(typeof indexedDB==='undefined'&&!sameDraft(scope,expectedDraft))return false;
      if(fallback&&!sameDraft(scope,expectedDraft)&&fallback.updatedAt>=expectedDraft.updatedAt)return false;
    }
    if(expectedDelivery&&typeof indexedDB==='undefined'&&!sameDelivery(scope,expectedDelivery))return false;
    try{localStorage.removeItem(PREFIX+encodeURIComponent(key(scope)));return removed;}catch{return false;}
  }
  // Abrir o banco não garante que a leitura de metadados foi concluída.
  async function listWithStatus(kind){
    const uid=owner();if(!uid)return{available:false,rows:[]};
    const result=await transaction('readonly',(store,done)=>{const request=store.index('owner').getAll(uid);request.onsuccess=()=>done(request.result);},true);
    if(owner()!==uid)return{available:false,rows:[]};
    let available=result.available&&Array.isArray(result.result);
    const values=new Map();
    for(const value of result.result||[])if(validRecord(value,value))values.set(value.key,value);
    const prefix=PREFIX+encodeURIComponent('['+JSON.stringify(uid)+',');
    try{
      for(let i=0;i<localStorage.length;i++){
        const name=localStorage.key(i);if(!name?.startsWith(prefix))continue;
        let value;
        try{value=JSON.parse(localStorage.getItem(name)||'null');}catch{available=false;continue;}
        if(validRecord(value,value)&&name===PREFIX+encodeURIComponent(value.key)){
          values.set(value.key,newest(values.get(value.key),value));
        }
      }
    }catch{available=false;}
    const rows=[...values.values()].filter(value=>!kind||value.kind===kind).map(unpack).sort((a,b)=>b.updatedAt-a.updatedAt);
    return{available,rows};
  }
  async function list(kind){return(await listWithStatus(kind)).rows;}
  window.TeamBullsWorkflowStorage=Object.freeze({version,owner,get,put,remove,list,listWithStatus,ready:open});
})();
