import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const core=fs.readFileSync(new URL('../../app_v10_10_9_core.js',import.meta.url),'utf8');
const start=core.indexOf('function localFreeMealDbFor(');
const end=core.indexOf('\n}',core.indexOf('function deleteCurrentFreeMealLog(',start))+2;
if(start<0||end<=start)throw Error('Trecho de refeições livres não localizado.');

async function setup(page){
  await page.route('**/free-meal-test/',route=>route.fulfill({contentType:'text/html',body:`
    <input id="input-free-log-date"><input id="input-free-log-name"><input id="input-free-log-calories">
    <input id="input-free-log-notes"><input id="input-free-log-photo"><img id="free-meal-photo-preview">
    <select id="input-free-log-catalog"></select><div id="modal-free-meal-log"></div>
    <div id="free-meal-logs"></div><div id="free-meal-logs-empty"></div>
    <div id="ts-free-meal-logs"></div><div id="ts-free-meal-logs-empty"></div>`}));
  await page.goto('/free-meal-test/');
  await page.evaluate(()=>{
    const writes=[],events=[],uploads=[],reads=[];
    const student=uid=>({uid,trainerId:'coach',status:'active',role:'student'});
    const noop=()=>{},metadata={fromCache:false,hasPendingWrites:false};
    Object.assign(window,{
      CURRENT_USER:student('student-a'),auth:{currentUser:{uid:'student-a'}},AUTH_STATE_REVISION:1,
      MODE:'cloud',ACCESS_MODE:'cloud',LOCAL_GUEST_OWNER:'guest',LOCAL_OWNER_UID:'student-a',
      VIEW_STUDENT:null,INACTIVE_UID:'',FREE_MEAL_LOGS:[],FREE_MEAL_LOGS_UID:'',FREE_MEAL_LOG_LOAD_SEQ:0,
      FREE_MEAL_PENDING_PHOTO:'',FREE_MEAL_CATALOG:{items:[]},writes,events,uploads,reads,
      photoA:'data:image/jpeg;base64,YQ==',photoB:'data:image/jpeg;base64,Yg==',
      switchAccount(uid){
        AUTH_STATE_REVISION++;
        CURRENT_USER=uid==='coach'?{uid,role:'trainer',status:'active'}:student(uid);
        auth.currentUser={uid};VIEW_STUDENT=uid==='coach'?student('student-a'):null;
        LOCAL_OWNER_UID=uid;
      },
      activeScreenId:()=>'screen-home',uid:()=>'entry-a',today:()=>'2027-01-02',fmt:String,esc:String,jsArg:JSON.stringify,
      safePhotoDataUrl:value=>value||'',safePhotoPath:value=>value||'',
      photoStoragePath:(kind,owner,id)=>kind+'/'+owner+'/'+id+'.jpg',
      localKeyFor:uid=>'db-'+uid,parseStoredLocal:value=>JSON.parse(value||'{"freeMealLogs":[]}'),
      mediaPut:async()=>false,dataUrlToBlob:value=>new Blob([value]),hydrateSecureImages:noop,
      beginAction:()=>true,endAction:noop,openModal:noop,closeModal:id=>events.push(id),
      alert:message=>events.push(message),showToast:message=>events.push(message),
      cloudWriteError:error=>error.message,cloudWrite:promise=>promise,cloudGet:ref=>ref.get(),
      firebase:{firestore:{FieldValue:{serverTimestamp:()=>1},FieldPath:{documentId:()=>'__name__'}}},
      uploadCloudPhoto:(kind,owner,id,dataUrl)=>new Promise(resolve=>{
        uploads.push({owner,id,dataUrl});window.releaseUpload=()=>resolve(photoStoragePath(kind,owner,id));
      }),
      deleteCloudPhoto:path=>events.push(path),
      db:{collection:()=>({
        where(field,op,value){if(field==='userId'&&op==='==')this.owner=value;return this;},limit(){return this;},
        orderBy(field){this.order=field;return this;},
        startAt(key){this[this.order]=key;return this;},
        endAt(key){if(this.order!=='__name__'||this.__name__!==key)throw Error('Intervalo aberto');return this;},
        doc(id){return {get:async()=>({id,exists:false,metadata}),set:async value=>writes.push(value)};},
        async get(){
          reads.push([CURRENT_USER.uid,this.owner]);
          if(CURRENT_USER.role==='trainer')throw Object.assign(Error('Acesso recusado'),{code:'permission-denied'});
          return {docs:[],empty:true,metadata};
        }
      })}
    });
  });
  const session=core.slice(core.indexOf('function capturePhotoSession('),core.indexOf('function hydrateSecureImages('));
  await page.addScriptTag({content:session+core.slice(start,end)});
}

test('trocar de aluno durante o envio de uma foto mantém a refeição pendente na conta de origem',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    openFreeMealLogModal();
    document.getElementById('input-free-log-name').value='Refeição A';
    FREE_MEAL_PENDING_PHOTO=photoA;
    window.saving=saveFreeMealLog();
  });
  await expect.poll(()=>page.evaluate(()=>uploads)).toEqual([{owner:'student-a',id:'entry-a',dataUrl:'data:image/jpeg;base64,YQ=='}]);
  const result=await page.evaluate(async()=>{
    switchAccount('student-b');
    openFreeMealLogModal();
    FREE_MEAL_PENDING_PHOTO=photoB;
    events.length=0;
    releaseUpload();
    await saving;
    return {writes,events,photo:FREE_MEAL_PENDING_PHOTO,logs:FREE_MEAL_LOGS,
      first:localFreeMealDbFor('student-a').freeMealLogs,second:localFreeMealDbFor('student-b').freeMealLogs};
  });
  expect(result.writes).toEqual([]);
  expect(result.events).toEqual([]);
  expect(result.photo).toBe('data:image/jpeg;base64,Yg==');
  expect(result.logs).toEqual([]);
  expect(result.second).toEqual([]);
  expect(result.first).toEqual([expect.objectContaining({
    userId:'student-a',pendingSync:true,mealName:'Refeição A',dataUrl:'data:image/jpeg;base64,YQ=='
  })]);
});

test('consulta recusada ao treinador não recupera fotos da conta local do aluno',async({page})=>{
  await setup(page);
  const result=await page.evaluate(async()=>{
    saveLocalFreeMealDb('student-a',{freeMealLogs:[{id:'entry-a',userId:'student-a',mealName:'Refeição A',dataUrl:photoA}]});
    switchAccount('coach');
    const rows=await loadFreeMealLogs('student-a');
    renderFreeMealLogs('ts-free-meal-logs','ts-free-meal-logs-empty',true);
    return {reads,rows,logs:FREE_MEAL_LOGS,photos:document.querySelectorAll('#ts-free-meal-logs img').length};
  });
  expect(result.reads).toEqual([['coach','student-a']]);
  expect(result.rows).toEqual([]);
  expect(result.logs).toEqual([]);
  expect(result.photos).toBe(0);
});

test('perda da confirmação após upload não apaga a foto nem duplica a entrega na retomada',async({page})=>{
  await setup(page);
  const state=await page.evaluate(async()=>{
    let remote=null,fail=true;
    const base=db.collection;
    db.collection=()=>{
      const query=base();
      query.where=function(field,op,value){this[field]=value;return this;};
      query.get=async()=>{
        if(query.userId!=='student-a')throw Error('Consulta sem aluno');
        if(query.__name__)reads.push(query.__name__);
        return {docs:remote?[{id:'entry-a',data:()=>remote}]:[]};
      };
      query.doc=id=>({set:async payload=>{
        writes.push(id);
        remote=payload;
        if(fail)throw Object.assign(Error('Sem resposta'),{code:'unavailable'});
      }});
      return query;
    };
    uploadCloudPhoto=async(kind,owner,id)=>{uploads.push(id);return photoStoragePath(kind,owner,id);};
    openFreeMealLogModal();
    document.getElementById('input-free-log-name').value='Lanche';
    FREE_MEAL_PENDING_PHOTO=photoA;
    await saveFreeMealLog();
    const pending=()=>localFreeMealDbFor('student-a').freeMealLogs[0].pendingSync;
    const before=pending(),visible=FREE_MEAL_LOGS.find(row=>row.id==='entry-a')?.pendingSync;
    fail=false;
    await Promise.all([resumeFreeMealLogs(),resumeFreeMealLogs(),syncPendingFreeMealLogs('student-a')]);
    return {before,visible,after:pending(),writes,reads,uploads,deleted:events.some(item=>item.startsWith('freeMealLogs/'))};
  });
  expect(state).toEqual({before:true,visible:true,after:false,writes:['entry-a'],reads:['entry-a','entry-a'],uploads:['entry-a'],deleted:false});
});

test('cache, foto diferente e alteração posterior preservam a pendência até a confirmação exata',async({page})=>{
  await setup(page);
  const result=await page.evaluate(async()=>{
    const record=normalizeFreeMealLog({id:'entry-a',userId:'student-a',pendingSync:true,mealName:'Lanche',dataUrl:photoA});
    saveLocalFreeMealDb('student-a',{freeMealLogs:[record]});
    const pending=()=>localFreeMealDbFor('student-a').freeMealLogs[0].pendingSync;
    let mode='cache';
    const base=db.collection;
    db.collection=()=>{
      const q=base();
      q.get=async()=>{
        if(mode==='edited')saveLocalFreeMealDb('student-a',{freeMealLogs:[{...record,notes:'mais recente'}]});
        return {metadata:{fromCache:mode==='cache'},docs:[{id:'entry-a',metadata:{hasPendingWrites:mode==='pending'},
          data:()=>({...record,dataUrl:mode==='photo'?photoB:photoA,notes:mode==='ok'?'mais recente':''})}]};
      };
      return q;
    };
    const states=[];
    for(mode of ['cache','pending','photo','edited','old','ok']){await syncPendingFreeMealLogs('student-a');states.push(pending());}
    return {states,writes,uploads};
  });
  expect(result).toEqual({states:[true,true,true,true,true,false],writes:[],uploads:[]});
});

test('a leitura de um treinador não pode terminar na ficha de outro aluno',async({page})=>{
  await setup(page);
  const state=await page.evaluate(async()=>{
    switchAccount('coach');
    const base=db.collection;
    db.collection=()=>{
      const q=base();
      q.get=async()=>{
        VIEW_STUDENT={uid:'student-b'};
        return {docs:[{id:'entry-a',data:()=>({userId:'student-a',dataUrl:photoA})}]};
      };
      return q;
    };
    const rows=await loadFreeMealLogs('student-a');
    return {rows,logs:FREE_MEAL_LOGS};
  });
  expect(state).toEqual({rows:[],logs:[]});
});

test('retomada com foto local e conexão restabelecida mantém mudanças feitas durante a gravação',async({page})=>{
  await setup(page);
  const state=await page.evaluate(async()=>{
    const media=new Map();
    window.LOCAL_DB={workouts:[]};
    window.mediaPut=async(key,blob)=>{
      media.set(key,blob);
      saveLocalFreeMealDb('student-a',{workouts:[{id:'treino-novo'}],freeMealLogs:[]});
      return true;
    };
    window.mediaGet=async key=>media.get(key);
    window.blobToDataUrl=blob=>blob.text();
    window.mediaObjectUrl=async key=>'blob:'+key;
    uploadCloudPhoto=async()=>{uploads.push('storage');return '';};
    let online=false;
    Object.defineProperty(navigator,'onLine',{get:()=>online});
    openFreeMealLogModal();
    document.getElementById('input-free-log-name').value='Lanche';
    FREE_MEAL_PENDING_PHOTO=photoA;
    await saveFreeMealLog();
    const before=localFreeMealDbFor('student-a');
    const count=writes.length;
    online=true;
    window.activeScreenId=()=>'screen-home';
    await Promise.all([resumeFreeMealLogs(),resumeFreeMealLogs()]);
    return {workouts:before.workouts,key:before.freeMealLogs[0].photoKey,count,after:LOCAL_DB.freeMealLogs[0].pendingSync,
      writes:writes.map(row=>[row.userId,row.dataUrl])};
  });
  expect(state).toEqual({workouts:[{id:'treino-novo'}],key:'freeMeal/student-a/entry-a',count:0,after:false,
    writes:[['student-a','data:image/jpeg;base64,YQ==']]});
});

test('a espera da rede não prende o botão e uma segunda edição não é fechada pela primeira',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.endAction=()=>events.push('liberado');
    openFreeMealLogModal();
    document.getElementById('input-free-log-name').value='Lanche';
    FREE_MEAL_PENDING_PHOTO=photoA;
    window.saving=saveFreeMealLog();
  });
  await expect.poll(()=>page.evaluate(()=>uploads.length)).toBe(1);
  const result=await page.evaluate(async()=>{
    const before=events.slice();
    openFreeMealLogModal();
    FREE_MEAL_PENDING_PHOTO=photoB;
    document.getElementById('input-free-log-name').value='Outra refeição';
    events.length=0;
    releaseUpload();
    await saving;
    return {before,events,photo:FREE_MEAL_PENDING_PHOTO,name:document.getElementById('input-free-log-name').value};
  });
  expect(result.before).toContain('liberado');
  expect(result.before).toContain('modal-free-meal-log');
  expect(result.events).toEqual([]);
  expect(result.photo).toBe('data:image/jpeg;base64,Yg==');
  expect(result.name).toBe('Outra refeição');
});

test('sem espaço para gravar, a foto e o formulário continuam disponíveis e não há envio',async({page})=>{
  await setup(page);
  const result=await page.evaluate(async()=>{
    openFreeMealLogModal();document.getElementById('input-free-log-name').value='Lanche';
    FREE_MEAL_PENDING_PHOTO=photoA;
    Storage.prototype.setItem=()=>{throw new DOMException('Sem espaço','QuotaExceededError');};
    await saveFreeMealLog();
    return {uploads,events,photo:FREE_MEAL_PENDING_PHOTO};
  });
  expect(result.uploads).toEqual([]);
  expect(result.events.join(' ')).toContain('Libere espaço');
  expect(result.events).not.toContain('modal-free-meal-log');
  expect(result.photo).toBe('data:image/jpeg;base64,YQ==');
});
