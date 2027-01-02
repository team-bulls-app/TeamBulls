import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../../modules/sync-health-v10_10_77.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../../styles_v10_10_9.css',import.meta.url),'utf8');
const storageSource=readFileSync(new URL('../../modules/workflow-storage-v10_10_71.js',import.meta.url),'utf8');
const draftSource=readFileSync(new URL('../../modules/cloud-drafts-v10_10_77.js',import.meta.url),'utf8');
const core=readFileSync(new URL('../../app_v10_10_9_core.js',import.meta.url),'utf8');
async function fixture(page,role='student'){
  await page.route('**/*',route=>route.request().isNavigationRequest()
    ?route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <div id="app"><div id="screen-trainer" class="screen active"><main class="content trainer-central-content">
      <nav id="tb-trainer-home-tabs" class="tb-hub-tabs"><button>Alunos</button></nav></main></div>
      <div id="student-report-outbox" hidden></div></div>`})
    :route.abort());
  await page.goto('http://127.0.0.1:43872/health-fixture/');
  await page.addStyleTag({content:css});
  await page.evaluate(role=>{
    const uid=role==='trainer'?'coach':'student1';
    const actor={uid,role,status:'active'};
    Object.assign(window,{
      MODE:'cloud',CURRENT_USER:actor,auth:{currentUser:{uid}},AUTH_STATE_REVISION:1,
      firebase:{firestore:{FieldValue:{serverTimestamp:()=>1234}}},
      showScreen:id=>{for(const screen of document.querySelectorAll('.screen'))screen.classList.toggle('active',screen.id===id);},
      goTrainer:()=>window.showScreen('screen-trainer'),writes:[],reads:[],deletions:[],
      localFreeMealDbFor:()=>({freeMealLogs:[{pendingSync:true,userId:'student1',dataUrl:'data:image/jpeg;base64,YQ=='}, {pendingSync:true,userId:'other'}]}),
      TeamBullsWorkflowStorage:{owner:()=>CURRENT_USER.uid,listWithStatus:async()=>({available:true,rows:[
        {owner:'student1',kind:'receipt',id:'report:w:1',source:'report',status:'retry-available'},
        {owner:'student1',kind:'delivery',id:'w:1',source:'report-outbox',status:'report-queued',payload:'private'},
        {owner:'student1',kind:'delivery',id:'q:2',source:'report-outbox',status:'report-blocked'},
        {owner:'student1',kind:'receipt',id:'report:q:3',source:'report',status:'confirmed'},
        {owner:'other',kind:'delivery',id:'q:4',source:'report-outbox',status:'report-queued'}
      ]})},
      TeamBullsCloudDrafts:{summary:async()=>({pending:3,failed:1,answers:'private'})},
      TeamBullsSupportDiagnostics:{syncStats:()=>({sessions:{available:true,pending:2,failed:1},
        workouts:{available:true,pending:999999,failed:0},foods:{available:false,pending:2,failed:2}})}
    });
    const day=86400000;
    const device=(age,values={})=>{
      const data={updatedAt:{toMillis:()=>Date.now()-age}};
      for(const kind of ['reports','sets','workouts','foods','drafts','meals']){
        data[kind+'Pending']=0;data[kind+'Failed']=0;
      }
      return {data:()=>({...data,...values})};
    };
    const users=['Álvaro','Bia','Sem registro','Parcial','Erro de leitura','Antigo','Inativo','De outro treinador'];
    window.healthUsers=users;
    const data=[
      [device(0,{reportsPending:2}),device(1000,{draftsPending:1,draftsFailed:1}),device(day*2,{setsPending:85})],
      [device(0)],[],[device(0,{foodsFailed:-1})],null,[device(day*3),device(day*31)],[],[]
    ];
    window.db={
      collection:name=>{
        if(name!=='users')throw new Error(name);
        const roster={where:()=>roster,get:async()=>({metadata:window.rosterMetadata,docs:users.map((name,i)=>({id:'s'+i,data:()=>({
            name,role:'student',status:i===6?'inactive':'active',trainerId:i===7?'foreign':'coach'
          })}))})};
        return {...roster,doc:owner=>({collection:name=>{
          if(name!=='syncHealth')throw new Error(name);
          const query={
            doc:id=>({set:async values=>window.writes.push({owner,id,values})}),
            where:()=>query,limit:()=>query,orderBy:()=>query,
            get:async options=>{
              if(options.source!=='server')throw new Error('cache');
              window.reads.push(owner);
              if(window.denyUid===owner)throw Object.assign(new Error('acesso alterado'),{code:'permission-denied'});
              if(window.extraHealthy&&Number(owner.slice(1))>=8)return {docs:[device(0)]};
              if(owner==='student1')return {docs:[{id:'old',ref:'old'},{id:'revived',ref:'revived'}]};
              const docs=data[Number(owner.substring(1))];
              if(!docs)throw new Error('unavailable');
              return {docs,metadata:window.healthMetadata?.[owner]};
            }
          };
          return query;
        }})};
      },
      runTransaction:handler=>handler({get:async ref=>device(ref==='old'?day*31:0),delete:ref=>deletions.push(ref)})
    };
  },role);
  await page.addScriptTag({content:source});
}

test('somente contagens da conta, deduplicação, retenção e retomada após a conexão',async({page})=>{
  await fixture(page);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.open())).toBe(false);
  await expect(page.locator('#trainer-sync-health-entry')).toHaveCount(0);
  await page.evaluate(async()=>{await TeamBullsSyncHealth.publish();await TeamBullsSyncHealth.publish();});
  const writes=await page.evaluate(()=>window.writes);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toEqual({owner:'student1',id:expect.stringMatching(/^[a-f0-9]{32}$/),values:{
    updatedAt:1234,reportsPending:2,reportsFailed:1,draftsPending:3,draftsFailed:1,setsPending:2,setsFailed:1,
    workoutsPending:99999,workoutsFailed:0,foodsPending:-1,foodsFailed:-1,mealsPending:1,mealsFailed:0
  }});
  expect(await page.evaluate(()=>window.deletions)).toEqual(['old']);
  await page.context().setOffline(true);
  await page.evaluate(async()=>{TeamBullsCloudDrafts.summary=async()=>({pending:0,failed:0});await TeamBullsSyncHealth.publish();});
  expect(await page.evaluate(()=>writes.length)).toBe(1);
  await page.context().setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>page.evaluate(()=>writes.length),{timeout:9500}).toBe(2);
  expect(await page.evaluate(()=>writes[1].id===writes[0].id&&writes[1].values.draftsPending===0)).toBe(true);
});

test('o envio em andamento é descartado se a conta ou sessão mudar',async({page})=>{
  await fixture(page);
  expect(await page.evaluate(async()=>{
    TeamBullsCloudDrafts.summary=async()=>{AUTH_STATE_REVISION++;return {pending:9,failed:0};};
    return TeamBullsSyncHealth.publish();
  })).toBe(false);
  expect(await page.evaluate(()=>writes)).toEqual([]);
});

test('falha ao consultar metadados não é publicada como filas vazias',async({page})=>{
  await fixture(page);
  await page.evaluate(()=>{delete window.TeamBullsWorkflowStorage;delete window.TeamBullsCloudDrafts;});
  await page.addScriptTag({content:storageSource});
  await page.addScriptTag({content:draftSource});
  const [failed,recovered]=await page.evaluate(async()=>{
    const database=await TeamBullsWorkflowStorage.ready();
    if(!database)throw Error('Banco de teste indisponível');
    const transaction=IDBDatabase.prototype.transaction;
    try{
      IDBDatabase.prototype.transaction=function(name,...args){
        if(name==='recordSummaries')throw Error('Falha local');
        return transaction.call(this,name,...args);
      };
      await TeamBullsSyncHealth.publish();
    }finally{IDBDatabase.prototype.transaction=transaction;}
    const failed=writes.at(-1).values;
    await TeamBullsSyncHealth.publish();
    return [failed,writes.at(-1).values];
  });
  expect(failed).toMatchObject({reportsPending:-1,reportsFailed:-1,draftsPending:-1,draftsFailed:-1});
  expect(recovered).toMatchObject({reportsPending:0,reportsFailed:0,draftsPending:0,draftsFailed:0});
});

test('a cópia válida mais recente prevalece após falha temporária ao gravar no IndexedDB',async({page})=>{
  await fixture(page);
  await page.evaluate(()=>{delete window.TeamBullsWorkflowStorage;});
  await page.addScriptTag({content:storageSource});
  const copies=await page.evaluate(async()=>{
    const storage=TeamBullsWorkflowStorage,scope={owner:'student1',subject:'student1',kind:'draft',id:'modal-weekly-checkin|test'};
    await storage.put(scope,{revision:'original'});
    const original=await storage.get(scope),database=await storage.ready();
    const transaction=IDBDatabase.prototype.transaction,now=Date.now;
    Date.now=()=>original.updatedAt+100;
    try{
      IDBDatabase.prototype.transaction=function(name,mode,...args){
        if(mode==='readwrite')throw Error('Falha temporária');
        return transaction.call(this,name,mode,...args);
      };
      await storage.put(scope,{revision:'reserva'});
    }finally{IDBDatabase.prototype.transaction=transaction;}
    const key='team_bulls_workflow_v1_'+encodeURIComponent(original.key);
    const fallback=JSON.parse(localStorage.getItem(key));
    const revisions=async()=>{
      const item=await storage.get(scope),result=await storage.listWithStatus('draft');
      return [item.revision,result.available,result.rows.map(row=>row.revision)];
    };
    try{
      const recent=await revisions();
      localStorage.setItem(key,JSON.stringify({...fallback,updatedAt:original.updatedAt-100}));
      const older=await revisions();
      localStorage.setItem(key,JSON.stringify({...fallback,updatedAt:Date.now()+5000}));
      const invalidFallback=await revisions();
      localStorage.setItem(key,JSON.stringify(fallback));
      await new Promise((resolve,reject)=>{
        const tx=database.transaction(['records','recordSummaries'],'readwrite');
        for(const name of ['records','recordSummaries'])tx.objectStore(name).put({...original,updatedAt:Date.now()+5000});
        tx.oncomplete=resolve;tx.onabort=reject;
      });
      return [recent,older,invalidFallback,await revisions()];
    }finally{Date.now=now;}
  });
  expect(copies).toEqual(['reserva','original','original','reserva'].map(value=>[value,true,[value]]));
});

test('refeições verificam só as chaves locais do aluno, sem carregar as fotos',async({page})=>{
  await fixture(page);
  await page.addScriptTag({content:core.slice(core.indexOf('const MEDIA_DB_NAME='),core.indexOf('function runWhenIdle('))});
  const result=await page.evaluate(async()=>{
    const present='freeMeal/student1/present',missing='freeMeal/student1/missing';
    if(!await mediaPut(present,new Blob(['private'],{type:'image/jpeg'})))throw Error('Foto não gravada');
    const photo=await mediaGet(present);
    if(photo?.type!=='image/jpeg'||await photo.text()!=='private')throw Error('Foto não recuperada');
    const base={pendingSync:true,userId:'student1'};
    window.localFreeMealDbFor=()=>({freeMealLogs:[
      {...base,id:'present',photoKey:present},{...base,id:'missing',photoKey:missing},
      {...base,id:'inline',dataUrl:'data:image/jpeg;base64,YQ=='},{...base,id:'absent'},
      {...base,id:'other',userId:'other',photoKey:'freeMeal/other/other'}
    ]});
    const getKey=IDBObjectStore.prototype.getKey,get=IDBObjectStore.prototype.get,keys=[],files=[];
    try{
      IDBObjectStore.prototype.getKey=function(key){keys.push(key);return getKey.call(this,key);};
      IDBObjectStore.prototype.get=function(key){files.push(key);return get.call(this,key);};
      await TeamBullsSyncHealth.publish();
      const counts=writes.at(-1).values;
      IDBObjectStore.prototype.getKey=()=>{throw Error('Consulta indisponível');};
      await TeamBullsSyncHealth.publish();
      return {keys,files,counts,unavailable:writes.at(-1).values};
    }finally{IDBObjectStore.prototype.getKey=getKey;IDBObjectStore.prototype.get=get;}
  });
  expect(result.keys).toEqual(['freeMeal/student1/present','freeMeal/student1/missing']);
  expect(result.files).toEqual([]);
  expect(result.counts).toMatchObject({mealsPending:4,mealsFailed:2});
  expect(result.unavailable).toMatchObject({mealsPending:4,mealsFailed:-1});
  expect(JSON.stringify(result.counts)).not.toMatch(/freeMeal|private|student1/);
});

test('anexo ausente não bloqueia outra refeição nem apaga novas pendências durante o envio',async({page})=>{
  await fixture(page);
  await page.addScriptTag({content:core.slice(core.indexOf('const MEDIA_DB_NAME='),core.indexOf('function runWhenIdle('))
    +core.slice(core.indexOf('function safePhotoDataUrl('),core.indexOf('\n',core.indexOf('function safePhotoDataUrl(')))
    +'\n'+core.slice(core.indexOf('function photoStoragePath('),core.indexOf('async function uploadCloudPhoto('))
    +core.slice(core.indexOf('function capturePhotoSession('),core.indexOf('function hydrateSecureImages('))
    +core.slice(core.indexOf('function normalizeFreeMealLog('),core.indexOf('async function loadFreeMealLogs('))});
  const result=await page.evaluate(async()=>{
    const base={pendingSync:true,userId:'student1',date:'2026-12-17'};
    let local={freeMealLogs:['missing','present'].map(id=>({...base,id,photoKey:'freeMeal/student1/'+id}))};
    const sent=[],queries=[];
    firebase.firestore.FieldPath={documentId:()=>'__name__'};
    Object.assign(window,{
      localFreeMealDbFor:()=>structuredClone(local),saveLocalFreeMealDb:(uid,db)=>{local=db;return true;},
      safePhotoPath:()=>'',cloudGet:async query=>{
        queries.push([query.owner,query.order,query.start,query.end]);
        return {docs:[],metadata:{fromCache:false,hasPendingWrites:false}};
      },cloudWrite:async value=>value,
      uploadCloudPhoto:async(kind,uid,id,data)=>{
        sent.push([uid,id,data]);local.freeMealLogs.push({...base,id:'added'});return '';
      },db:{collection:()=>({
        where(field,op,value){if(field==='userId'&&op==='==')this.owner=value;return this;},
        orderBy(field){this.order=field;return this;},startAt(id){this.start=id;return this;},endAt(id){this.end=id;return this;},
        doc:()=>({set:()=>true})
      })}
    });
    await mediaPut('freeMeal/student1/present',new Blob(['abc'],{type:'image/jpeg'}));
    await syncPendingFreeMealLogs('student1');
    return {sent,queries,pending:local.freeMealLogs.map(item=>[item.id,item.pendingSync])};
  });
  expect(result.queries).toContainEqual(['student1','__name__','present','present']);
  expect(result.sent).toEqual([['student1','present','data:image/jpeg;base64,YWJj']]);
  expect(result.pending).toEqual([['missing',true],['present',false],['added',true]]);
});

test('o treinador distingue falhas, leituras antigas e parciais de filas vazias',async({page})=>{
  await fixture(page,'trainer');
  await page.locator('#trainer-sync-health-entry').click();
  const cards=page.locator('.sh-student');
  await expect(cards).toHaveCount(6);
  expect(await page.evaluate(()=>reads.sort())).toEqual(['s0','s1','s2','s3','s4','s5']);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.publish())).toBe(false);
  await expect(cards.first()).toContainText('Álvaro');
  await expect(cards.first()).toContainText('Pendentes 3 · Falhas 1');
  await expect(cards.filter({hasText:'Bia'})).toContainText('Em dia');
  await expect(cards.filter({hasText:'Antigo'})).toContainText('Desatualizado');
  await expect(cards.filter({has:page.getByText('Parcial',{exact:true})})).toContainText('Dados parciais');
  await expect(cards.filter({has:page.getByText('Sem registro',{exact:true})})).toContainText('Sem dados');
  await expect(cards.filter({hasText:'Erro de leitura'})).toHaveCount(1);
  await cards.first().locator('summary').click();
  await expect(page.locator('.sh-device')).toHaveCount(3);
  await expect(page.locator('.sh-device').last()).toContainText('leitura antiga');
  expect(await page.locator('.sh-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.locator('.sh-stats button').nth(1).click();
  await expect(cards).toHaveCount(1);
  await page.locator('.sh-stats button').first().click();
  await page.getByRole('searchbox').fill('alvaro');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button',{name:'Voltar para alunos'}).click();
  await expect(cards).toHaveCount(0);
});

test('saída da conta do treinador apaga o painel e não deixa os dados acessíveis ao aluno',async({page})=>{
  await fixture(page,'trainer');
  await page.evaluate(()=>TeamBullsSyncHealth.open());
  await expect(page.locator('.sh-student')).toHaveCount(6);
  await page.evaluate(()=>{
    CURRENT_USER={uid:'student1',role:'student',status:'active'};
    auth.currentUser={uid:'student1'};AUTH_STATE_REVISION++;
    window.dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(page.locator('#trainer-sync-health-entry,.sh-student')).toHaveCount(0);
  expect(await page.evaluate(()=>TeamBullsSyncHealth.open())).toBe(false);
});

test('saúde filtra por área, limita cartões sem perder a busca e remove vínculo vencido',async({page})=>{
  await fixture(page,'trainer');
  await page.evaluate(()=>{
    window.extraHealthy=true;
    healthUsers.push(...Array.from({length:95},(_,i)=>'Teste '+String(i).padStart(3,'0')));
    return TeamBullsSyncHealth.open();
  });
  const cards=page.locator('.sh-student'),area=page.locator('.sh-area');
  await expect(cards).toHaveCount(40);
  await expect(page.locator('.sh-more')).toContainText('40 de 101');
  const count=await page.evaluate(()=>reads.length);
  await cards.first().locator('summary').click();
  await page.locator('.sh-more').click();
  await expect(cards).toHaveCount(80);
  await expect(cards.first()).toHaveAttribute('open','');
  const search=page.getByRole('searchbox');
  await search.fill('Teste 094');
  await expect(cards).toHaveCount(1);
  await search.fill('');
  await area.selectOption('reports');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Álvaro');
  await expect(cards.first()).toContainText('Relatórios');
  await area.selectOption('sets');
  await expect(cards).toHaveCount(0);
  expect(await page.evaluate(()=>reads.length)).toBe(count);
  await page.evaluate(()=>{window.denyUid='s0';return TeamBullsSyncHealth.refresh();});
  await expect(cards).toHaveCount(0);
  await expect(page.locator('.sh-status')).toContainText('Acesso alterado');
  await page.evaluate(()=>{window.denyUid='';return TeamBullsSyncHealth.refresh();});
  await expect(cards).toHaveCount(40);
});

test('falha ao abrir conclusões impede publicar zero na central',async({page})=>{
  await fixture(page);
  const counts=await page.evaluate(async()=>{
    window.TeamBullsWorkoutCompletion={ready:async()=>false};
    await TeamBullsSyncHealth.publish();
    return writes.at(-1).values;
  });
  expect(counts.workoutsPending).toBe(-1);
  expect(counts.workoutsFailed).toBe(-1);
});

test('uma fila de séries indisponível não é anunciada como vazia',async({page})=>{
  await fixture(page);
  const counts=await page.evaluate(async()=>{
    window.TeamBullsSessionPerformance={ready:async()=>false};
    window.TeamBullsSupportDiagnostics.syncStats=()=>({sessions:{available:true,pending:0,failed:0}});
    await TeamBullsSyncHealth.publish();
    return writes.at(-1).values;
  });
  expect(counts).toMatchObject({setsPending:-1,setsFailed:-1});
});

test('a carteira e a leitura de um aparelho precisam de confirmação do servidor',async({page})=>{
  await fixture(page,'trainer');
  await page.evaluate(()=>{
    window.healthMetadata={s1:{hasPendingWrites:true}};
    return TeamBullsSyncHealth.open();
  });
  await expect(page.locator('.sh-student').filter({hasText:'Bia'})).toContainText('Erro de leitura');
  await page.evaluate(()=>{
    window.rosterMetadata={hasPendingWrites:true};
    return TeamBullsSyncHealth.refresh();
  });
  await expect(page.locator('.sh-student')).toHaveCount(0);
  await expect(page.locator('.sh-status')).toContainText('Não foi possível');
});

test('retomar a central confere o vínculo uma única vez e mantém o filtro na mesma conta',async({page})=>{
  await fixture(page,'trainer');
  await page.evaluate(()=>TeamBullsSyncHealth.open());
  await page.getByRole('searchbox').fill('bia');
  await expect(page.locator('.sh-student')).toHaveCount(1);
  await page.evaluate(()=>{
    const initial=Date.now();Date.now=()=>initial+86400000;
    window.healthMetadata={s1:{fromCache:true}};
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('.sh-student')).toContainText('Erro de leitura');
  await expect(page.getByRole('searchbox')).toHaveValue('bia');
  expect(await page.evaluate(()=>reads.length)).toBe(12);
  await page.evaluate(()=>{
    const initial=Date.now();Date.now=()=>initial+86400000;
    window.denyUid='s1';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('.sh-status')).toContainText('Acesso alterado');
  await expect(page.locator('.sh-student')).toHaveCount(0);
});
