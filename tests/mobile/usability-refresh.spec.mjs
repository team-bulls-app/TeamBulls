import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const root=new URL('../../',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root),'utf8');
const core=read('app_v10_10_9_core.js');
function section(from,to){
  return core.slice(core.indexOf(from),core.indexOf(to,core.indexOf(from)+from.length));
}
const index=read('index.html');
const calendar=index.match(/<details id="student-diet-calendar"[\s\S]*?<\/details>/)[0];
const policySelect=index.match(/<select [^>]*id="input-diet-free-meal-day-rule"[\s\S]*?<\/select>/)[0];
const bootstrap=String.raw`
let CURRENT_USER={uid:'student-a',role:'student'},MODE='cloud',NAVIGATION_SEQ=0,VIEW_STUDENT=null,VIEW_STUDENT_WORKOUT=null;
let DIET_CONTEXT={targetUid:'student-a',trainer:false};
let MEAL_CTX={targetUid:'student-a',canToggleDone:true};
let MEAL_COMPLETIONS_TODAY=new Set(['meal-a']);
const plan={id:'plan-a',startDate:'2026-12-01',variants:[{id:'main',meals:[{id:'meal-a'},{id:'meal-b'}]}]};
const currentDiet=()=>plan,dietVariantForDate=()=>plan.variants[0];
const today=()=> '2026-12-10',fmt=date=>date.split('-').reverse().join('/');
const esc=value=>String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
function openModal(id){document.getElementById(id)?.classList.add('open');}
function closeModal(id){document.getElementById(id)?.classList.remove('open');}
const closeTrainerProgress=()=>{},finishBoot=()=>{},canSelfManagePlan=()=>false;
const filters=[];
const db={collection(name){return {where(...args){filters.push(args);return this;},async get(options){
  if(name!=='mealCompletions'||options.source!=='server'||filters.at(-3)?.[2]!==CURRENT_USER.uid)throw new Error('escopo inválido');
  const docs=[
    {studentUid:'student-a',date:'2026-12-08',mealId:'meal-a'},
    {studentUid:'student-a',date:'2026-12-08',mealId:'meal-b'},
    {studentUid:'student-a',date:'2026-12-09',mealId:'meal-b',recordType:'food_choice'},
    {studentUid:'student-b',date:'2026-12-09',mealId:'meal-a'}
  ];
  return {docs:docs.map(data=>({data:()=>data}))};
}};}};
const cloudGet=ref=>ref.get();
`+section('const photoObservers=','function hydrateSecureImages(')+
section('function isNavigationCurrent(','function goHome()')+section('function dietCanEdit(','function cacheOwnDietDocument(')+
section('function normalizeDietFreeMealPolicy(','const V10513_BASE_NORMALIZE_DIET_PLAN=')+
section('function dietFreeMealPolicyText(','function dietFreeMealWorkoutChoices(')+
section('function updateDietFreeMealDayRule(','function populateDietFreeMealWorkoutChoices(')+
section('function goBackFromExerciseOptions(','function renderExerciseOptions(')+
String.raw`
function goTrainer(){viewFallback=true;return showScreen('screen-trainer');}
function goHome(){viewFallback=true;return showScreen('screen-diet-detail');}
let EXERCISE_OPTIONS_FROM='trainer',viewFallback=false;
`;

async function fixture(page){
  const html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<link rel="stylesheet" href="/upgrade/styles.css"><main id="app" style="height:100vh;min-height:0;overflow-y:auto">'+
    '<div class="screen active" id="screen-diet-detail"><div class="content">'+calendar+policySelect+'<div id="diet-free-meal-limits">Limites</div></div></div>'+
    '<div class="screen" id="screen-trainer"><div class="content">Alunos</div></div>'+
    '<div class="screen" id="screen-ts-diet-detail"><div class="content" style="min-height:1800px">Dieta do aluno fictício</div></div>'+
    '<div class="screen" id="screen-exercise-options"><button type="button" onclick="goBackFromExerciseOptions()">Voltar</button></div>'+
    '</main><script src="/upgrade/setup.js"></script><script src="/upgrade/history.js"></script><script src="/upgrade/calendar.js"></script></html>';
  const routes={
    '/upgrade/':['text/html',html],'/upgrade/styles.css':['text/css',read('styles_v10_10_9.css')],
    '/upgrade/setup.js':['text/javascript',bootstrap],'/upgrade/history.js':['text/javascript',read('interaction_v10_10_9.js')],
    '/upgrade/calendar.js':['text/javascript',read('modules/student-diet-calendar-v10_10_75.js')]
  };
  await page.route('**/upgrade/**',route=>{
    const entry=routes[new URL(route.request().url()).pathname];
    return entry?route.fulfill({contentType:entry[0],body:entry[1]}):route.abort();
  });
  await page.goto('/upgrade/');
}

test('diet calendar stays simple across phone sizes and counts only owned meal completions',async({page,browserName})=>{
  await fixture(page);
  const panel=page.locator('#student-diet-calendar');
  await panel.locator('summary').tap();
  await expect(panel.locator('[data-diet-day="2026-12-08"]')).toHaveAttribute('data-status','complete');
  await expect(panel.locator('[data-diet-day="2026-12-09"]')).toHaveAttribute('data-status','empty');
  await expect(panel.locator('[data-diet-day="2026-12-10"]')).toHaveAttribute('data-status','partial');
  await page.evaluate(()=>{MEAL_COMPLETIONS_TODAY.add('meal-b');window.dispatchEvent(new Event('team-bulls-meal-completion-changed'));});
  await expect(panel.locator('[data-diet-day="2026-12-10"]')).toHaveAttribute('data-status','complete');
  await panel.locator('[data-diet-day="2026-12-08"]').tap();
  await expect(panel.locator('.diet-cal-detail')).toContainText('2 de 2 refeições marcadas');
  // Logical display sizes, rather than assumptions about exact device hardware.
  const widths=browserName==='webkit'?[320,375,390,393,402,414,428,430,440]:[280,320,360,384,393,412,432,480];
  for(const width of widths){
    await page.setViewportSize({width,height:width<380?568:820});
    expect(await panel.locator('.diet-cal-grid').evaluate(node=>{
      const r=node.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&node.scrollWidth<=node.clientWidth+1&&
        getComputedStyle(node).gridTemplateColumns.split(' ').length===7;
    }),String(width)).toBe(true);
  }
  await page.locator('#input-diet-free-meal-day-rule').selectOption('none');
  await expect(page.locator('#diet-free-meal-limits')).toBeHidden();
  expect(await page.evaluate(()=>dietFreeMealPolicyText({dayRule:'none'}))).toBe('Sem refeição livre liberada');
});

test('fechar a foto e mudar de aluno antes do retorno do navegador preserva a ficha atual',async({page})=>{
  await fixture(page);
  await expect.poll(()=>page.evaluate(()=>!!window.TeamBullsNavigation)).toBe(true);
  const parent=await page.evaluate(()=>{
    CURRENT_USER={uid:'trainer-test',role:'trainer'};
    VIEW_STUDENT={uid:'aluno-a'};
    showScreen('screen-ts-diet-detail');
    const photo=document.createElement('div');
    photo.className='modal-backdrop';
    photo.id='modal-photo-view';
    document.body.append(photo);
    const key=history.state.key;
    openModal(photo.id);
    if(history.state.modal!==photo.id)throw Error('Não foi criada a entrada da foto');
    closeModal(photo.id);
    VIEW_STUDENT={uid:'aluno-b'};
    return key;
  });
  await expect.poll(()=>page.evaluate(()=>history.state.key)).toBe(parent);
  expect(await page.evaluate(()=>VIEW_STUDENT.uid)).toBe('aluno-b');
  await expect(page.locator('#modal-photo-view')).not.toHaveClass(/open/);
});

test('o retorno à ficha com abertura imediata de relatório mantém a janela e permite fechá-la',async({page})=>{
  await fixture(page);
  await expect.poll(()=>page.evaluate(()=>!!window.TeamBullsNavigation)).toBe(true);
  await page.evaluate(()=>{
    CURRENT_USER={uid:'trainer-test',role:'trainer'};
    VIEW_STUDENT={uid:'aluno-a'};
    const modal=document.createElement('div');
    modal.className='modal-backdrop';
    modal.id='modal-weekly-checkin-view';
    document.body.append(modal);
    showScreen('screen-ts-diet-detail');
    showScreen('screen-exercise-options');
    showScreen('screen-ts-diet-detail');
    openModal(modal.id);
    return new Promise(resolve=>setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)),60));
  });
  await expect(page.locator('#modal-weekly-checkin-view')).toHaveClass(/open/);
  expect(await page.evaluate(()=>history.state.modal)).toBe('modal-weekly-checkin-view');
  await page.evaluate(()=>history.back());
  await expect(page.locator('#modal-weekly-checkin-view')).not.toHaveClass(/open/);
  await expect(page.locator('#screen-ts-diet-detail')).toHaveClass(/active/);
  expect(await page.evaluate(()=>VIEW_STUDENT.uid)).toBe('aluno-a');
});

test('sidebar back preserves the student file and a student account cannot reopen it',async({page})=>{
  await fixture(page);
  await expect.poll(()=>page.evaluate(()=>!!window.TeamBullsNavigation)).toBe(true);
  expect(await page.evaluate(()=>showScreen('screen-ts-diet-detail'))).toBe(false);
  expect(await page.evaluate(()=>{
    CURRENT_USER={uid:'trainer-test',role:'trainer'};
    showScreen('screen-trainer');
    VIEW_STUDENT={uid:'linked-student'};
    showScreen('screen-ts-diet-detail');
    const app=document.getElementById('app');
    app.scrollTop=210;
    const previousScroll=app.scrollTop;
    showScreen('screen-exercise-options');
    return previousScroll;
  })).toBe(210);
  await page.getByRole('button',{name:'Voltar',exact:true}).tap();
  await expect(page.locator('#screen-ts-diet-detail')).toHaveClass(/active/);
  expect(await page.evaluate(()=>({fallback:viewFallback,student:VIEW_STUDENT?.uid,scroll:document.getElementById('app').scrollTop}))).toEqual({fallback:false,student:'linked-student',scroll:210});
  await page.evaluate(()=>{
    CURRENT_USER={uid:'student-b',role:'student'};
    VIEW_STUDENT=null;
    showScreen('screen-diet-detail');
    history.back();
  });
  await expect.poll(()=>page.evaluate(()=>history.state?.root===true)).toBe(true);
  await expect(page.locator('#screen-diet-detail')).toHaveClass(/active/);
  expect(await page.evaluate(()=>VIEW_STUDENT)).toBe(null);
});
