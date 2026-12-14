import {test,expect} from '@playwright/test';
import fs from 'node:fs';

const core=fs.readFileSync(new URL('../../app_v10_10_9_core.js',import.meta.url),'utf8');
const styles=fs.readFileSync(new URL('../../styles_v10_10_9.css',import.meta.url),'utf8');
const evolution=fs.readFileSync(new URL('../../modules/trainer-evolution-v10_10_75.js',import.meta.url),'utf8');
const history=core.slice(core.indexOf('function trainerProgressRows('),core.indexOf('function trainerProgressAllowed('));
const reportCalendar=core.slice(core.indexOf('function parseCivilDate('),core.indexOf('function checkinRequestKey('))+
  core.slice(core.indexOf('let reportDayFormatter;'),core.indexOf('function reportTimelineDate('));

function bootstrap(){
  let CURRENT_USER={uid:'coach',role:'trainer'},MODE='cloud',auth={currentUser:{uid:'coach'}},VIEW_STUDENT={uid:'a'};
  const students=[
    {id:'a',role:'student',trainerId:'coach',name:'Aluno Alfa'},
    {id:'b',role:'student',trainerId:'coach',name:'Aluno Beta'},
    {id:'x',role:'student',trainerId:'outsider',name:'Aluno de outro treinador'}
  ];
  const weeklyCheckins=[
    {id:'w1',studentId:'a',weight:82,submittedDate:'2026-10-01',photoIds:['a1','a2']},
    {id:'w2',studentId:'a',weight:78,submittedDate:'2026-11-01',photoIds:['a3']},
    {id:'wB',studentId:'b',weight:65,submittedDate:'2026-11-02'}
  ];
  const questionnaires=[
    {id:'monthlyA',studentId:'a',trainerId:'coach',reportType:'monthly',answered:true,answeredAt:'2026-11-15T12:00:00Z',photoIds:['a4','a5']},
    {id:'secret',studentId:'a',trainerId:'outsider',reportType:'monthly',answered:true,photoIds:['outside']}
  ];
  const progressPhotos=[
    {id:'a1',userId:'a',checkinId:'w1',pose:'Frente'},
    {id:'a2',userId:'b',checkinId:'w1',pose:'Costas'},
    {id:'a3',userId:'a',checkinId:'w2',pose:'Frente'},
    {id:'a4',userId:'a',reportId:'monthlyA',pose:'Costas'},
    {id:'a5',userId:'a',reportId:'monthlyA',pose:'Frente'}
  ];
  const sessions=[
    {id:'s1',userId:'a',date:'2026-10-04',workoutId:'main',exerciseId:'squat',exerciseName:'Agachamento',sets:[{weight:30,reps:8,unit:'reps'}]},
    {id:'s2',userId:'a',date:'2026-10-11',workoutId:'main',exerciseId:'squat',exerciseName:'Agachamento',sets:[{weight:45,reps:8,unit:'reps'},{weight:40,reps:10,unit:'reps'}]},
    {id:'s3',userId:'a',date:'2026-10-11',workoutId:'main',exerciseId:'plank',exerciseName:'Prancha',sets:[{weight:0,reps:45,unit:'seconds'}]},
    {id:'s4',userId:'b',date:'2026-10-11',workoutId:'main',exerciseId:'pull',exerciseName:'Puxada',sets:[{weight:42,reps:8,unit:'reps'}]}
  ];
  const doc=data=>({id:data?.id,exists:!!data,data:()=>data});
  const buckets={users:students,weeklyCheckins,questionnaires,progressPhotos,sessions,workouts:[],exercises:[]};
  window.calls=[];window.holdTraining=false;window.holdPhoto=false;
  const db={collection(name){
    const filters=[];
    const query={
      where(field,op,value){if(op!=='==')throw new Error('expected equality');filters.push([field,value]);return query;},
      doc(id){return {get:async ({source})=>{calls.push({name,id,source});return doc(buckets[name].find(item=>item.id===id));}};},
      async get({source}){
        calls.push({name,filters:[...filters],source});
        if(name==='sessions'&&holdTraining&&filters[0][1]==='a')await new Promise(resolve=>{window.releaseTraining=resolve;});
        const list=name==='users'?buckets[name]:buckets[name].filter(item=>filters.every(([field,value])=>item[field]===value));
        return {docs:list.map(doc)};
      }
    };
    return query;
  }};
  function cloudGet(ref){return ref.get();}
  const buildCloudStructure=()=>[];
  const sanitizeHistorySession=(item,id)=>({...item,id});
  const mergeHistorySessions=(left,right)=>left.concat(right);
  const sessionsFromWorkoutTree=()=>[];
  const normalizedName=value=>value.toLowerCase();
  const createdMillis=()=>0;
  const exerciseUsesResistedTime=()=>false;
  function showScreen(id){
    document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('active',screen.id===id));
    return true;
  }
  function goTrainer(){showScreen('screen-trainer');}
  function openTrainerProgress(){window.legacyOpened=true;}
  async function resolvePhotoSource(){
    if(holdPhoto)await new Promise(resolve=>{window.releasePhoto=resolve;});
    return 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
  }
  function turnStudent(){
    CURRENT_USER={uid:'a',role:'student'};auth.currentUser={uid:'a'};
    dispatchEvent(new Event('team-bulls-runtime-state'));
  }
}
const setup=bootstrap.toString();
const synthetic='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><body><div id="app"><div id="screen-trainer" class="screen active"><main class="trainer-central-content"><nav id="tb-trainer-home-tabs"><button type="button">Alunos</button><button type="button">Relatórios e atualizações</button><button type="button">Pagamentos</button></nav></main></div><div id="screen-trainer-student" class="screen"><button type="button" onclick="openTrainerProgress(\'all\')">Evolução do aluno</button></div></div><script>'+
  setup.slice(setup.indexOf('{')+1,setup.lastIndexOf('}'))+'\n'+history+'\n'+reportCalendar+'</script><script src="/modules/trainer-evolution-v10_10_75.js"></script></body></html>';

async function open(page){
  await page.route('https://**',route=>route.abort());
  await page.route('**/styles.css',route=>route.fulfill({contentType:'text/css; charset=utf-8',body:styles}));
  await page.route('**/modules/trainer-evolution-v10_10_75.js',route=>route.fulfill({contentType:'text/javascript; charset=utf-8',body:evolution}));
  await page.route('**/evolution-fixture',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:synthetic}));
  await page.goto('/evolution-fixture');
}

test('trainer follows weight, exercise history and two reports in one evolution page',async({page})=>{
  await open(page);
  await page.getByRole('button',{name:'Evolução',exact:true}).tap();
  const picker=page.getByRole('combobox',{name:'Aluno',exact:true}),panel=page.locator('#screen-trainer-evolution');
  await expect(picker.locator('option')).toHaveCount(3);
  await expect(picker).not.toContainText('Aluno de outro treinador');
  await picker.selectOption('a');
  await expect(panel.getByRole('img',{name:'Peso registrado ao longo do tempo (kg)'})).toBeVisible();
  await expect(panel).toContainText('-4 kg');
  expect(await page.evaluate(()=>calls.some(call=>call.name==='sessions'||call.name==='progressPhotos'))).toBe(false);
  await panel.getByRole('button',{name:'Treino',exact:true}).tap();
  const exercise=panel.getByRole('combobox',{name:'Exercício'});
  await expect(exercise).toHaveValue(/agachamento/);
  await exercise.evaluate(element=>{window.originalExercisePicker=element;});
  await expect(panel).toContainText('+15 kg desde o primeiro registro');
  await panel.getByText('Histórico por série').tap();
  await expect(panel).toContainText('40 kg × 10 reps');
  await exercise.selectOption({label:'Prancha · seg'});
  await expect(panel).toContainText('Tempo total');
  expect(await exercise.evaluate(element=>element===window.originalExercisePicker)).toBe(true);
  await panel.getByRole('button',{name:'Fotos',exact:true}).tap();
  const report=panel.getByRole('combobox',{name:'Relatório',exact:true}),comparison=panel.getByRole('combobox',{name:'Comparar com'});
  await expect(report.locator('option')).toHaveCount(4);
  await report.evaluate(element=>{window.originalReportPicker=element;});
  await report.selectOption('weekly:w1');
  await expect(panel.getByRole('img')).toHaveCount(1);
  await comparison.selectOption('questionnaire:monthlyA');
  const front=panel.locator('.tev-pose').filter({has:page.getByRole('heading',{name:'Frente',exact:true})});
  await expect(front.getByRole('img')).toHaveCount(2);
  const rectangles=await front.locator('img').evaluateAll(images=>images.map(image=>{const r=image.getBoundingClientRect();return{x:r.x,y:r.y};}));
  expect(rectangles[1].x).toBeGreaterThan(rectangles[0].x);
  expect(rectangles[1].y).toBe(rectangles[0].y);
  await expect(panel.getByRole('img')).toHaveCount(3);
  expect(await report.evaluate(element=>element===window.originalReportPicker)).toBe(true);
  const pageWidth=await panel.evaluate(element=>{
    const viewport=element.getBoundingClientRect();
    const bounds=Array.from(element.querySelectorAll('main, input, select, button, img, section')).map(child=>child.getBoundingClientRect());
    return Math.max(...bounds.map(rect=>Math.max(rect.right-viewport.right,viewport.left-rect.left)));
  });
  expect(pageWidth).toBeLessThanOrEqual(1);
  expect(await page.evaluate(()=>calls.every(call=>call.source==='server'))).toBe(true);
});

test('navigation clears pending private results after switching the student or account',async({page})=>{
  await open(page);
  await page.evaluate(()=>showScreen('screen-trainer-student'));
  await page.getByRole('button',{name:'Evolução do aluno'}).tap();
  const panel=page.locator('#screen-trainer-evolution'),picker=panel.getByRole('combobox',{name:'Aluno',exact:true});
  await expect(picker).toHaveValue('a');
  await expect(panel).toContainText('-4 kg');
  await page.evaluate(()=>{holdTraining=true;});
  await panel.getByRole('button',{name:'Treino',exact:true}).tap();
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTraining)).toBe(true);
  await picker.selectOption('b');
  await expect(panel).toContainText('Puxada');
  await page.evaluate(()=>releaseTraining());
  await expect(panel).not.toContainText('Agachamento');
  await picker.selectOption('a');
  await panel.getByRole('button',{name:'Fotos',exact:true}).tap();
  await page.evaluate(()=>{holdPhoto=true;});
  const report=panel.getByRole('combobox',{name:'Relatório',exact:true});
  await report.selectOption('weekly:w2');
  await expect.poll(()=>page.evaluate(()=>!!window.releasePhoto)).toBe(true);
  await report.selectOption('');
  await page.evaluate(()=>{releasePhoto();window.releasePhoto=null;});
  await expect(panel.getByRole('img')).toHaveCount(0);
  await report.selectOption('weekly:w1');
  await expect.poll(()=>page.evaluate(()=>!!window.releasePhoto)).toBe(true);
  await picker.selectOption('b');
  await page.evaluate(()=>releasePhoto());
  await expect(panel).toContainText('Nenhum relatório com fotos');
  await expect(panel.getByRole('img')).toHaveCount(0);
  await panel.getByRole('button',{name:'Voltar'}).tap();
  await expect(page.getByRole('button',{name:'Evolução do aluno'})).toBeVisible();
  await page.evaluate(()=>turnStudent());
  const before=await page.evaluate(()=>calls.length);
  expect(await page.evaluate(()=>TeamBullsTrainerEvolution.open('a'))).toBe(false);
  expect(await page.evaluate(()=>calls.length)).toBe(before);
});
