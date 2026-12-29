import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../modules/workflow-sync-v10_10_71.js',import.meta.url),'utf8');
async function setup(page){
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><main id="app"></main>');
  await page.evaluate(()=>{
    Object.assign(window,{
      CURRENT_USER:{uid:'a',role:'student'},auth:{currentUser:{uid:'a'}},MODE:'cloud',AUTH_STATE_REVISION:1,
      opened:[],ready:false,drafts:[],reports:[],
      TeamBullsWorkflowStorage:{
        owner:()=>CURRENT_USER.uid,
        listWithStatus:async()=>({available:window.ready,rows:window.drafts}),
        list:async()=>window.drafts
      },
      TeamBullsWorkoutCompletion:{ready:async()=>window.ready,syncItems:()=>[]},
      TeamBullsSessionPerformance:{ready:async()=>true,syncItems:()=>[]},
      TeamBullsStudentFoodChoices:{syncItems:()=>[]},
      TeamBullsStudentReportSubmitReconciliation:{syncItems:async()=>window.reports},
      TeamBullsReportOutbox:{list:async()=>[]},
      TeamBullsPrescriptionWorkflow:{resumeDraft:async draft=>opened.push(draft.id)},
      weeklyCheckinDocId:(uid,id)=>uid+'-'+id
    });
  });
  await page.addScriptTag({content:source});
}
test('leitura incompleta não informa fila vazia e permite consultar outra vez',async({page})=>{
  await setup(page);
  await page.evaluate(()=>TeamBullsWorkflowSync.open());
  const list=page.locator('[data-sync-list]');
  await expect(list).toContainText('Leitura incompleta');
  await expect(list).not.toContainText('Nenhuma pendência');
  await expect(list.locator('button')).toHaveCount(0);
  await page.evaluate(()=>{window.ready=true;});
  await page.locator('[data-sync-refresh]').tap();
  await expect(list).toContainText('Nenhuma pendência');
});
test('rascunho abre pelo pedido certo e a lista some quando a conta muda',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.ready=true;
    window.drafts=['outro','certo','semana'].map(id=>({id,owner:'a',updatedAt:10,route:{
      modal:id==='semana'?'modal-weekly-checkin':'modal-answer-quest',entity:id}}));
    window.reports=['q:certo','w:a-semana'].map((id,i)=>({id,label:'Pedido '+i,status:'retry-available',type:'report'}));
    return TeamBullsWorkflowSync.open();
  });
  for(let i=0;i<2;i++)await page.locator('.tb-flow-row').filter({hasText:'Pedido '+i}).locator('button').tap();
  expect(await page.evaluate(()=>opened)).toEqual(['certo','semana']);
  await page.evaluate(()=>{
    CURRENT_USER.uid='b';auth.currentUser.uid='b';AUTH_STATE_REVISION++;
    window.dispatchEvent(new Event('team-bulls-runtime-state'));
  });
  await expect(page.locator('#modal-workflow-sync .tb-flow-row')).toHaveCount(0);
});
test('uma leitura antiga da mesma conta não substitui a nova sessão',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.ready=true;
    TeamBullsReportOutbox.list=()=>new Promise(resolve=>{window.release=resolve;});
    window.first=TeamBullsWorkflowSync.open();
  });
  await page.waitForFunction(()=>typeof window.release==='function');
  await page.evaluate(async()=>{
    AUTH_STATE_REVISION++;
    TeamBullsReportOutbox.list=async()=>[];
    await TeamBullsWorkflowSync.open();
    release([{id:'q:old',reportKind:'q',updatedAt:1,status:'report-queued'}]);
    await first;
  });
  await expect(page.locator('[data-sync-list]')).toContainText('Nenhuma pendência');
});
