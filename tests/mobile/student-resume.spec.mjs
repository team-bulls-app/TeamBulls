import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const core=readFileSync(new URL('../../app_v10_10_9_core.js',import.meta.url),'utf8').replaceAll('\r','');
function section(start,end){
  const from=core.indexOf(start),to=core.indexOf(end,from);
  if(from<0||to<=from)throw Error('Trecho de retomada ausente: '+start);
  return core.slice(from,to);
}
const authSource=section('function withTimeout(', 'function isFirestoreClientInternalFailure(')
  +section('let AUTH_HANDLED=false;', '\n/* ══════════════════════════════════════════════════\n   SCREENS')
  +section('function refreshVisibleSessionHistory(', 'function sessionMaxWeight(');

async function prepare(page,screen){
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><main class="screen active" style="height:360px;overflow:auto"><div style="height:640px"></div><textarea style="font-size:18px"></textarea><div style="height:640px"></div></main>');
  await page.evaluate(id=>{
    document.querySelector('main').id=id;
    if(id!=='screen-diet-detail'){
      const modal=document.createElement('div');
      modal.className='modal-backdrop open';
      modal.id=id==='screen-exercise'?'modal-session':'modal-weekly-checkin';
      document.querySelector('textarea').replaceWith(modal);
      modal.innerHTML='<textarea style="font-size:18px"></textarea>';
    }
    const calls={auth:0,profile:0,screens:[],feeds:[],loads:0};
    const noop=()=>{},signal=name=>()=>calls.feeds.push(name);
    Object.assign(window,{
      calls,PROFILE_READ_TIMEOUT_MS:10000,OFFLINE_MODE_KEY:'offline',
      MODE:'local',ACCESS_MODE:'offline-registered',CURRENT_USER:{uid:'student',role:'student'},
      auth:{currentUser:{uid:'student'},onAuthStateChanged(next){calls.auth++;window.emit=next;return noop;}},
      db:{collection:()=>({doc:()=>({onSnapshot(options,next){calls.profile++;window.receive=next;return noop;}})})},
      DIET_CONTEXT:{targetUid:null,trainer:false,local:false},
      MEAL_CTX:{targetUid:null,listId:'diet-meals-list',canEditContent:false,canToggleDone:true},
      restoreCachedStudentAccess:()=>{calls.screens.push('reload');return false;},
      setLoadingMessage:noop,prepareConnectionAttestation:noop,cacheUserProfile:noop,updateOfflineCredentialProfile:noop,
      configureAuthPersistence:noop,sanitizeCachedProfile:profile=>profile,selectLocalOwner:noop,
      storageGet:()=>'',storageSet:noop,storageRemove:noop,hasStoredLocal:()=>false,loadCloudBackup:()=>[],
      populateHistoryFromWorkouts:noop,renderHome:noop,loadCloudHome:async()=>calls.loads++,
      renderTrainer:()=>calls.screens.push('trainer'),showScreen:target=>calls.screens.push(target),
      bootToAuth:()=>calls.screens.push('auth'),isNetworkLikeError:()=>false,
      TeamBullsReportOutbox:{wake:signal('reports')},TeamBulls107:{flushPendingMutationSync:signal('series')},
      TeamBullsStudentFoodChoices:{flush:signal('food'),refresh:signal('choices')},
      TeamBullsStudentDietCompact:{sync:signal('diet')},
      renderExercise:()=>calls.screens.push('render'),openMyQuestionnaires:()=>calls.screens.push('open'),
      profile:(role,metadata={})=>({exists:true,metadata,data:()=>({role,status:'active',name:'Demo'})})
    });
  },screen);
  await page.addScriptTag({content:authSource});
}

for(const screen of ['screen-diet-detail','screen-exercise','screen-my-quest']){
  test('Reconexão durante edição em '+screen,async({page,context})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await prepare(page,screen);
    const field=page.locator('textarea');
    await field.fill('Rascunho 82,5');
    const before=await page.evaluate(()=>{
      document.querySelector('main').scrollTop=515;
      startAuthListener();
      return document.querySelector('main').scrollTop;
    });
    await page.waitForFunction(()=>!!window.receive);
    await context.setOffline(true);
    await page.evaluate(async()=>{
      await receive(profile('trainer',{fromCache:true}));
      await receive(profile('trainer',{hasPendingWrites:true}));
      for(let i=0;i<12;i++)startAuthListener();
    });
    expect(await page.evaluate(()=>[ACCESS_MODE,CURRENT_USER.role,calls.feeds.length])).toEqual(['offline-registered','student',0]);
    await context.setOffline(false);
    await page.evaluate(async()=>{
      await receive(profile('student',{fromCache:false,hasPendingWrites:false}));
      refreshVisibleSessionHistory('student');
    });
    await page.waitForFunction(()=>ACCESS_MODE==='cloud-active'&&calls.loads===1);
    const status=await page.evaluate(()=>({calls,role:CURRENT_USER.role,uid:MEAL_CTX.targetUid,edit:MEAL_CTX.canEditContent,scroll:document.querySelector('main').scrollTop}));
    expect(status.calls).toMatchObject({auth:1,profile:1,screens:[],loads:1});
    expect(status.calls.feeds.sort()).toEqual(screen==='screen-diet-detail'?['choices','diet','food','reports','series']:['food','reports','series']);
    expect(status.role).toBe('student');
    expect(status.uid).toBe(screen==='screen-diet-detail'?'student':null);
    expect(status.edit).toBe(false);
    expect(status.scroll).toBe(before);
    await expect(field).toBeFocused();await expect(field).toHaveValue('Rascunho 82,5');
    expect(errors).toEqual([]);
  });
}

test('Atualizar a dieta preserva o campo de porção durante a digitação',async({page})=>{
  await page.goto('/food');
  const row=page.locator('[data-tb-food-row]').filter({has:page.getByLabel('Alimento 1 para 1 porção de proteína')});
  const choice=row.locator('select').first();
  await choice.selectOption({index:1});
  const selected=await choice.inputValue();
  const input=row.locator('[data-tb-food-portions]').first();
  await input.fill('0,3');
  const same=await input.evaluate(async field=>{
    const before=scrollY;
    await TeamBullsStudentFoodChoices.refresh(true);
    return field.isConnected&&field===document.activeElement&&before===scrollY;
  });
  expect(same).toBe(true);
  await expect(input).toHaveValue('0,3');
  await input.fill('1');
  await row.locator('[data-tb-food-save]').click();
  await page.reload();
  await expect(choice).toHaveValue(selected);
  expect(await page.evaluate(()=>TeamBullsStudentFoodChoices.diagnostics())).toMatchObject({pending:1,failed:0});
  expect(await page.evaluate(()=>window.errors)).toEqual([]);
});
