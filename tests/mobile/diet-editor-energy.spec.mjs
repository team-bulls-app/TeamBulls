import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const core=read('app_v10_10_9_core.js');
const canEdit=core.slice(core.indexOf('function dietCanEdit('),core.indexOf('function cacheOwnDietDocument('));
const fixture=`
let CURRENT_USER={uid:'coach',role:'trainer'},AUTH_STATE_REVISION=1,MODE='cloud';
let VIEW_STUDENT,DIET_CONTEXT,MEAL_CTX,EDIT_MEAL_ID='meal';
const auth={currentUser:{uid:'coach'}},MEAL_PLAN_CACHE={meals:[{id:'meal',items:'Porção'}]};
const diet={id:'plan',energySummary:{variantEnergy:{train:2700}}};
function currentDiet(){return diet;}
function currentDietVariant(){return {id:'train',name:'Dia de treino'};}
function select(uid){
  VIEW_STUDENT={uid};DIET_CONTEXT={trainer:true,targetUid:uid};
  MEAL_CTX={targetUid:uid,canEditContent:true};
}
function openDietDetail(){}
function openEditMealModal(){
  document.getElementById('input-meal-items').value='Porção';
  document.getElementById('modal-meal').classList.add('open');
}
function closeModal(id){document.getElementById(id).classList.remove('open');}
function confirmLogout(){CURRENT_USER=null;auth.currentUser=null;AUTH_STATE_REVISION++;}
const profile={studentId:'a',trainerId:'coach',sex:'male',actualWeightKg:76,heightCm:175,ageYears:17,
  activityFactor:1.5,referenceMode:'real',manualAdjustmentKcal:0};
const profiles={a:profile,b:{...profile,studentId:'b',actualWeightKg:80,manualAdjustmentKcal:50},
  invalid:{...profile,studentId:'invalid',trainerId:'other'}};
const reads=[],pending={};
let hold=false,offline=false,writes=0;
const db={collection:name=>({doc:uid=>({name,uid})}),runTransaction(){writes++;throw Error('unexpected write');}};
function isNetworkLikeError(error){return error.code==='unavailable';}
async function cloudGet({name,uid}){
  reads.push([name,uid]);
  if(hold)await new Promise(resolve=>pending[uid]=resolve);
  if(offline)throw Object.assign(Error('offline'),{code:'unavailable'});
  return {exists:!!profiles[uid],data:()=>profiles[uid]};
}
window.TeamBullsDietPortions={presets:[{id:'food',label:'Porção',protein:19,carbs:6,fat:2}]};
`;
const summary='#tb-trainer-diet-workspace-summary';
test.beforeEach(async({page})=>{
  await page.setContent(`<div id="ts-diet-energy-summary"></div>
    <div id="modal-meal"><div class="modal-sheet"><textarea id="input-meal-items"></textarea></div></div>`);
  await page.addScriptTag({content:fixture+canEdit});
  for(const name of ['diet-calculation-math-v10_10_9','diet-calculation-evolution-v10_10_9',
      'diet-live-calories-v10_10_11','trainer-diet-workspace-v10_10_11','diet-live-deficit-v10_10_13']){
    await page.addScriptTag({content:read('modules/'+name+'.js')});
  }
});

test('restaura o cálculo salvo com a calculadora fechada, sem alterar o rascunho ou o GET manual',async({page})=>{
  await page.evaluate(async()=>{hold=true;select('a');await openDietDetail('plan',true);openEditMealModal();});
  const panel=page.locator(summary);
  await expect(panel).toContainText('CARREGANDO GET');
  const editor=page.locator('#input-meal-items');
  await editor.fill('Porção\nPorção');
  await page.evaluate(()=>pending.a());
  await expect(panel).toContainText('Peso corporal 76 kg');
  await expect(panel.locator('tbody tr').first().locator('td').last()).toHaveText('0,5');
  await expect(panel).toContainText('GET 2.806 kcal');
  await expect(panel).toContainText('DÉFICIT 2.570 kcal');
  await expect(panel).toContainText('meta VET 2.700 kcal');
  await expect(editor).toHaveValue('Porção\nPorção');
  await expect(page.locator('#tb-diet-calc-body')).toBeHidden();
  await page.evaluate(()=>{diet.energySummary.totalExpenditure=2800;TeamBullsTrainerDietWorkspace.refresh();});
  await expect(panel).toContainText('GET 2.800 kcal');
  await expect(panel).toContainText('DÉFICIT 2.564 kcal');
  expect(await page.evaluate(()=>({reads,writes}))).toEqual({reads:[['dietCalculations','a']],writes:0});
});

test('a troca de aluno, sessão ou perfil invalida o cálculo anterior inclusive com leitura atrasada',async({page})=>{
  await page.evaluate(async()=>{
    hold=true;select('a');await openDietDetail('plan',true);
    hold=false;select('b');await openDietDetail('plan',true);openEditMealModal();
  });
  const panel=page.locator(summary);
  await expect(panel).toContainText('Peso corporal 80 kg');
  await page.evaluate(()=>pending.a());
  await expect(panel).toContainText('GET 2.939 kcal');
  expect(await page.evaluate(()=>TeamBullsDietCalculator.editorEnergy().actualWeightKg)).toBe(80);
  await page.evaluate(async()=>{select('invalid');await openDietDetail('plan',true);openEditMealModal();});
  await expect(panel).toContainText('GET INDISPONÍVEL');
  await expect(panel).not.toContainText('80 kg');
  await page.evaluate(async()=>{select('a');await openDietDetail('plan',true);openEditMealModal();});
  await expect(panel).toContainText('Peso corporal 76 kg');
  expect(await page.evaluate(()=>{AUTH_STATE_REVISION++;return TeamBullsDietCalculator.editorEnergy();})).toBeNull();
  expect(await page.evaluate(async()=>{
    const before=reads.length;
    CURRENT_USER={role:'student',uid:'a'};auth.currentUser={uid:'a'};
    await openDietDetail('plan',true);TeamBullsDietCalculator.ensureEnergy();
    return [reads.length-before,TeamBullsDietCalculator.editorEnergy(),TeamBullsDietLiveDeficit.calculate().get];
  })).toEqual([0,null,0]);
});

test('recupera a leitura ao reconectar e nunca transforma os valores de exemplo em GET do aluno',async({page})=>{
  await page.evaluate(async()=>{offline=true;select('a');await openDietDetail('plan',true);openEditMealModal();});
  const panel=page.locator(summary);
  await expect(panel).toContainText('GET INDISPONÍVEL');
  await page.evaluate(()=>{offline=false;window.dispatchEvent(new Event('online'));});
  await expect(panel).toContainText('GET 2.806 kcal');
  await page.evaluate(async()=>{
    closeModal('modal-meal');select('empty');await openDietDetail('plan',true);
    await TeamBullsDietCalculator.toggle();await TeamBullsDietCalculator.toggle();openEditMealModal();
  });
  await expect(panel).toContainText('GET NÃO INFORMADO');
  await expect(panel).not.toContainText('76 kg');
  await expect(page.locator('[data-calc="actualWeightKg"]')).toHaveValue('');
  await expect(page.locator('[data-calc="heightCm"]')).toHaveValue('');
  await expect(page.locator('[data-calc="ageYears"]')).toHaveValue('');
  expect(await page.evaluate(()=>[writes,TeamBullsDietLiveDeficit.calculate().get])).toEqual([0,0]);
});

test('atualiza o peso ao reabrir, preserva edição local e remove os dados do painel ao sair',async({page})=>{
  await page.evaluate(async()=>{
    select('a');await openDietDetail('plan',true);await TeamBullsDietCalculator.toggle();
  });
  const weight=page.locator('[data-calc="actualWeightKg"]');
  await expect(weight).toHaveValue('76');
  await page.evaluate(async()=>{profiles.a.actualWeightKg=77;await openDietDetail('plan',true);});
  await expect(weight).toHaveValue('77');
  await weight.fill('78');
  await page.evaluate(async()=>{await openDietDetail('plan',true);openEditMealModal();});
  await expect(page.locator(summary)).toContainText('Peso corporal 78 kg');
  await expect(weight).toHaveValue('78');
  await page.evaluate(()=>confirmLogout());
  await expect(page.locator(summary)).toBeEmpty();
  await expect(page.locator('#tb-diet-calculator')).toHaveCount(0);
  expect(await page.evaluate(()=>writes)).toBe(0);
});
