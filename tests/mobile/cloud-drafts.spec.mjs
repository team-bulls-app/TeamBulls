import {test,expect} from '@playwright/test';
async function start(page){
  await page.goto('/food');
  await page.evaluate(()=>{
    document.body.innerHTML='<div id="modal-weekly-checkin" class="modal-backdrop open"><div class="modal-sheet"><h2 class="modal-title">Relatório</h2><textarea data-weekly-question="0"></textarea><input type="password"><input id="weekly-photo-0" type="file"></div></div>';
    MODE='cloud';window.auth={currentUser:{uid:CURRENT_USER.uid}};
    window.WEEKLY_CHECKIN_REQUEST={documentKey:'report-A'};window.WEEKLY_CHECKIN_FILES=[];
    window.remoteDrafts=new Map();
    window.firebase={firestore:{FieldValue:{serverTimestamp:()=>({toMillis:()=>Date.now()})},Blob:{fromUint8Array:bytes=>({toUint8Array:()=>bytes})}}};
    const ref=path=>({path,collection:k=>ref(path+'/'+k),doc:k=>ref(path+'/'+k),get:async()=>{
      if(window.failRead)throw Error('unavailable');
      if(window.holdPhoto&&path.includes('/media/'))await new Promise(resolve=>window.releasePhoto=resolve);
      const d=remoteDrafts.get(path);return{exists:!!d,data:()=>d};
    }});
    window.db={collection:k=>ref(k),runTransaction:async fn=>{
      if(window.refuse)throw Error('unavailable');
      const writes=[],r=await fn({get:ref=>ref.get(),set:(ref,data)=>writes.push(()=>remoteDrafts.set(ref.path,data)),delete:ref=>writes.push(()=>remoteDrafts.delete(ref.path))});
      writes.forEach(f=>f());return r;
    }};
    window.openModal=id=>document.getElementById(id).classList.add('open');
    window.closeModal=id=>document.getElementById(id).classList.remove('open');
  });
  for(const name of ['workflow-model-v10_10_71','workflow-storage-v10_10_71','workflow-drafts-v10_10_71','cloud-drafts-v10_10_77'])
    await page.addScriptTag({url:'/modules/'+name+'.js'});
  await expect(page.locator('[data-backup]')).toHaveCount(1);
}
test('a confirmação do envio não apaga uma revisão salva entre a consulta e a remoção do rascunho',async({page})=>{
  await start(page);
  const result=await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const store=TeamBullsWorkflowStorage,owner=CURRENT_USER.uid;
    const scope={owner,subject:owner,kind:'draft',id:'modal-weekly-checkin|report-A'};
    const record=value=>({backupRevision:value.repeat(32),fields:[{key:'id:|weekly:0',value}],files:[]});
    await store.put(scope,record('a'));
    const startedAt=Date.now();
    let injected=false;
    window.TeamBullsWorkflowStorage={...store,remove:async(s,options)=>{
      if(s.kind==='draft'&&!injected){injected=true;await store.put(scope,record('b'));}
      return store.remove(s,options);
    }};
    await TeamBullsWorkflowDrafts.confirmedReport('w','report-A',owner,startedAt);
    const latest=await store.get(scope);
    await TeamBullsWorkflowDrafts.confirmedReport('w','report-A',owner,Date.now());
    return [injected,latest?.fields[0].value,await store.get(scope)];
  });
  expect(result).toEqual([true,'b',null]);
});

async function closedDraft(page){
  await page.clock.install({time:new Date('2027-01-01T12:00:00Z')});
  await start(page);
  await page.clock.pauseAt(new Date('2027-01-01T12:01:00Z'));
  await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const store=TeamBullsWorkflowStorage,owner=CURRENT_USER.uid;
    const scope={owner,subject:owner,kind:'draft',id:'modal-weekly-checkin|report-A'};
    window.saveRevision=value=>store.put(scope,{backupRevision:value.repeat(32),fields:[{key:'id:|weekly:0',value}],files:[]});
    await saveRevision('a');
    window.draftReads=0;window.allowRead=false;
    window.TeamBullsWorkflowStorage={...store,listWithStatus:async()=>{
      draftReads++;
      if(allowRead)return store.listWithStatus();
      if(draftReads===1)return {available:false,rows:[]};
      throw Error('leitura interrompida');
    }};
    dispatchEvent(new Event('online'));
    dispatchEvent(new Event('pageshow'));
  });
  await page.clock.fastForward(500);
  expect(await page.evaluate(()=>draftReads)).toBe(1);
}
test('retoma a última edição com formulário fechado após listagem incompleta e leitura interrompida',async({page})=>{
  await closedDraft(page);
  await page.clock.fastForward(1500);
  expect(await page.evaluate(()=>draftReads)).toBe(2);
  await page.evaluate(async()=>{await saveRevision('b');allowRead=true;});
  await page.clock.fastForward(5000);
  await expect.poll(()=>page.evaluate(()=>[...remoteDrafts.values()][0]?.revision)).toBe('b'.repeat(32));
  await page.clock.fastForward(60000);
  expect(await page.evaluate(()=>[draftReads,remoteDrafts.size])).toEqual([3,1]);
});
test('limita as novas consultas e abandona a espera da conta anterior',async({page})=>{
  await closedDraft(page);
  for(const delay of [1500,5000,15000,60000])await page.clock.fastForward(delay);
  expect(await page.evaluate(()=>[draftReads,remoteDrafts.size])).toEqual([4,0]);
  await page.evaluate(()=>TeamBullsCloudDrafts.retry());
  await page.clock.fastForward(500);
  expect(await page.evaluate(()=>draftReads)).toBe(5);
  await page.evaluate(()=>{CURRENT_USER.uid=auth.currentUser.uid='other';allowRead=true;});
  await page.clock.fastForward(60000);
  expect(await page.evaluate(()=>[draftReads,remoteDrafts.size])).toEqual([5,0]);
  await page.evaluate(()=>{
    CURRENT_USER.uid=auth.currentUser.uid='student-test';
    dispatchEvent(new Event('online'));
  });
  await page.clock.fastForward(500);
  await expect.poll(()=>page.evaluate(()=>[...remoteDrafts.values()][0]?.revision)).toBe('a'.repeat(32));
});

test('uma leitura interrompida na retomada não envia a cópia antiga do rascunho',async({page})=>{
  await start(page);
  await page.evaluate(async()=>{
    const store=TeamBullsWorkflowStorage,owner=CURRENT_USER.uid;
    const scope={owner,subject:owner,kind:'draft',id:'modal-weekly-checkin|report-A'};
    const record=value=>({backupRevision:value.repeat(32),fields:[{key:'id:|weekly:0',value}],files:[]});
    await store.put(scope,record('b'));
    window.readAttempts=0;
    window.TeamBullsWorkflowStorage={...store,get:async(s,options)=>{
      if(s.kind==='draft'){
        window.readAttempts++;
        if(options?.requireRead)throw Object.assign(Error('leitura interrompida'),{code:'team-bulls/storage-unavailable'});
        return record('a');
      }
      return store.get(s,options);
    }};
    window.resumeDraftRead=()=>{window.TeamBullsWorkflowStorage=store;TeamBullsCloudDrafts.retry();};
    TeamBullsCloudDrafts.retry();
  });
  await page.waitForFunction(()=>window.readAttempts>0);
  await expect(page.locator('[data-cloud-retry]')).toBeVisible();
  expect(await page.evaluate(()=>remoteDrafts.size)).toBe(0);
  await page.evaluate(()=>window.resumeDraftRead());
  await expect.poll(()=>page.evaluate(()=>[...remoteDrafts.values()][0]?.revision)).toBe('b'.repeat(32));
});

test('recuperação interrompida ao guardar a foto mantém a versão da nuvem disponível',async({page})=>{
  await start(page);
  await page.evaluate(()=>WEEKLY_CHECKIN_FILES=[new File(['foto'],'foto.jpg',{type:'image/jpeg'})]);
  await page.locator('textarea').fill('resposta salva na nuvem');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const store=TeamBullsWorkflowStorage,[draft]=await store.list('draft');
    await store.remove(draft);await store.remove({...draft,kind:'draft-sync'});
    window.restoreDraftStorage=()=>{window.TeamBullsWorkflowStorage=store;};
    window.TeamBullsWorkflowStorage={...store,put:async(s,data,options)=>
      s.kind==='draft'&&data.files?.length?{ok:true,media:false}:store.put(s,data,options)};
    WEEKLY_CHECKIN_FILES=[];document.querySelector('textarea').value='';openModal('modal-weekly-checkin');
  });
  const recover=page.locator('[data-cloud-recover]');
  await recover.click();
  await expect(page.locator('[data-backup]')).toContainText('não foram salvas');
  await expect(recover).toBeVisible();
  expect(await page.evaluate(async()=>[remoteDrafts.size,(await TeamBullsWorkflowStorage.list('draft-sync')).length])).toEqual([2,0]);
  await page.evaluate(()=>window.restoreDraftStorage());
  page.once('dialog',dialog=>dialog.accept());
  await recover.click();
  await expect(page.locator('[data-backup]')).toContainText('Recuperado');
  expect(await page.evaluate(async()=>(await TeamBullsWorkflowStorage.list('draft'))[0].files.length)).toBe(1);
});

test('versão antiga com texto salvo e foto ausente permite recuperar a foto da mesma revisão',async({page})=>{
  await start(page);
  await page.evaluate(()=>WEEKLY_CHECKIN_FILES=[new File(['foto original'],'foto.jpg',{type:'image/jpeg'})]);
  await page.locator('textarea').fill('resposta anterior');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const store=TeamBullsWorkflowStorage,[draft]=await store.list('draft');
    await store.put(draft,{...draft,files:[],mediaRequired:true});
    WEEKLY_CHECKIN_FILES=[];document.querySelector('textarea').value='';openModal('modal-weekly-checkin');
  });
  await expect(page.locator('[data-backup]')).toContainText('fotos disponíveis na nuvem');
  await expect(page.locator('[data-cloud-keep]')).toBeHidden();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-cloud-recover]').click();
  await expect(page.locator('[data-backup]')).toContainText('Recuperado');
  await expect(page.locator('textarea')).toHaveValue('resposta anterior');
  expect(await page.evaluate(async()=>{
    const [summary]=await TeamBullsWorkflowStorage.list('draft');
    const draft=await TeamBullsWorkflowStorage.get(summary,{requireRead:true});
    return [!!draft.mediaRequired,await draft.files[0].blob.text(),remoteDrafts.size];
  })).toEqual([false,'foto original',2]);
});

test('cópia privada recupera texto e foto, exclui senhas e respeita conta e relatório',async({page})=>{
  await start(page);
  await page.locator('input[type=password]').fill('FAKE-SECRET');
  await page.evaluate(()=>WEEKLY_CHECKIN_FILES=[new File(['small jpg'],'foto.jpg',{type:'image/jpeg'})]);
  await page.locator('textarea').fill('rascunho teste');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  expect(await page.evaluate(()=>[remoteDrafts.size,JSON.stringify([...remoteDrafts.values()]).includes('FAKE-SECRET')])).toEqual([2,false]);
  await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const [record]=await TeamBullsWorkflowStorage.list('draft');
    await TeamBullsWorkflowStorage.remove(record);
    await TeamBullsWorkflowStorage.remove({...record,kind:'draft-sync'});
    document.querySelector('textarea').value='';WEEKLY_CHECKIN_FILES=[];
    CURRENT_USER.uid='other';auth.currentUser.uid='other';openModal('modal-weekly-checkin');
  });
  await expect.poll(()=>page.evaluate(()=>TeamBullsWorkflowStorage.owner())).toBe('other');
  await expect(page.locator('[data-cloud-recover]')).toBeHidden();
  await page.evaluate(()=>{
    closeModal('modal-weekly-checkin');CURRENT_USER.uid='student-test';auth.currentUser.uid='student-test';
    WEEKLY_CHECKIN_REQUEST.documentKey='report-B';openModal('modal-weekly-checkin');
  });
  await expect(page.locator('[data-cloud-recover]')).toBeHidden();
  await page.evaluate(()=>{
    closeModal('modal-weekly-checkin');WEEKLY_CHECKIN_REQUEST.documentKey='report-A';openModal('modal-weekly-checkin');
  });
  await page.locator('[data-cloud-recover]').click();
  await expect(page.locator('textarea')).toHaveValue('rascunho teste');
  await expect.poll(()=>page.evaluate(()=>document.getElementById('weekly-photo-0').files.length)).toBe(1);
  await expect(page.locator('[data-backup]')).toContainText('Recuperado');
  await page.evaluate(()=>TeamBullsWorkflowDrafts.confirmed('modal-weekly-checkin'));
  await expect.poll(()=>page.evaluate(()=>remoteDrafts.size)).toBe(0);
});
test('falha preserva texto e retoma sem sobrescrever versão de outro dispositivo',async({page})=>{
  await start(page);await page.evaluate(()=>window.refuse=true);
  await page.locator('textarea').fill('texto local');
  await expect.poll(()=>page.evaluate(()=>TeamBullsCloudDrafts.summary())).toEqual({pending:1,failed:1});
  await page.evaluate(()=>{window.refuse=false;window.dispatchEvent(new Event('online'));});
  await expect.poll(()=>page.evaluate(()=>TeamBullsCloudDrafts.summary())).toEqual({pending:0,failed:0});
  await page.evaluate(()=>{
    const data=[...remoteDrafts.values()][0];data.revision='f'.repeat(32);
    data.payload=data.payload.replace('texto local','outro dispositivo');
  });
  await page.locator('textarea').fill('nova alteração');
  await expect(page.locator('[data-cloud-keep]')).toBeVisible();
  expect(await page.evaluate(()=>[...remoteDrafts.values()][0].payload)).toContain('outro dispositivo');
  await expect(page.locator('textarea')).toHaveValue('nova alteração');
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-cloud-keep]').click();
  await expect.poll(()=>page.evaluate(()=>[...remoteDrafts.values()][0].payload)).toContain('nova alteração');
});

test('retoma o último texto após reconectar com o formulário fechado e confirma ao reabrir',async({page})=>{
  await start(page);
  await page.locator('textarea').fill('primeira versão');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(()=>window.refuse=true);
  await page.locator('textarea').fill('segunda versão após queda');
  await expect(page.locator('[data-cloud-retry]')).toBeVisible();
  await page.evaluate(()=>{
    closeModal('modal-weekly-checkin');window.refuse=false;
    window.dispatchEvent(new Event('online'));
  });
  await expect.poll(()=>page.evaluate(()=>[...remoteDrafts.values()][0].payload)).toContain('segunda versão após queda');
  await expect.poll(()=>page.evaluate(()=>TeamBullsCloudDrafts.summary())).toEqual({pending:0,failed:0});
  await page.evaluate(()=>{document.querySelector('textarea').value='';openModal('modal-weekly-checkin');});
  await expect(page.locator('[data-draft-recover]')).toBeVisible();
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
});

test('recuperar cópia antiga ativa backup e nova tentativa sem redigitar ou misturar fotos',async({page})=>{
  await start(page);
  await page.evaluate(async()=>{
    closeModal('modal-weekly-checkin');
    const owner=CURRENT_USER.uid;
    await TeamBullsWorkflowStorage.put({owner,subject:owner,kind:'draft',id:'modal-weekly-checkin|report-A'},
      {fields:[{key:'id:|weekly:0',type:'textarea',label:'',value:'texto anterior'}],files:[]});
    window.refuse=true;openModal('modal-weekly-checkin');
  });
  await page.locator('[data-draft-recover]').click();
  await expect(page.locator('textarea')).toHaveValue('texto anterior');
  await expect(page.locator('[data-cloud-retry]')).toBeVisible();
  await page.evaluate(()=>window.refuse=false);
  await page.locator('[data-cloud-retry]').click();
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(()=>{
    const old=[...remoteDrafts.values()][0];
    old.revision='e'.repeat(32);old.payload=old.payload.replace('texto anterior','outra versão');
    WEEKLY_CHECKIN_FILES[4]=new File(['local'],'local.jpg',{type:'image/jpeg'});
    const preview=document.createElement('img');preview.id='weekly-photo-preview-4';
    preview.src='data:,';preview.className='active';document.querySelector('.modal-sheet').append(preview);
  });
  await page.locator('textarea').fill('nova versão local');
  await expect(page.locator('[data-cloud-keep]')).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-cloud-recover]').click();
  await expect(page.locator('textarea')).toHaveValue('outra versão');
  await expect(page.locator('[data-backup]')).toContainText('Recuperado');
  expect(await page.evaluate(()=>[WEEKLY_CHECKIN_FILES.filter(Boolean).length,document.querySelector('#weekly-photo-preview-4').hasAttribute('src')])).toEqual([0,false]);
});

test('leitura indisponível permite verificar novamente e preserva cópia de outro aparelho com relógio divergente',async({page})=>{
  await start(page);
  await page.locator('textarea').fill('outro aparelho');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(()=>{
    const old=[...remoteDrafts.values()][0];
    old.revision='a'.repeat(32);old.updatedAt={toMillis:()=>Date.now()-91*86400000};
    window.failRead=true;
    closeModal('modal-weekly-checkin');openModal('modal-weekly-checkin');
  });
  await expect(page.locator('[data-cloud-retry]')).toBeVisible();
  await page.evaluate(()=>window.failRead=false);
  await page.locator('[data-cloud-retry]').click();
  await expect(page.locator('[data-cloud-recover]')).toBeVisible();
  await page.locator('textarea').fill('texto local');
  await expect.poll(()=>page.evaluate(()=>TeamBullsCloudDrafts.summary())).toEqual({pending:1,failed:1});
  expect(await page.evaluate(()=>[...remoteDrafts.values()][0].payload)).toContain('outro aparelho');
});

test('salvar ao perder o foco permite recuperar uma foto lenta, mas digitar durante a leitura preserva o novo texto',async({page})=>{
  await start(page);
  await page.evaluate(()=>WEEKLY_CHECKIN_FILES=[new File(['foto'],'foto.jpg',{type:'image/jpeg'})]);
  await page.locator('textarea').fill('primeira resposta');
  await expect(page.locator('[data-backup]')).toContainText('confirmado');
  await page.evaluate(()=>{
    const data=[...remoteDrafts.values()][0];data.revision='b'.repeat(32);
    data.payload=data.payload.replace('primeira resposta','outro celular');
  });
  await page.locator('textarea').fill('neste celular');
  await expect(page.locator('[data-cloud-keep]')).toBeVisible();
  for(const typing of [true,false]){
    page.once('dialog',dialog=>dialog.accept());
    await page.evaluate(()=>{
      window.holdPhoto=true;window.releasePhoto=null;
      document.querySelector('textarea').dispatchEvent(new Event('change',{bubbles:true}));
      document.querySelector('[data-cloud-recover]').click();
    });
    await page.waitForFunction(()=>typeof window.releasePhoto==='function');
    if(typing)await page.locator('textarea').fill('alteração durante o download');
    await page.evaluate(()=>TeamBullsWorkflowDrafts.flush());
    await expect(page.locator('[data-draft-status]')).toContainText('guardado');
    await page.evaluate(()=>{window.holdPhoto=false;window.releasePhoto();});
    await expect(page.locator('[data-cloud-recover]')).toBeEnabled();
    await expect(page.locator('textarea')).toHaveValue(typing?'alteração durante o download':'outro celular');
  }
  await expect(page.locator('[data-backup]')).toContainText('Recuperado');
  expect(await page.evaluate(()=>document.getElementById('weekly-photo-0').files.length)).toBe(1);
});
