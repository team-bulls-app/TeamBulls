import fs from 'node:fs';
import {test,expect} from '@playwright/test';
const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const html=read('index.html');
const modal=html.slice(html.indexOf('<div class="modal-backdrop" id="modal-session-review"'),html.indexOf('<!-- MODAL: Edit Session -->'));
const fixture=`
  let MODE='cloud',AUTH_STATE_REVISION=1,CURRENT_USER={role:'trainer',uid:'coach'},
      VIEW_STUDENT={uid:'s'},auth={currentUser:{uid:'coach'}},pendingCount=-1,enabled=false,slow=false;
  const firebase={firestore:{FieldValue:{serverTimestamp:()=>1}}};
  const showToast=message=>document.getElementById('status').textContent=message;
  const withTimeout=task=>task,cloudWrite=task=>task,fmt=value=>value;
  const openModal=id=>document.getElementById(id).classList.add('open');
  const closeModal=id=>document.getElementById(id).classList.remove('open');
  const row={state:'pending',trainerId:'coach',proposed:{userId:'s',week:1,date:'2026-01-01',sets:[{weight:22,reps:8}],exerciseName:'Exercício de teste'}};
  const reference=path=>({
    doc:id=>reference(path+'/'+id),collection:id=>reference(path+'/'+id),
    where(){return this;},limit(){return this;},orderBy(){return this;},
    async set(value){if(path==='users/s/sessionReview/settings')enabled=value.migrationConfirmed;},
    async get(){
      if(path.endsWith('/settings'))return {exists:enabled,data:()=>({trainerId:'coach'})};
      if(path.endsWith('/syncHealth'))return {docs:[{data:()=>({setsPending:pendingCount,setsFailed:0})}]};
      if(slow)await new Promise(resolve=>window.finish=resolve);
      return {docs:enabled?[{data:()=>row}]:[]};
    }
  });
  const db={collection:reference};
`;
test('autorização individual exige conferência e limpa a janela ao trocar de aluno',async({page})=>{
  const source=fixture+'\n'+read('modules/session-review-v10_10_80.js');
  const files={'/test-review/':['text/html','<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="app">'+modal+'</div><div id="status"></div><script src="/setup.js"></script>'],'/style.css':['text/css',read('styles_v10_10_9.css')],'/setup.js':['text/javascript',source]};
  await page.route('**/*',r=>{
    const row=files[new URL(r.request().url()).pathname];
    return row?r.fulfill({contentType:row[0],body:row[1]}):r.abort();
  });
  await page.goto('/test-review/');
  await page.evaluate(()=>TeamBullsSessionReview.open());
  const activate=page.getByRole('button',{name:'ATIVAR AUTORIZAÇÕES PARA ESTE ALUNO'});
  await expect(activate).toBeDisabled();
  await page.getByRole('checkbox').check();
  await activate.click();
  await expect(page.locator('#status')).toContainText('sem confirmação');
  expect(await page.evaluate(()=>enabled)).toBe(false);
  await page.evaluate(()=>{pendingCount=0;});
  await activate.click();
  const panel=page.locator('#session-review-body');
  await expect(panel).toContainText('Exercício de teste');
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
  await page.evaluate(()=>{VIEW_STUDENT={uid:'other'};window.dispatchEvent(new Event('team-bulls-runtime-state'));});
  await expect(panel).toBeEmpty();
  await page.evaluate(()=>{VIEW_STUDENT={uid:'s'};slow=true;void TeamBullsSessionReview.open();});
  await page.waitForFunction(()=>window.finish);
  await page.evaluate(()=>{auth.currentUser=null;AUTH_STATE_REVISION++;window.dispatchEvent(new Event('team-bulls-runtime-state'));window.finish();});
  await expect(panel).toBeEmpty();
  await expect(page.locator('#modal-session-review')).not.toHaveClass(/\bopen\b/);
});
