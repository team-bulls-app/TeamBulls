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
