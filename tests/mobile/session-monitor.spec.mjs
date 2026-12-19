import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const source=name=>readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const core=source('app_v10_10_9_core.js');
function fn(name){
  const start=core.indexOf('function '+name+'(');
  return core.slice(start,core.indexOf('\n}',start)+2);
}
async function setup(page,role='student'){
  await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({
    contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<div id="app"><main class="screen active" id="screen-home"><button id="action">Salvar</button></main>'+
    '<div class="screen" id="screen-trainer"></div><div class="screen" id="screen-trainer-student"></div>'+
    '<div class="screen" id="screen-settings"><div class="settings-grid"></div></div>'+
    '<div class="screen" id="screen-trainer-sync-health"><div class="sh-body"><div class="sh-status"></div></div></div>'+
    '<div class="screen" id="screen-auth"></div><div class="screen" id="screen-v107-operations"></div>'+
    '<div class="modal-backdrop" id="modal-meal"></div><div class="modal-backdrop" id="modal-feedback"></div>'+
    '<div class="modal-backdrop" id="modal-session"><textarea>texto privado</textarea></div></div>'
  }):route.abort());
  await page.goto('http://127.0.0.1:43872/session/');
  await page.evaluate(()=>{
    const noop=()=>{},watch=new Map();
    Object.assign(window,{
      MODE:'local',ACCESS_MODE:'local-guest',CURRENT_USER:null,VIEW_STUDENT:null,auth:{currentUser:null},AUTH_PROCESSING_UID:'',
      AUTH_STATE_REVISION:1,NAVIGATION_SEQ:0,PROFILE_GUARD_STATE:null,closeTrainerProgress:noop,finishBoot:noop,
      closeModal:id=>document.getElementById(id)?.classList.remove('open'),clearSecureImages:noop,resetScreenScroll:noop,
      beginAsyncNavigation:()=>++NAVIGATION_SEQ,isNavigationCurrent:token=>token===NAVIGATION_SEQ,viewStudent:noop,
      goTrainer:()=>{VIEW_STUDENT=null;showScreen('screen-trainer');},opened:[],clicked:0,watch,reads:[],
      renderTrainerStudent:row=>{opened.push(row.uid);},
      roster:{alice:{uid:'alice',trainerId:'coach',role:'student'},bob:{uid:'bob',trainerId:'coach',role:'student'},
        foreign:{uid:'foreign',trainerId:'another',role:'student'}},
      TeamBullsStudentAdministration:{getStudent:id=>roster[id]},
      db:{collection:()=>({doc:id=>({
        get:async()=>{reads.push(id);if(window.gate)await window.gate;return {id,exists:true,data:()=>({trainerId:'coach',role:'student'})};},
        onSnapshot:(next,fail)=>{watch.set(id,{next,fail});return ()=>watch.delete(id);}
      })})}
    });
    document.getElementById('action').onclick=()=>clicked++;
  });
  await page.addScriptTag({content:['canSelfManagePlan','showScreen','openModal'].map(fn).join('\n')});
  await page.addScriptTag({content:source('modules/trainer-runtime-reliability-v10_10_46.js')});
  await page.evaluate(role=>{
    const uid=role==='trainer'?'coach':'student-secret-id';
    CURRENT_USER={uid,role,status:'active',trainerId:role==='student'?'coach':null};
    auth.currentUser={uid};MODE='cloud';ACCESS_MODE=role==='trainer'?'trainer':'cloud-active';
    if(role==='trainer')showScreen('screen-trainer');
  },role);
  await page.addScriptTag({content:source('modules/session-monitor-v10_10_78.js')});
}
test('o aluno mantém séries e operações, sem acesso aos editores privados ou à área do treinador',async({page})=>{
  await setup(page);
  const results=await page.evaluate(()=>{
    const screen=showScreen('screen-trainer-student'),plan=openModal('modal-meal'),feedback=openModal('modal-feedback');
    const operations=showScreen('screen-v107-operations');
    openModal('modal-session');
    return {screen,plan,feedback,operations,session:document.querySelector('#modal-session').classList.contains('open')};
  });
  expect(results).toEqual({screen:false,plan:false,feedback:false,operations:true,session:true});
  await expect(page.locator('#tb-session-notice')).toContainText('bloqueada');
  await page.evaluate(()=>{
    document.getElementById('modal-meal').classList.add('open');
    document.body.classList.add('trainer-desktop');
  });
  await expect(page.locator('#modal-meal')).not.toHaveClass(/open/);
  await expect(page.locator('body')).not.toHaveClass(/trainer-desktop/);
  await page.evaluate(()=>showScreen('screen-settings'));
  await expect(page.locator('[data-session-monitor] summary')).toContainText('alerta');
  await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('tb_session_events_')).length)).toBe(1);
  const log=await page.evaluate(()=>JSON.stringify(localStorage));
  expect(log).not.toMatch(/student-secret-id|coach|texto privado/);
  await page.evaluate(()=>{
    CURRENT_USER.uid='new-session';auth.currentUser.uid='new-session';AUTH_STATE_REVISION++;
    TeamBullsSessionMonitor.check();
  });
  await expect(page.locator('[data-session-monitor] summary')).toContainText('sem alertas locais');
  await expect(page.locator('#tb-session-notice')).toHaveCount(0);
});

test('trocar a identidade ou a função protege a tela, sem apagar o formulário ou encerrar a conta',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    openModal('modal-session');
    auth.currentUser.uid='other';document.getElementById('action').click();
  });
  await expect(page.locator('#tb-session-shield')).toContainText('conta autenticada');
  expect(await page.evaluate(()=>clicked)).toBe(0);
  await page.evaluate(()=>{
    auth.currentUser.uid=CURRENT_USER.uid;
    PROFILE_GUARD_STATE={active:true,uid:CURRENT_USER.uid,snapshot:{exists:true,data:()=>({role:'trainer'}),metadata:{fromCache:true}}};
    TeamBullsSessionMonitor.check();
  });
  await expect(page.locator('#tb-session-shield')).toHaveCount(0);
  await page.evaluate(()=>{PROFILE_GUARD_STATE.snapshot.metadata.fromCache=false;TeamBullsSessionMonitor.check();});
  await expect(page.locator('#tb-session-shield')).toContainText('função');
  await page.evaluate(()=>{PROFILE_GUARD_STATE.snapshot.data=()=>({role:'student',trainerId:'different'});TeamBullsSessionMonitor.check();});
  await expect(page.locator('#tb-session-shield')).toContainText('vínculo');
  await page.evaluate(()=>{PROFILE_GUARD_STATE.snapshot.data=()=>({...CURRENT_USER});});
  await page.getByText('Verificar novamente',{exact:true}).click();
  await expect(page.locator('#tb-session-shield')).toHaveCount(0);
  await expect(page.locator('#modal-session textarea')).toHaveValue('texto privado');
  await expect(page.locator('#modal-session')).toHaveClass(/open/);
});

test('entrada de conta, modo offline registrado, modo local e conta pausada não geram falso bloqueio',async({page})=>{
  await setup(page);
  const result=await page.evaluate(()=>{
    AUTH_PROCESSING_UID='new';auth.currentUser.uid='new';TeamBullsSessionMonitor.check();
    const login=!!document.getElementById('tb-session-shield');
    MODE='local';ACCESS_MODE='offline-registered';CURRENT_USER.offlineRegistered=true;AUTH_PROCESSING_UID='';
    auth.currentUser=null;TeamBullsSessionMonitor.check();
    const offline=[TeamBullsSessionMonitor.allow('modal-session'),TeamBullsSessionMonitor.allow('modal-meal')];
    CURRENT_USER=null;ACCESS_MODE='local-inactive';const paused=TeamBullsSessionMonitor.allow('modal-meal');
    ACCESS_MODE='local-guest';const guest=TeamBullsSessionMonitor.allow('modal-meal');
    return {login,offline,paused,guest};
  });
  expect(result).toEqual({login:false,offline:[true,false],paused:true,guest:true});
  await expect(page.locator('#tb-session-shield')).toHaveCount(0);
});

test('o treinador troca de aluno, ignora vínculo atrasado e bloqueia a revogação do aluno aberto',async({page})=>{
  await setup(page,'trainer');
  const result=await page.evaluate(async()=>{
    await viewStudent('alice');
    const first=watch.get('alice');
    await viewStudent('bob');
    first.fail({code:'permission-denied'});
    await viewStudent('foreign');
    return {opened,reads,watching:[...watch.keys()],student:VIEW_STUDENT.uid};
  });
  expect(result).toEqual({opened:['alice','bob'],reads:[],watching:['bob'],student:'bob'});
  await page.evaluate(()=>{
    openModal('modal-feedback');
    watch.get('bob').next({exists:true,metadata:{fromCache:true},data:()=>({role:'student',trainerId:'different'})});
  });
  await expect(page.locator('#modal-feedback')).toHaveClass(/open/);
  await page.evaluate(()=>watch.get('bob').fail({code:'permission-denied'}));
  await expect(page.locator('#screen-trainer')).toHaveClass(/active/);
  await expect(page.locator('#modal-feedback')).not.toHaveClass(/open/);
  await page.evaluate(()=>showScreen('screen-trainer-sync-health'));
  await expect(page.locator('.sh-body [data-session-monitor] summary')).toContainText('1 alerta');
});

test('abrir pelo calendário antes da lista consulta o vínculo e descarta uma resposta se o treinador mudar de tela',async({page})=>{
  await setup(page,'trainer');
  const results=await page.evaluate(async()=>{
    window.gate=new Promise(resolve=>window.release=resolve);
    const pending=viewStudent('from-calendar');
    await viewStudent('alice');
    release();await pending;
    await viewStudent('from-calendar');
    return {opened,reads,watching:[...watch.keys()]};
  });
  expect(results).toEqual({opened:['alice','from-calendar'],reads:['from-calendar','from-calendar'],watching:['from-calendar']});
});

test('a troca de conta retira a carteira, o editor minimizado e os acessos residuais do treinador',async({page})=>{
  await setup(page,'trainer');
  await page.evaluate(async()=>{
    await viewStudent('alice');
    document.getElementById('screen-trainer').innerHTML='<div id="student-list">Lista privada</div><button id="privado">Privado</button>';
    document.getElementById('privado').onclick=()=>clicked++;
    openModal('modal-feedback');
    document.getElementById('modal-feedback').classList.add('tb-workspace-minimized');
    document.body.classList.add('trainer-desktop');
  });
  await page.evaluate(()=>{
    CURRENT_USER={uid:'bob',role:'student',trainerId:'coach'};auth.currentUser.uid='bob';
    AUTH_STATE_REVISION++;ACCESS_MODE='cloud-active';VIEW_STUDENT=null;
    showScreen('screen-home');TeamBullsSessionMonitor.check();
    document.getElementById('privado').click();
  });
  expect(await page.evaluate(()=>[clicked,watch.size])).toEqual([0,0]);
  await expect(page.locator('#student-list')).toBeEmpty();
  await expect(page.locator('body')).not.toHaveClass(/trainer-desktop/);
  await expect(page.locator('#modal-feedback')).not.toHaveClass(/\bopen\b/);
  await expect(page.locator('#screen-home')).toHaveClass(/active/);
});
